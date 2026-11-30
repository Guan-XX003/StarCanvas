// Isolated Electron renderer, synthetic canvas, no real provider.
// Usage: STARCANVAS_PLAYWRIGHT=/path/to/playwright node scripts/test-assistant-node-diagnosis-desktop.cjs
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),net=require('node:net');
const {spawn,spawnSync}=require('node:child_process');
const {createCandidateLaunchPlan}=require('./candidate-launch-plan.cjs');
const {chromium}=require(process.env.STARCANVAS_PLAYWRIGHT||'playwright');
const root=path.resolve(__dirname,'..'),scratch=fs.mkdtempSync(path.join(os.tmpdir(),'starcanvas-node-diagnosis-'));
const oldKey='sk-synthetic-expired-000000000000000',newKey='sk-synthetic-replacement-000000000000',origin='https://node-diagnosis.example.invalid';
const markers=/synthetic-(?:expired|replacement)|PRIVATE_RAW|PRIVATE_QUERY|node-diagnosis\.example/i;
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function portNumber(){
  const socket=net.createServer();
  await new Promise((resolve,reject)=>{socket.once('error',reject);socket.listen(0,'127.0.0.1',resolve);});
  const port=socket.address().port;await new Promise(resolve=>socket.close(resolve));return port;
}
async function run(){
  const port=await portNumber(),target=`http://127.0.0.1:${port}`;
  const plan=createCandidateLaunchPlan({projectRoot:root,env:{...process.env,STARCANVAS_CANDIDATE_APP:root,STARCANVAS_CANDIDATE_USER_DATA:path.join(scratch,'profile')}});
  const child=spawn(plan.command,[...plan.args,'--remote-debugging-address=127.0.0.1',`--remote-debugging-port=${port}`,'--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost'],{cwd:plan.cwd,env:plan.env,stdio:['ignore','ignore','pipe']});
  const quit=new Promise(resolve=>child.once('exit',resolve)),stderr=[];
  child.stderr.on('data',chunk=>stderr.push(String(chunk)));
  let browser,page,stage='launch';const pageErrors=[];
  try{
    for(let i=0;i<100&&!browser;i++){
      if(child.exitCode!==null)break;
      try{if((await fetch(target+'/json/version')).ok)browser=await chromium.connectOverCDP(target);}catch{}
      if(!browser)await delay(150);
    }
    assert(browser,'isolated Electron CDP did not start');
    const ctx=browser.contexts()[0];
    for(let i=0;i<100&&!page;i++){page=ctx.pages().find(p=>p.url().includes('index.html'));if(!page)await delay(150);}
    assert(page,'isolated canvas page not found');page.setDefaultTimeout(10000);
    page.on('pageerror',error=>pageErrors.push(error.message));
    await page.waitForFunction(()=>typeof chrome?.storage?.local?.getWithStatus==='function'&&document.querySelector('.wanjuan-app-nav-tab'));
    stage='seed';
    const settings={projects:[{id:'diagnosis-prj-a',name:'QA Diagnosis A'},{id:'diagnosis-prj-b',name:'QA Diagnosis B'}],lastOpenedProjectId:'diagnosis-prj-a',appLanguage:'en-US',
      globalTasks:[],apiConfigs:[{id:'qa-provider',name:'QA provider',url:origin,key:oldKey,protocolFormat:'openai-chat'},{id:'qa-empty',name:'QA empty provider',url:origin,key:'',protocolFormat:'openai-chat'}],
      textModel:'qa-chat\nqa-missing',textModelApiBindings:{'qa-chat':'qa-provider','qa-missing':'qa-empty'},textApiConfigId:'qa-provider',textApiUrl:origin,textApiKey:oldKey,
      drawingModel:'gpt-image-1',videoModel:'qa-video',imageModelApiBindings:{'gpt-image-1':'qa-provider'},videoModelApiBindings:{'qa-video':'qa-provider'},
      imageModelProtocolBindings:{'gpt-image-1':'QA Images'},videoModelProtocolBindings:{'qa-video':'QA Videos'},
      modelProtocolRegistry:{'QA Images':{category:'image',requestType:'openai-images',submitPath:'/v1/images/generations'},'QA Videos':{category:'video',requestType:'openai-video',submitPath:'/v1/videos',pollPath:'/v1/videos/{taskId}'}},
      jixinBuiltinBaseConfigVersion:'2026-09-29-model-catalog-v5'};
    await page.evaluate(async settings=>{
      await chrome.storage.local.set(settings);
      localStorage.setItem('appLanguage','en-US');localStorage.setItem('wanjuan.assistant-onboarding.v1.seen','1');
      const make=(id,model,x,y=100,type='textNode')=>({id,type,position:{x,y},data:{prompt:'Synthetic local prompt',selectedModel:model,autoSplit:false},style:{width:350,height:370}});
      const seed=await new Promise((resolve,reject)=>{const request=indexedDB.open('mutiwindow');request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(new Error('ISOLATED_INDEXEDDB_OPEN'));});
      try{await new Promise((resolve,reject)=>{const tx=seed.transaction('canvas_state','readwrite'),store=tx.objectStore('canvas_state');
        store.put({nodes:[make('qa-failure-node','qa-chat',100),make('qa-missing-node','qa-missing',550),make('qa-image','gpt-image-1',100,540,'promptNode'),make('qa-video','qa-video',550,540,'videoNode')],edges:[]},'canvas-state-v1-diagnosis-prj-a');
        store.put({nodes:[make('qa-failure-node','qa-chat',100)],edges:[]},'canvas-state-v1-diagnosis-prj-b');
        tx.oncomplete=resolve;tx.onerror=()=>reject(new Error('ISOLATED_INDEXEDDB_SEED'));
      });}finally{seed.close();}
    },settings);
    await page.reload();
    const a=page.locator('.react-flow__node[data-id="qa-failure-node"]'),b=page.locator('.react-flow__node[data-id="qa-missing-node"]');
    await a.waitFor({state:'visible'});
    await page.waitForFunction(()=>['qa-failure-node','qa-missing-node'].every(id=>window.__wanjuanCanvasNodesSnapshot?.some(n=>n.id===id&&typeof n.data.onGenerateText==='function')));
    await page.evaluate(({oldKey,newKey,origin})=>{
      const original=window.fetch.bind(window);
      window.qaDiagnosisCalls=[]; window.qaDiagnosisFailUnknown=false;
      window.fetch=async (input,init)=>{
        const url=String(input?.url||input);
        if(!url.startsWith(origin+'/')){if(/^https?:/.test(url))throw new Error('ISOLATED_NETWORK_DENIED');return original(input,init);}
        const auth=String(new Headers(init?.headers).get('authorization')||'');
        window.qaDiagnosisCalls.push({at:Date.now(),old:auth===`Bearer ${oldKey}`,new:auth===`Bearer ${newKey}`});
        if(window.qaDiagnosisFailUnknown)throw new Error('PRIVATE_RAW https://example.invalid/?token=PRIVATE_QUERY');
        const success=auth===`Bearer ${newKey}`&&url.includes('/chat/completions');
        return new Response(JSON.stringify(success?{choices:[{message:{content:'Synthetic successful response'}}]}:{error:{message:'PRIVATE_RAW https://example.invalid/?token=PRIVATE_QUERY sk-synthetic-expired-000000000000000'}}),
          {status:success?200:401,headers:{'Content-Type':'application/json'}});
      };
    },{oldKey,newKey,origin});
    const generate=node=>node.locator('button').filter({has:page.locator('svg.lucide-arrow-up')}).evaluate(element=>element.click());
    const ask=node=>node.locator('.wj-node-ask-assistant').evaluate(element=>element.click());
    const card=page.locator('.wj-node-diagnosis');
    const phase=async value=>page.locator(`.wj-node-diagnosis[data-node-diagnosis-phase="${value}"]`).waitFor({state:'visible'});
    const presses=()=>page.evaluate(()=>window.qaDiagnosisCalls);
    const keyEquals=value=>page.evaluate(async key=>{const s=await chrome.storage.local.getWithStatus(['apiConfigs']);return s.reliable===true&&s.values.apiConfigs.find(c=>c.id==='qa-provider')?.key===key;},value);
    const preview=async()=>{await card.getByLabel(/New API key|新 API Key|新 API 金鑰/).fill(newKey);await card.getByRole('button',{name:/Preview repair|预览修复|預覽修復/}).click();await phase('review');};
    const apply=async()=>{await card.getByRole('button',{name:/Confirm and save|确认并保存|確認並儲存/}).click();await phase('applied');};
    const guide=page.locator('dialog.wj-app-guide');
    stage='toolbar and independent offline guide';
    const toolbar=page.locator('.wanjuan-canvas-project-toolbar');
    const launcher=toolbar.locator('.wj-assistant-toolbar-launch'),bell=toolbar.locator('.wanjuan-topbar-notification-button').last();
    await launcher.waitFor({state:'visible'});
    const [robotBox,bellBox]=await Promise.all([launcher.boundingBox(),bell.boundingBox()]);
    const placement=await launcher.evaluate(el=>{const c=getComputedStyle(el);return {position:c.position,inset:c.inset,display:c.display,verticalAlign:c.verticalAlign,margin:c.margin,transform:c.transform};});
    assert(robotBox&&bellBox&&Math.abs(robotBox.y+robotBox.height/2-bellBox.y-bellBox.height/2)<2,'robot and notification stay aligned without clipping: '+JSON.stringify({robotBox,bellBox,placement}));
    assert.equal(await toolbar.locator('.wanjuan-beginner-guide-anchor').count(),0);
    assert.equal(await toolbar.getByRole('button',{name:/^Errors$|^错误查询$/}).count(),0);
    assert.equal(await page.locator('.wj-assistant-launch').count(),1);
    await launcher.click();await page.locator('.wj-assistant-drawer').waitFor({state:'visible'});
    await page.locator('.wj-assistant-drawer-head button').last().click();
    await page.locator('.wanjuan-app-nav-click-zone').filter({hasText:/^(Settings|设置)$/}).click();
    const help=page.locator('.wanjuan-settings-sidebar').getByRole('button',{name:'Help · User guide'});
    await help.click();
    await guide.locator('[data-guide-topic="start"]').waitFor({state:'visible'});
    await guide.getByRole('button',{name:'Canvas and nodes'}).click();
    await guide.locator('[data-guide-topic="canvas"]').waitFor({state:'visible'});
    assert.equal(await guide.locator('nav [aria-pressed="true"]').textContent(),'Canvas and nodes');
    await page.keyboard.press('Escape');await guide.waitFor({state:'hidden'});
    assert(await help.evaluate(el=>el===document.activeElement));
    assert.equal(await page.locator('.wj-assistant-drawer').count(),0);
    await page.locator('.wanjuan-app-nav-click-zone').filter({hasText:/^(Canvas|画布)$/}).click();
    stage='actual HTTP 401 and closed-drawer handoff';
    await generate(a);await a.locator('.wj-node-ask-assistant').waitFor();
    assert.equal((await presses()).length,1);
    await a.locator('.wj-node-ask-assistant').click();await phase('diagnosed');
    await card.getByText(/rejected authentication|拒绝了认证|拒絕了驗證/).waitFor();
    const firstTask=await card.locator('[data-diagnosis-task]').innerText();assert.match(firstTask,/^text-qa-failure-node-/);
    assert.doesNotMatch(await card.innerText(),markers);
    stage='another real run does not replace the open card task';
    await generate(a);await page.waitForFunction(()=>window.qaDiagnosisCalls.length===2);
    await a.locator('.wj-node-ask-assistant').waitFor();
    assert.equal(await card.locator('[data-diagnosis-task]').innerText(),firstTask);
    stage='older exact task in task list opens the same local card read-only';
    await toolbar.getByRole('button',{name:/^(Tasks|任务清单)$/}).click();
    const taskDrawer=toolbar.locator('.wanjuan-task-drawer');
    const failures=taskDrawer.locator('.is-inspect');
    await failures.nth(1).waitFor({state:'visible'});
    await failures.last().click();
    await taskDrawer.waitFor({state:'hidden'});
    await card.getByText(/Read-only task record/).waitFor();
    await page.waitForFunction(()=>{
      const h=document.querySelector('.wj-node-diagnosis h3'),s=h?.closest('.wj-assistant-conversation');
      return h&&s&&h.getBoundingClientRect().top>=s.getBoundingClientRect().top-1;
    });
    assert.equal(await card.locator('[data-diagnosis-task]').innerText(),firstTask);
    assert.equal(await card.getByRole('button',{name:/Preview repair|Review a new run/}).count(),0);
    assert.equal((await presses()).length,2);
    if(process.env.STARCANVAS_QA_DIAGNOSIS_SCREENSHOT)await page.screenshot({scale:'css',path:process.env.STARCANVAS_QA_DIAGNOSIS_SCREENSHOT});
    await ask(a);await phase('diagnosed');
    stage='chat answers a guide question locally and opens the right chapter';
    const input=page.locator('#wj-assistant-message');
    await input.fill('How do I connect a relay?');await input.press('Enter');
    const answer=page.locator('.wj-assistant-guide-answer');
    await answer.getByText('Connect a relay and import models',{exact:true}).waitFor({state:'visible'});
    await answer.getByRole('button',{name:'Read this chapter'}).click();
    await guide.locator('[data-guide-topic="relay"]').waitFor({state:'visible'});
    assert.equal((await presses()).length,2);
    if(process.env.STARCANVAS_QA_GUIDE_SCREENSHOT)await page.screenshot({scale:'css',path:process.env.STARCANVAS_QA_GUIDE_SCREENSHOT});
    await guide.getByRole('button',{name:'Close guide'}).click();
    await answer.getByRole('button',{name:'Close guide'}).click();
    stage='preview/cancel/save/undo';
    await preview();assert(await keyEquals(oldKey));
    await card.getByRole('button',{name:/^(Cancel|取消)$/}).click();await phase('diagnosed');assert(await keyEquals(oldKey));
    await preview();await apply();assert(await keyEquals(newKey));assert.equal((await presses()).length,2);
    await card.getByText(/Generation has not been verified|尚未验证生成结果|尚未驗證產生結果/).waitFor();
    await card.getByRole('button',{name:/Undo repair|撤销修复|撤銷修復/}).click();await phase('undone');assert(await keyEquals(oldKey));
    stage='missing credentials before request';
    await generate(b);await b.locator('.wj-node-ask-assistant').waitFor();await ask(b);await phase('diagnosed');
    await card.getByText(/no usable API key|缺少可用的 API/).waitFor();assert.equal((await presses()).length,2);
    await card.getByLabel(/New API key|新 API Key|新 API 金鑰/).fill('synthetic-unsubmitted-key');
    stage='reopen second failure and confirm separately';
    await ask(a);await phase('diagnosed');assert.notEqual(await card.locator('[data-diagnosis-task]').innerText(),firstTask);
    assert.equal(await card.getByLabel(/New API key|新 API Key|新 API 金鑰/).inputValue(),'');
    await preview();await apply();assert.equal((await presses()).length,2);
    await card.getByRole('button',{name:/Review a new run|查看重试方案|檢視重新執行/}).click();await phase('retry');assert.equal((await presses()).length,2);
    await card.getByRole('button',{name:/Confirm new run|确认重新生成|確認重新執行/}).click();
    await page.waitForFunction(()=>window.qaDiagnosisCalls.length===3);
    assert((await presses())[2].new);
    assert.doesNotMatch(await card.innerText(),markers);
    stage='unknown provider failure';
    await page.evaluate(()=>{window.qaDiagnosisFailUnknown=true;});await generate(a);
    await a.locator('.wj-node-ask-assistant').waitFor();await ask(a);await phase('diagnosed');
    await card.getByText(/does not establish the cause|不足以确认原因|不足以確認原因/).waitFor();
    assert.doesNotMatch(await card.innerText(),markers);
    assert.equal(await card.getByRole('button',{name:/Preview repair|预览修复|預覽修復/}).count(),0);
    stage='settings edited while an old repair is in review';
    await ask(b);await phase('diagnosed');await preview();
    await page.locator('.wanjuan-app-nav-click-zone').filter({hasText:/^(Settings|设置)$/}).evaluate(element=>element.click());
    await page.locator('.wanjuan-settings-sidebar button').filter({hasText:/Models & connections|模型与连接/}).evaluate(element=>element.click());
    await page.locator('.wj-model-connection-tab').filter({hasText:/^Connections$|^服务连接$/}).evaluate(element=>element.click());
    await page.locator('.wj-model-connections-edit').evaluate(element=>element.click());
    const editor=page.locator('.wj-model-connections-editor');
    await editor.locator('.wj-assistant-api-settings-row input[type="password"]').first().waitFor({state:'attached'});
    const channelName=editor.locator('.wj-assistant-api-settings-row input[type="password"]').evaluateAll(elements=>{
      const input=elements.find(element=>element.closest('.wj-assistant-api-settings-row')?.querySelector('input')?.value==='QA empty provider');
      const name=input?.closest('.wj-assistant-api-settings-row')?.querySelector('input');
      if(!name)return false;
      const setter=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set;
      setter.call(name,'QA adjusted while reviewing');
      name.dispatchEvent(new Event('input',{bubbles:true}));return true;
    });
    assert(await channelName);
    await page.locator('.wanjuan-app-nav-click-zone').filter({hasText:/^(Canvas|画布)$/}).evaluate(element=>element.click());
    await card.getByRole('button',{name:/Confirm and save|确认并保存/}).click();await phase('stale');
    await page.waitForFunction(async()=>{const s=await chrome.storage.local.getWithStatus(['apiConfigs']);const c=s.values.apiConfigs.find(c=>c.id==='qa-empty');return s.reliable===true&&c.name==='QA adjusted while reviewing'&&!c.key;});
    assert.equal((await presses()).length,4);
    stage='stale conversation';
    await ask(b);await phase('diagnosed');await preview();
    const session=page.locator('.wj-assistant-header-session'),previousSession=await session.inputValue();
    await page.locator('.wj-assistant-overflow').getByRole('button',{name:/New conversation|新建会话|新建對話/,includeHidden:true}).evaluate(element=>element.click());
    await page.waitForFunction(old=>document.querySelector('.wj-assistant-header-session')?.value!==old,previousSession);
    await card.waitFor({state:'hidden'});
    await session.selectOption(previousSession);await card.waitFor({state:'hidden'});
    await page.waitForFunction(old=>{const field=document.querySelector('.wj-assistant-header-session');return field?.value===old&&!field.disabled;},previousSession);
    await page.evaluate(()=>{window.qaDiagnosisFailUnknown=false;});
    for(const [id,action,parameters,model] of [
      ['qa-image','onGenerate',['1024x1024','gpt-image-1'],'gpt-image-1'],
      ['qa-video','onGenerateVideo',['1280x720','qa-video','5',undefined,'16:9'],'qa-video'],
    ]){
      stage=`media failure identity: ${id}`;
      const media=page.locator(`.react-flow__node[data-id="${id}"]`);
      await page.waitForFunction(({id,action})=>window.__wanjuanCanvasNodesSnapshot?.some(n=>n.id===id&&typeof n.data[action]==='function'),{id,action});
      await page.evaluate(async({id,action,parameters})=>{const n=window.__wanjuanCanvasNodesSnapshot.find(n=>n.id===id);await n.data[action](n.id,n.data.prompt,...parameters);},{id,action,parameters});
      await media.locator('.wj-node-ask-assistant').waitFor({state:'attached'});
      await ask(media);await phase('diagnosed');
      await card.getByText(/rejected authentication|拒绝了认证/).waitFor();
      await card.getByText(model,{exact:true}).last().waitFor();
      assert.doesNotMatch(await card.innerText(),markers);
    }
    assert((await presses()).length>=6);
    stage='stale project';
    await ask(b);await phase('diagnosed');await preview();
    const switcher=page.locator('select').filter({has:page.locator('option[value="diagnosis-prj-b"]')}).first();
    await switcher.selectOption('diagnosis-prj-b',{force:true});await card.waitFor({state:'hidden'});
    assert(await keyEquals(newKey));
    stage='stale after removing and restoring the same node';
    await switcher.selectOption('diagnosis-prj-a',{force:true});
    await b.locator('.wj-node-ask-assistant').waitFor({state:'attached'});
    await ask(b);await phase('diagnosed');await preview();
    await b.focus();await b.press('Enter');
    await page.waitForFunction(()=>window.__wanjuanCanvasNodesSnapshot?.some(n=>n.id==='qa-missing-node'&&n.selected));
    await b.press('Delete');await b.waitFor({state:'detached'});
    // Deliberately reuse the deleted ID via the React Flow node-change owner.
    // User-created nodes normally get new IDs, so inject only this fixture.
    assert(await page.evaluate(()=>{
      const element=document.querySelector('.react-flow');
      const fiberKey=Object.keys(element).find(key=>key.startsWith('__reactFiber$'));
      for(let fiber=element[fiberKey];fiber;fiber=fiber.return){
        const props=fiber.memoizedProps;
        if(typeof props?.onNodesChange!=='function'||!Array.isArray(props.nodes))continue;
        props.onNodesChange([{type:'add',item:{id:'qa-missing-node',type:'textNode',position:{x:550,y:100},data:{prompt:'Newly rebuilt fixture',selectedModel:'qa-missing'},style:{width:350,height:370}}}]);
        return true;
      }
      return false;
    }));
    await b.waitFor({state:'attached'});
    await card.getByRole('button',{name:/Confirm and save|确认并保存/}).click();await phase('stale');
    assert(await page.evaluate(async()=>{const s=await chrome.storage.local.getWithStatus(['apiConfigs']);return s.reliable===true&&!s.values.apiConfigs.find(c=>c.id==='qa-empty')?.key;}));
    assert.deepEqual(pageErrors,[]);
    console.log('PASS_DESKTOP_UNIFIED_DIAGNOSIS_OFFLINE_GUIDE_AND_EXACT_FAILURE_REGRESSION');
  }catch(error){
    console.error(`Desktop diagnosis QA failed at ${stage}: ${String(error?.message||error).replace(/[^\n]*(PRIVATE_RAW|PRIVATE_QUERY|sk-synthetic)[^\n]*/gi,'[redacted]')}`);
    if(stderr.join('').includes('NODE_MODULE_VERSION'))console.error('Native dependency version mismatch');
    if(page){
      const status=await page.evaluate(async()=>({
        node:(window.__wanjuanCanvasNodesSnapshot||[]).filter(n=>n.id.startsWith('qa-')).map(n=>({id:n.id,hasAction:typeof n.data.onGenerateText==='function',model:n.data.selectedModel,error:n.data.errorMessage,loading:n.data.loading,task:n.data.taskId})),
        calls:window.qaDiagnosisCalls?.length,classes:Array.from(document.querySelectorAll('.wj-node-ask-assistant,.wj-node-diagnosis'),n=>n.className),
        render:document.querySelector('[data-id="qa-failure-node"]')?.innerText.slice(0,180),card:document.querySelector('.wj-node-diagnosis')?.innerText.slice(0,500),
        tasks:(await window.__wanjuanAutomation?.tasks())?.tasks?.map(({id,nodeId,projectId,status})=>({id,nodeId,projectId,status}))})).catch(()=>null);
      console.error(JSON.stringify({status,pageErrors}).replace(/PRIVATE_RAW|PRIVATE_QUERY|sk-synthetic[^"\s]+/gi,'[redacted]'));
    }
    process.exitCode=1;
  }finally{
    if(browser){const cdp=await browser.newBrowserCDPSession().catch(()=>null);await cdp?.send('Browser.close').catch(()=>{});}
    if(child.exitCode===null)await Promise.race([quit,delay(2500)]);
    if(child.exitCode===null&&child.signalCode===null){child.kill('SIGTERM');await Promise.race([quit,delay(2000)]);}
    if(process.platform==='darwin'&&fs.existsSync(path.join(root,'build/native-tools/macos-account-keychain'))){
      spawnSync(path.join(root,'build/native-tools/macos-account-keychain'),[],{input:JSON.stringify({operation:'qa-delete',value:'',qaService:plan.env.STARCANVAS_KEYCHAIN_QA_SERVICE}),env:{...plan.env},timeout:5000,stdio:['pipe','ignore','ignore']});
    }
    if(child.exitCode!==null||child.signalCode!==null)fs.rmSync(scratch,{recursive:true,force:true});
  }
}
run().catch(()=>{console.error('DESKTOP_DIAGNOSIS_RUNNER_FAILED');process.exitCode=1;});
