const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),net=require('node:net');
const {spawn,spawnSync}=require('node:child_process');
const root=path.resolve(__dirname,'..');
const A='https://relay-qa-a.example.invalid',B='https://relay-qa-b.example.invalid';
const textIds=['shared-chat',...Array.from({length:34},(_,n)=>'qa-text-'+n)];
const video={requestType:'json-video',submitPath:'/jobs/submit',pollPath:'/jobs/status/{taskId}',fieldMapping:{model:'model',prompt:'prompt',duration:'seconds'},responseMapping:{taskId:['job.id'],status:['job.state'],video:['job.result']}};
const music={requestType:'suno-music',submitPath:'/songs/start',pollPath:'/songs/status/{taskId}',fieldMapping:{model:'model'},responseMapping:{taskId:['job.id'],status:['job.state'],audio:['job.result']}};
const syntheticWav='data:audio/wav;base64,UklGRiYAAABXQVZFZm10IBAAAAABAAEARKwAAIhYAQACABAAZGF0YQIAAAAAAA==';
const fakeImage='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aGioAAAAASUVORK5CYII=';
const docsA={openapi:'3.1.0',paths:{'/v1/models':{get:{}},'/v1/chat/completions':{post:{'x-models':textIds}},'/v1/images/generations':{post:{'x-models':['gpt-image-1']}},'/v1/audio/speech':{post:{'x-models':['qa-speech']}},'/v1/audio/transcriptions':{post:{'x-models':['qa-asr']}}},
 'x-starcanvas-relay':{models:[{id:'qa-video',capabilities:[{capability:'text-video',protocol:video}]},{id:'qa-music',capabilities:[{capability:'music',protocol:music}]}]}};
const docsB={openapi:'3.1.0',paths:{'/inventory/models':{get:{}},'/chat/alternate':{post:{'x-models':['shared-chat'],'x-starcanvas-protocol':{capability:'text',protocol:{requestType:'openai-chat'}}}}}};
const allIds=[...textIds,'gpt-image-1','qa-video','qa-music','qa-speech','qa-asr','missing-protocol'];
const delay=ms=>new Promise(r=>setTimeout(r,ms));

if(process.versions.electron){
  const {app}=require('electron'),proxy=require('../electron/main/net/proxy-fetch.cjs'),netOriginal=proxy.proxyHttpRequest;
  const testLog=process.env.STARCANVAS_RELAY_QA_LOG;
  if(process.env.STARCANVAS_ISOLATED_CANDIDATE_QA!=='1'||!testLog)throw Error('RELAY_FIXTURE_NOT_ISOLATED');
  app.getAppPath=()=>root;
  const security=require('../electron/main/net/security.cjs'),networkOriginal=security.assertPublicHttpUrl;
  security.assertPublicHttpUrl=(url,label)=>{
    const u=new URL(url);
    // These exact synthetic origins are handled below, never by a socket.
    if([A,B].includes(u.origin)&&!u.username&&!u.password)return u;
    return networkOriginal(url,label);
  };
  proxy.proxyHttpRequest=async(url,o)=>{
    const u=new URL(url),{origin,pathname:p}=u;
    if(origin!==A&&origin!==B)return netOriginal(url,o);
    const validKey=Object.entries(o.headers).some(([name,value])=>name.toLowerCase()==='authorization'&&value==='Bearer sk-qa-relay-key-'+(origin===A?'a':'b')+'-123456789');
    const body=o.body?Buffer.from(o.body).toString('utf8'):'';
    fs.appendFileSync(testLog,JSON.stringify({host:u.host,path:p,method:o.method,validKey,strict:!!o.strictRelay,hasModel:/shared-chat|qa-(video|music|speech|asr)|gpt-image-1/.test(body)})+'\n');
    let response={},status=validKey?200:401,mime='application/json';
    if(status===200){
      if(p==='/v1/models'&&origin===A)response=u.search?{data:allIds.slice(24).map(id=>({id}))}:{data:allIds.slice(0,24).map(id=>({id})),next:'/v1/models?cursor=2'};
      else if(p==='/inventory/models'&&origin===B)response={models:['shared-chat']};
      else if(p==='/v1/chat/completions'||p==='/chat/alternate')response={choices:[{message:{content:origin===A?'Relay A fixture answer':'Relay B fixture answer'}}]};
      else if(p==='/v1/images/generations')response={data:[{b64_json:fakeImage}]};
      else if(p==='/jobs/submit')response={job:{id:'qa-video-task'}};
      else if(p==='/jobs/status/qa-video-task')response={job:{state:'completed',result:'https://cdn.example.invalid/qa-video.mp4'}};
      else if(p==='/songs/start')response={job:{id:'qa-song-task'}};
      else if(p==='/songs/status/qa-song-task')response={job:{state:'SUCCESS',result:syntheticWav}};
      else if(p==='/v1/audio/speech'){response=Buffer.from(syntheticWav.split(',')[1],'base64');mime='audio/wav';}
      else if(p==='/v1/audio/transcriptions')response={text:'Relay transcript',segments:[{start:0,end:1,text:'Relay transcript'}]};
      else status=404;
    }
    return {status,statusText:'Fixture',headers:[['content-type',mime]],bodyBase64:Buffer.from(Buffer.isBuffer(response)?response:JSON.stringify(response)).toString('base64')};
  };
  require('../electron/main/index.cjs');
}else{
  const {chromium}=require(process.env.STARCANVAS_PLAYWRIGHT||'playwright');
  const {createCandidateLaunchPlan}=require('./candidate-launch-plan.cjs');
  run().catch(error=>{console.error(String(error?.message||error));process.exitCode=1;});
  async function run(){
    const scratch=fs.mkdtempSync(path.join(os.tmpdir(),'starcanvas-relay-qa-')),log=path.join(scratch,'fixture.jsonl');
    const socket=net.createServer();
    await new Promise((resolve,reject)=>{socket.once('error',reject);socket.listen(0,'127.0.0.1',resolve);});
    const port=socket.address().port;
    await new Promise(resolve=>socket.close(resolve));
    const plan=createCandidateLaunchPlan({projectRoot:root,env:{...process.env,STARCANVAS_CANDIDATE_APP:root,STARCANVAS_CANDIDATE_USER_DATA:path.join(scratch,'profile'),STARCANVAS_RELAY_QA_LOG:log}});
    const child=spawn(plan.command,[__filename,...plan.args.slice(1),'--remote-debugging-address=127.0.0.1','--remote-debugging-port='+port,'--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost'],{cwd:root,env:plan.env,stdio:'ignore'});
    let browser,page,stage='launch';const pageErrors=[];
    const calls=()=>fs.existsSync(log)?fs.readFileSync(log,'utf8').trim().split('\n').filter(Boolean).map(JSON.parse):[];
    try{
      const endpoint='http://127.0.0.1:'+port;
      for(let i=0;i<100&&!browser;i++){try{if((await fetch(endpoint+'/json/version')).ok)browser=await chromium.connectOverCDP(endpoint);}catch{}if(!browser)await delay(150);}
      assert(browser,'Isolated Electron did not start');
      for(let i=0;i<100&&!page;i++){page=browser.contexts()[0].pages().find(p=>p.url().includes('index.html'));if(!page)await delay(100);}
      assert(page,'Canvas page not found');page.setDefaultTimeout(12000);page.on('pageerror',e=>pageErrors.push(e.message));
      await page.waitForFunction(()=>typeof chrome?.storage?.local?.getWithStatus==='function'&&document.querySelector('.wanjuan-app-nav-tab'));
      stage='seed';
      await page.evaluate(async()=>{
        localStorage.setItem('appLanguage','en-US');
        localStorage.setItem('wanjuan.assistant-onboarding.v1.seen','1');
        await chrome.storage.local.set({projects:[{id:'relay-qa-project',name:'Relay QA'}],lastOpenedProjectId:'relay-qa-project',appLanguage:'en-US',globalTasks:[],textModel:'qa-legacy',
          apiConfigs:[],jixinBuiltinBaseConfigVersion:'2026-09-29-model-catalog-v5'});
        const db=await new Promise((resolve,reject)=>{const r=indexedDB.open('mutiwindow');r.onsuccess=()=>resolve(r.result);r.onerror=reject;});
        const nodes=[['qa-text','textNode'],['qa-image','promptNode'],['qa-video-node','videoNode'],['qa-music-node','musicNode'],['qa-tts','ttsMusicNode'],['qa-asr-node','audioNode']].map(([id,type],i)=>({id,type,position:{x:70+420*(i%3),y:120+570*Math.floor(i/3)},style:{width:350,height:370},data:{prompt:'Synthetic relay exercise',ttsText:'Synthetic relay exercise',mode:type==='ttsMusicNode'?'tts':undefined}}));
        try{await new Promise((resolve,reject)=>{const tx=db.transaction('canvas_state','readwrite');tx.objectStore('canvas_state').put({nodes,edges:[]},'canvas-state-v1-relay-qa-project');tx.oncomplete=resolve;tx.onerror=reject;});}finally{db.close();}
      });
      await page.reload();
      await page.locator('.react-flow__node[data-id="qa-text"]').waitFor({state:'attached'});
      await page.locator('.wj-assistant-launch').evaluate(button=>button.click());
      const round=async(base,letter,doc,expected)=>{
        stage='open relay form '+letter;
        await page.locator('.wj-assistant-composer-actions').getByRole('button',{name:'Connect a relay'}).click();
        const card=page.locator('.wj-relay-import');
        await card.getByLabel('API base URL').fill(base);
        await card.getByLabel('Secure API key input').fill('sk-qa-relay-key-'+letter+'-123456789');
        await card.getByLabel('Choose local API documentation').setInputFiles({name:'api.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(doc))});
        stage='scan '+letter;await card.getByRole('button',{name:'Scan and preview'}).click();
        await page.locator('.wj-relay-import[data-relay-import-phase=review]').waitFor();
        assert((await card.innerText()).includes('New '+expected));
        assert(!calls().some(c=>c.method==='POST'));
        if(letter==='a'&&process.env.STARCANVAS_RELAY_QA_REVIEW_SCREENSHOT)await page.screenshot({path:process.env.STARCANVAS_RELAY_QA_REVIEW_SCREENSHOT});
        stage='commit '+letter;await card.getByRole('button',{name:'Confirm import'}).click();
        await page.locator('.wj-relay-import[data-relay-import-phase=applied]').waitFor();
        await card.getByRole('button',{name:'Cancel',exact:true}).click();
      };
      stage='chat import two distinct relays';await round(A,'a',docsA,40);await round(B,'b',docsB,1);
      assert.deepEqual(calls().map(x=>x.path),['/v1/models','/v1/models','/inventory/models']);
      assert(calls().every(x=>x.strict&&x.validKey));
      const storage=await page.evaluate(async()=>{const result=await chrome.storage.local.getWithStatus(['apiConfigs','textModel']);return {reliable:result.reliable,channels:result.values.apiConfigs.filter(c=>c.relayModels?.length).map(({id,url,relayModels})=>({id,url,count:relayModels.length})),model:result.values.textModel};});
      assert(storage.reliable);assert.equal(storage.channels.length,2);assert.equal(storage.model,'qa-legacy');
      const select=async(node,origin,model,capability)=>{
        const channel=storage.channels.find(c=>c.url===origin);
        await page.locator('.react-flow__node[data-id="'+node+'"] .wj-relay-node select').selectOption(JSON.stringify([channel.id,model,capability]),{force:true});
        await page.waitForFunction(({node,model,id})=>window.__wanjuanCanvasNodesSnapshot?.some(n=>n.id===node&&n.data.relaySelection?.model===model&&n.data.relaySelection?.channelId===id),{node,model,id:channel.id});
      };
      const runNode=(id,method,args)=>page.evaluate(async({id,method,args})=>{
        const n=window.__wanjuanCanvasNodesSnapshot.find(n=>n.id===id);
        let timer;
        try{await Promise.race([n.data[method](n.id,n.data.prompt,...args),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('QA_NODE_DEADLINE')),22000);})]);}
        finally{clearTimeout(timer);}
      },{id,method,args});
      stage='same-name text generation on two origins';
      const textNode=page.locator('.react-flow__node[data-id="qa-text"]');
      const waitVerified=value=>textNode.locator('[data-relay-generation-verified="'+value+'"]').waitFor({state:'attached'});
      await select('qa-text',A,'shared-chat','text');await waitVerified(false);
      await runNode('qa-text','onGenerateText',[false,'qa-legacy']);await waitVerified(true);
      await select('qa-text',B,'shared-chat','text');await waitVerified(false);
      await runNode('qa-text','onGenerateText',[false,'qa-legacy']);await waitVerified(true);
      assert.deepEqual(calls().filter(c=>c.method==='POST').map(c=>c.path),['/v1/chat/completions','/chat/alternate']);
      await page.waitForFunction(()=>window.__wanjuanCanvasNodesSnapshot?.some(n=>n.id==='qa-text'&&n.data.text==='Relay B fixture answer'));
      stage='image generation';await select('qa-image',A,'gpt-image-1','text-image');await runNode('qa-image','onGenerate',['1024x1024','']);
      assert(calls().some(c=>c.path==='/v1/images/generations'&&c.hasModel));
      stage='video generation and polling';await select('qa-video-node',A,'qa-video','text-video');await runNode('qa-video-node','onGenerateVideo',['1280x720','',5,undefined,'16:9']);
      assert(calls().some(c=>c.path==='/jobs/submit'&&c.hasModel));assert(calls().some(c=>c.path==='/jobs/status/qa-video-task'));
      await page.waitForFunction(()=>window.__wanjuanCanvasNodesSnapshot?.some(n=>n.id==='qa-video-node'&&!!n.data.videoUrl));
      stage='music submit and polling';await select('qa-music-node',A,'qa-music','music');
      const musicNode=page.locator('.react-flow__node[data-id="qa-music-node"]');
      await musicNode.getByText(/^(Generate music|生成音乐)$/i).evaluate(el=>el.click());
      await page.waitForFunction(()=>window.__wanjuanCanvasNodesSnapshot?.some(n=>n.id==='qa-music-node'&&!!n.data.audioUrl));
      assert(calls().some(c=>c.path==='/songs/start'&&c.hasModel));assert(calls().some(c=>c.path==='/songs/status/qa-song-task'));
      stage='speech generation';await select('qa-tts',A,'qa-speech','speech');
      const speech=page.locator('.react-flow__node[data-id="qa-tts"]');
      await speech.getByText(/^(Generate|生成)$/).last().evaluate(el=>el.click());
      await page.waitForFunction(()=>window.__wanjuanCanvasNodesSnapshot?.some(n=>n.id==='qa-tts'&&!!n.data.audioUrl));
      assert(calls().some(c=>c.path==='/v1/audio/speech'&&c.hasModel));
      stage='audio transcription';await select('qa-asr-node',A,'qa-asr','transcription');
      const audio=page.locator('.react-flow__node[data-id="qa-asr-node"]');
      const wav=Buffer.alloc(44+16000*2);wav.write('RIFF');wav.writeUInt32LE(wav.length-8,4);wav.write('WAVEfmt ',8);wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22);wav.writeUInt32LE(16000,24);wav.writeUInt32LE(32000,28);wav.writeUInt16LE(2,32);wav.writeUInt16LE(16,34);wav.write('data',36);wav.writeUInt32LE(wav.length-44,40);
      for(let i=0;i<16000;i++)wav.writeInt16LE(Math.round(10000*Math.sin(i*2*Math.PI*440/16000)),44+i*2);
      await audio.locator('input[type=file]').setInputFiles({name:'fixture.wav',mimeType:'audio/wav',buffer:wav});
      await page.waitForFunction(()=>window.__wanjuanCanvasNodesSnapshot?.some(n=>n.id==='qa-asr-node'&&!!n.data.audioUrl&&typeof n.data.onGenerateAudio==='function'));
      await page.evaluate(async()=>{const n=window.__wanjuanCanvasNodesSnapshot.find(n=>n.id==='qa-asr-node');await n.data.onGenerateAudio();});
      assert(calls().some(c=>c.path==='/v1/audio/transcriptions'&&c.hasModel));
      assert(calls().every(c=>c.validKey&&c.strict));
      stage='rescan saved custom catalog without reentering key or documentation';
      const beforeCalls=calls().length;
      await page.locator('.wj-assistant-composer-actions').getByRole('button',{name:'Connect a relay'}).click();
      const refresh=page.locator('.wj-relay-import');
      await refresh.getByLabel('Use a saved connection').selectOption(storage.channels.find(c=>c.url===B).id);
      await refresh.getByRole('button',{name:'Scan and preview'}).click();
      await page.locator('.wj-relay-import[data-relay-import-phase=review]').waitFor();
      assert.match(await refresh.innerText(),/New 0.*Existing 1/);
      assert.equal(await refresh.getByRole('button',{name:'Confirm import'}).count(),0);
      assert.deepEqual(calls().slice(beforeCalls).map(c=>[c.method,c.path,c.validKey,c.strict]),[['GET','/inventory/models',true,true]]);
      await refresh.getByRole('button',{name:'Cancel',exact:true}).click();
      assert.deepEqual(pageErrors,[]);
      if(process.env.STARCANVAS_RELAY_QA_SCREENSHOT)await page.screenshot({path:process.env.STARCANVAS_RELAY_QA_SCREENSHOT});
      console.log('PASS_RELAY_CATALOG_DESKTOP');
    }catch(error){
      process.exitCode=1;
      const card=await page?.locator('.wj-relay-import').allTextContents().catch(()=>[]);
      console.error('Relay desktop QA at '+stage,JSON.stringify({calls:calls(),pageErrors,card}),String(error?.message||error));throw error;
    }
    finally{
      if(browser){const cdp=await browser.newBrowserCDPSession().catch(()=>null);if(cdp)await Promise.race([cdp.send('Browser.close').catch(()=>{}),delay(800)]);}
      if(child.exitCode===null&&child.signalCode===null)await delay(350);
      if(child.exitCode===null&&child.signalCode===null){child.kill('SIGTERM');await delay(150);}
      if(process.platform==='darwin'&&fs.existsSync(path.join(root,'build/native-tools/macos-account-keychain'))){
        spawnSync(path.join(root,'build/native-tools/macos-account-keychain'),[],{input:JSON.stringify({operation:'qa-delete',value:'',qaService:plan.env.STARCANVAS_KEYCHAIN_QA_SERVICE}),env:plan.env,timeout:5000,stdio:['pipe','ignore','ignore']});
      }
      if(child.exitCode!==null||child.signalCode!==null)fs.rmSync(scratch,{force:true,recursive:true});
    }
  }
}
