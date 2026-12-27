const {app,BrowserWindow,session}=require("electron");
const fs=require("node:fs"),path=require("node:path"),os=require("node:os"),assert=require("node:assert/strict");
const temp=fs.mkdtempSync(path.join(os.tmpdir(),"sc-quick-ui-"));
app.setPath("userData",temp);app.setPath("sessionData",temp);app.disableHardwareAcceleration();
if(process.platform==="darwin")app.dock.hide();
const delay=ms=>new Promise(r=>setTimeout(r,ms));
const fixture=()=>{
 const store={}, empty=()=>{}, event={addListener:empty,removeListener:empty};
 const cb=(fn,v)=>{if(typeof fn==="function")queueMicrotask(()=>fn(v));return Promise.resolve(v)};
 Object.assign(window.chrome??={},{
 runtime:{id:"win-smoke",getManifest:()=>({version:"1.5.1"}),onMessage:event,sendMessage:()=>Promise.resolve({})},
 tabs:{getCurrent:f=>cb(f,{}),query:(q,f)=>cb(f,[]),onUpdated:event,onActivated:event},
 storage:{onChanged:event,local:{get:(k,f)=>cb(f,structuredClone(store)),getWithStatus:(k,f)=>cb(f,{reliable:true,values:structuredClone(store)}),set:(v,f)=>{Object.assign(store,structuredClone(v));return cb(f)},remove:(k,f)=>cb(f)}}});
 window.qaStore=store;window.reads=0;
 window.wanjuanDesktop={abortProxyFetch:async()=>{},proxyFetch:async req=>{
 if(req.url!=="https://api.fixture.invalid/v1/models"||req.method!=="GET"||!req.strictRelay)throw Error("unexpected request");
 window.reads++;
 if(req.headers.Authorization!=="Bearer TEST_FIXTURE_ONLY")return {status:401};
 return {status:200,bodyBase64:btoa(JSON.stringify({data:["gpt-4o-mini","deepseek-chat","gpt-image-1","sora-2","cc-muse2","cc-sd2.6-720","whisper-1","tts-1","suno_music","unknown-opaque"]}))};
 }};
};
const deadline=setTimeout(()=>app.exit(2),17000);
app.whenReady().then(async()=>{
 session.defaultSession.webRequest.onBeforeRequest({urls:["http://*/*","https://*/*","ws://*/*","wss://*/*"]},(_,cb)=>cb({cancel:true}));
 const root=path.resolve(__dirname,"..","dist");
 fs.cpSync(root,path.join(temp,"dist"),{recursive:true,filter:f=>!f.endsWith(".map")});
 const entry=path.join(temp,"dist","index.html");
 fs.writeFileSync(entry,fs.readFileSync(entry,"utf8").replace("<head>","<head><script>("+fixture.toString()+")()</script>"));
 const w=new BrowserWindow({show:false,width:1170,height:800,webPreferences:{offscreen:true,sandbox:true,backgroundThrottling:false}});
 const wc=w.webContents, run=s=>wc.executeJavaScript(s);
 wc.on("console-message",(_,m)=>{if(m.level==='error')console.log('error:',m.message.slice(0,120))});
 await w.loadFile(entry);
 await wc.insertCSS(fs.readFileSync(path.resolve(__dirname,"../electron/main/ui-overrides.css"),"utf8"));
 const wait=async s=>{for(let i=0;i<55;i++){if(await run(s))return;await delay(65)}
 throw Error("not ready: "+s+"; "+await run('document.body.innerText.slice(0,380)'))};
 const capture=async title=>{
 await delay(220);
 if(process.env.SC_CAPTURE_DIR)fs.writeFileSync(path.join(process.env.SC_CAPTURE_DIR,title+".png"),(await wc.capturePage()).resize({width:Math.min(w.getSize()[0],1000)}).toPNG());
 };
 await wait("document.querySelector('.wj-welcome .wj-assistant-primary')?.textContent.includes('画布')");
 // The isolated renderer has no desktop preload to dismiss the boot splash.
 await run("document.getElementById('wanjuan-boot-splash')?.remove()");
 await capture("welcome");
 await run("document.querySelector('.wj-welcome-divider').click()");
 await wait("!!document.querySelector('.wj-welcome-accounts')");
 await run("document.querySelector('.wj-welcome .wj-assistant-primary').click()");
 await wait("!!document.querySelector('.wj-quick-fields input')");
 await capture("connect");
 assert.equal(await run("document.querySelector('.wj-other-methods').open"),false);
 await run("document.querySelector('.wj-other-methods summary').click()");
 await wait("!!document.querySelector('.wj-other-methods[open] button')?.offsetWidth");
 await run("document.querySelector('.wj-other-methods summary').click()");
 await run(`window.form=document.querySelector('.wj-quick-connect form'); window.fields=form.querySelectorAll('input');
 fields[0].value='https://api.fixture.invalid/v1';fields[1].value='BAD_FIXTURE';form.requestSubmit()`);
 await wait("!!document.querySelector('.wj-quick-connect [role=alert]')");
 assert.equal(await run("fields[1].type==='password'&&!qaStore.apiConfigs?.length&&reads===1"),true);
 await run("fields[1].value='TEST_FIXTURE_ONLY'; form.requestSubmit();");
 await wait("!!document.querySelector('.wj-quick-result')");
 assert.equal(await run("reads===2&&qaStore.apiConfigs.length===1&&qaStore.textModel.includes('gpt-4o-mini')&&qaStore.videoModel.split(String.fromCharCode(10)).join(',')==='sora-2,cc-muse2'&&qaStore.seedanceModel==='cc-sd2.6-720'&&qaStore.drawingModel==='gpt-image-1'&&qaStore.audioModel.includes('whisper-1')&&qaStore.ttsMusicModel==='suno_music'&&!document.body.innerText.includes('TEST_FIXTURE_ONLY')"),true);
 await capture("saved");
 if(await run("matchMedia('(prefers-reduced-motion: reduce)').matches")) {
   // Global reduced-motion styles keep 0.001ms for transitionend listeners.
   assert.equal(await run("getComputedStyle(document.querySelector('.wj-model-connections-tabs'),'::before').transitionProperty"),'none');
   assert.equal(await run("getComputedStyle(document.querySelector('.wj-quick-result')).animationName"),'none');
   console.log('PASS reduced motion');
 }
 await run("document.querySelector('.wj-model-connections-tabs button:last-child').click()");
 await wait("document.querySelector('.wj-model-connections-tabs').dataset.section==='api' && !!document.querySelector('.wj-model-connections-edit')");
 await run("document.querySelector('.wj-model-connections-tabs button:first-child').click()");
 await wait("document.querySelector('.wj-model-connections-tabs').dataset.section==='models' && !!document.querySelector('.wj-quick-search input')");
 await run("document.documentElement.className='theme-light';");
 w.setSize(780,720);await delay(200);await capture("narrow");
 assert.equal(await run("document.querySelector('.wj-model-connections').scrollWidth <= document.querySelector('.wj-model-connections').clientWidth+1"),true);
 await run("Array.from(document.querySelectorAll('.wj-quick-groups button')).find(b=>b.textContent.includes('即梦')).click()");
 await wait("document.querySelectorAll('.wj-model-connections-list li').length===1 && document.querySelector('.wj-model-connections-list li').innerText.includes('cc-sd2.6-720')");
 await run("Array.from(document.querySelectorAll('.wj-quick-groups button')).find(b=>b.textContent.includes('视频')).click()");
 await wait("document.querySelectorAll('.wj-model-connections-list li').length===2 && document.querySelector('.wj-model-connections-list ul').innerText.includes('cc-muse2') && !document.querySelector('.wj-model-connections-list ul').innerText.includes('cc-sd2.6-720')");
 await run("document.querySelector('.wj-quick-groups button').click()");
 await wait("document.querySelectorAll('.wj-model-connections-list li').length===2");
 assert.equal(await run("document.querySelector('.wj-quick-groups button').getAttribute('aria-pressed')"),"true");
 await run("document.querySelector('.wj-kind-clear').click()");
 await wait("document.querySelectorAll('.wj-model-connections-list li').length===9");
 await run(`const el=document.querySelector('.wj-quick-search input');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,'sora');el.dispatchEvent(new Event('input',{bubbles:true}));`);
 await wait("document.querySelectorAll('.wj-model-connections-list li').length===1");
 await run("document.querySelector('.wj-quick-result .wanjuan-settings-save-button').click()");
 await wait("document.querySelector('.wanjuan-settings-page')?.classList.contains('invisible') && !!document.querySelector('.react-flow')");
 console.log("PASS quick connect: welcome, auth error, retry, settings readback, alternative methods, tabs, 6 groups, narrow, search, canvas");
 clearTimeout(deadline);app.exit(0);
}).catch(e=>{console.error(e.message.slice(0,520));app.exit(1)});
