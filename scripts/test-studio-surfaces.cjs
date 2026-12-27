// Isolated desktop smoke, no debug port, account, provider or external assets.
const path=require('node:path'),fs=require('node:fs'),assert=require('node:assert/strict');
if(!process.versions.electron){
  const {createCandidateLaunchPlan}=require('./candidate-launch-plan.cjs');
  const root=path.resolve(__dirname,'..');
  const plan=createCandidateLaunchPlan({projectRoot:root,env:{...process.env,STARCANVAS_CANDIDATE_APP:root,STARCANVAS_CANDIDATE_USER_DATA:'',WANJUAN_DEV_SERVER_URL:'',WANJUAN_DEBUG:'1'}});
  const result=require('node:child_process').spawnSync(plan.command,[__filename,...plan.args.slice(1),...(process.env.SC_REDUCED?["--force-prefers-reduced-motion"]:[]),'--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1'],{env:plan.env,cwd:root,timeout:28000,stdio:'inherit'});
  process.exit(result.status??1);
}
const {app}=require('electron');
assert.equal(process.env.STARCANVAS_ISOLATED_CANDIDATE_QA,'1');
app.getAppPath=()=>path.resolve(__dirname,'..');
if(process.platform==='darwin')app.dock.hide();
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function smoke(win){
  const wc=win.webContents,run=code=>wc.executeJavaScript(code);
  const wait=async expr=>{
    for(let i=0;i<80;i++){if(await run(expr))return; await delay(60)}
    throw Error('Timeout '+expr);
  };
  const snap=async name=>{
    await delay(350);
    const dir=process.env.SC_CAPTURE_DIR;
    if(dir)fs.writeFileSync(path.join(dir,name+'.png'),(await wc.capturePage()).resize({width:1050}).toPNG());
  };
  const hit=async selector=>assert(await run(`(() => {
    const el=document.querySelector(${JSON.stringify(selector)});
    if(!el)return false;
    const r=el.getBoundingClientRect();
    return el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
  })()`),selector+' is obstructed');
  const click=async selector=>{
    await hit(selector);
    await run(`document.querySelector(${JSON.stringify(selector)}).click()`);
    await delay(195);
  };
  assert.equal(fs.realpathSync(app.getPath('userData')),fs.realpathSync(process.env.WANJUAN_TEST_USER_DATA_PATH));
  await wait("document.querySelectorAll('.wanjuan-app-nav-tab').length===5 && !!document.querySelector('.wj-welcome')");
  await run("document.querySelector('.wj-welcome .wj-assistant-text-button').click()");
  await wait("!document.querySelector('.wj-welcome') && !document.querySelector('#wanjuan-boot-splash')");
  const tab=i=>click('.wanjuan-app-top-nav > button:nth-of-type('+(i+1)+') .wanjuan-app-nav-click-zone');
  await wait("!!document.querySelector('.wanjuan-empty-canvas-action')");
  await snap('canvas');
  await click('.wanjuan-task-toggle');
  await hit('.wanjuan-task-drawer-header');
  await click('.wanjuan-task-toggle');
  const fixture=loading=>run('window.__wanjuanCanvasDebug.loadFixture(2,{withResults:false,loadingIndex:'+loading+'})');
  await fixture(1);
  await wait("!!document.querySelector('.wanjuan-flow-edge-energy-flow')");
  const reduced=await run("matchMedia('(prefers-reduced-motion: reduce)').matches");
  if(process.env.SC_REDUCED)assert(reduced);
  const flow=await run("getComputedStyle(document.querySelector('.wanjuan-flow-edge-energy-flow')).animationName");
  if(reduced)assert.equal(flow,'none'); else assert.notEqual(flow,'none');
  await fixture(-1);
  await wait("!!document.querySelector('.wanjuan-flow-edge-main') && !document.querySelector('.wanjuan-flow-edge-energy-flow')");
  await delay(230);
  await run("window.__wanjuanCanvasDebug.selectNodesByType('promptNode'); window.__wanjuanCanvasDebug.setViewport({x:300,y:180,zoom:1.2})");
  await wait("!!document.querySelector('.react-flow__node.selected')");
  // A permanently composited node layer resamples text after fractional zoom.
  const layers = () => run(`['.react-flow__renderer','.react-flow__nodes'].map(s => getComputedStyle(document.querySelector(s)).willChange)`);
  const pointer = name => run(`document.querySelector('.react-flow__pane').dispatchEvent(new PointerEvent('${name}',{bubbles:true,button:0,pointerId:37}))`);
  assert.deepEqual(await layers(), ['auto','auto']);
  for (const end of ['pointerup','pointercancel']) {
    await pointer('pointerdown');
    assert.deepEqual(await layers(), ['transform','transform']);
    await pointer(end);
    assert.deepEqual(await layers(), ['auto','auto']);
  }
  await snap('nodes');
  const checkBackground = async () => {
    // Both the flow library and the application subscribe globally while mounted.
    for (const [key,code,ctrlKey] of [['Delete','Delete',false],['Backspace','Backspace',false],['t','KeyT',true],['z','KeyZ',true]]) {
      const consumed=await run(`(() => {
        const opts={key:${JSON.stringify(key)},code:${JSON.stringify(code)},ctrlKey:${ctrlKey},bubbles:true,cancelable:true};
        const e=new KeyboardEvent('keydown',opts);
        document.body.dispatchEvent(e);
        setTimeout(()=>document.body.dispatchEvent(new KeyboardEvent('keyup',opts)),35);
        return e.defaultPrevented;
      })()`);
      await delay(80);
      assert.equal(consumed,false,'hidden canvas captured '+key);
      assert(await run("window.__wanjuanCanvasDebug.nodeSnapshot('wanjuan-perf-1').selected && window.__wanjuanCanvasDebug.snapshot().nodes===2 && window.__wanjuanCanvasDebug.snapshot().edges===1"),'background changed on '+key);
    }
  };
  await tab(1);
  await checkBackground();
  assert(await run("[...document.querySelectorAll('.wanjuan-resource-footer button')].every(b=>b.disabled)"));
  assert(await run(`(()=>{const a=document.querySelector('.wj-assistant-launch:not(.wj-assistant-toolbar-launch)')?.getBoundingClientRect();
    return !a||[...document.querySelectorAll('.wanjuan-resource-footer button')].every(b=>b.getBoundingClientRect().right<=a.left)})()`));
  await snap('resources');
  await click('.wanjuan-resource-filter-button:nth-child(2)');
  assert(await run("document.querySelector('.wanjuan-resource-filter-button:nth-child(2)').getAttribute('aria-pressed')==='true'"));
  await click('.wanjuan-resource-next');
  await hit('.wanjuan-canvas-bottom-dock');
  assert.equal(await run("document.querySelectorAll('.react-flow__node').length"),2);
  await tab(2);
  await wait("!!document.querySelector('.wj-assistant-workbench,.wanjuan-agent-page.visible')");
  await checkBackground();
  await snap('agents');
  await tab(3);
  await wait("!!document.querySelector('.wanjuan-workspace-header')?.offsetWidth");
  await hit('.wanjuan-workspace-search');
  await hit('.wanjuan-workspace-sidebar');
  await checkBackground();
  await snap('workspace');
  await tab(2);
  await hit('.wj-assistant-workbench');
  await tab(4);
  await wait("!!document.querySelector('.wanjuan-settings-page.visible')");
  await checkBackground();
  await snap('settings');
  await click('.wanjuan-settings-nav-item:nth-of-type(2)');
  await wait("!!document.querySelector('.wj-quick-connect')");
  await snap('models');
  await run("document.documentElement.classList.remove('theme-graphite','theme-dark');document.documentElement.classList.add('theme-light')");
  await snap('light');
  win.setContentSize(1024,720);
  await tab(1);
  assert(await run("document.querySelector('.wanjuan-resource-toolbar').scrollWidth<=innerWidth+1"));
  await hit('.wanjuan-resource-next');
  await snap('compact');
  await click('.wanjuan-resource-next');
  await run("window.__wanjuanCanvasDebug.loadFixture(5)");
  await wait("window.__wanjuanCanvasDebug.inspectFixtureData().audioResults===1");
  await tab(1);
  await click('.wanjuan-resource-favorite-filter');
  await wait("!!document.querySelector('.wanjuan-resource-empty-filter .wanjuan-resource-next')");
  await click('.wanjuan-resource-empty-filter .wanjuan-resource-next');
  await wait("!!document.querySelector('.wanjuan-resource-card')");
  await hit('.wanjuan-resource-footer button:last-child');
  assert(await run("document.querySelector('.wanjuan-resource-favorite-filter').getAttribute('aria-pressed')==='false'"));
  process.stdout.write('PASS studio: 5 pages, drawer, nodes, edge states, workspace hit, resource controls, compact; reduce='+reduced+'\n');
}
app.once('browser-window-created',(_,win)=>{
  win.show=()=>{};win.focus=()=>{};win.setContentSize(1320,860);
  win.webContents.setBackgroundThrottling(false);
  win.webContents.once('did-finish-load',()=>smoke(win).then(()=>app.exit(0)).catch(error=>{process.stderr.write(String(error.stack).slice(0,360)+'\n');app.exit(1)}));
});
setTimeout(()=>app.exit(2),23000);
require('../electron/main/index.cjs');
