const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const {spawnSync}=require('node:child_process');
const unzip=require('unzipper');
const {agentKit,connectionFor,probeConnection,localOptions}=require('../electron/main/agent-connection.cjs');
const root=path.resolve(__dirname,'..');
const userData=fs.mkdtempSync(path.join(os.tmpdir(),'starcanvas-connect-'));
const cliRoot=path.join(root,'bin');
const options={userData,cliRoot,executable:process.execPath};
const marker='synthetic-never-read-this-profile';
const filename=path.join(userData,'starcanvas-automation.json');
fs.writeFileSync(filename,JSON.stringify({token:marker}));
const cli=(...args)=>spawnSync(process.execPath,[path.join(cliRoot,'starcanvas.mjs'),...args],
  {env:{...process.env,STARCANVAS_AUTOMATION_FILE:filename,AGENT_TEST_PRIVATE:marker},encoding:'utf8',timeout:5000});
test.after(()=>fs.rmSync(userData,{recursive:true,force:true}));

test('fixed same-profile configuration, no credential or inherited env in the snippet',()=>{
  const conf=connectionFor(options);
  const {command,args,type,env}=conf.mcpServers.starcanvas;
  assert.equal(command,process.execPath);
  assert.equal(type,'stdio');
  assert.deepEqual(args,[path.join(cliRoot,'starcanvas-mcp.mjs')]);
  assert.deepEqual(env,{ELECTRON_RUN_AS_NODE:'1',STARCANVAS_AUTOMATION_FILE:filename});
  assert.deepEqual(localOptions({isPackaged:false,getAppPath:()=>root,getPath:()=>userData}),options);
  assert.throws(()=>connectionFor({...options,cliRoot:userData}));
  assert.throws(()=>agentKit('../file',options));
  const generated=JSON.parse(cli('connect').stdout);
  assert.deepEqual(generated.mcpServers.starcanvas,{type,command,args,env:{STARCANVAS_AUTOMATION_FILE:filename}});
});
test('disabled or missing desktop is not a successful connection',async()=>{
  const result=await probeConnection(options);
  assert.deepEqual(result,{ok:false,stage:'desktop'});
  const failure=cli('doctor');
  assert.equal(failure.status,1);
  assert.equal(JSON.parse(failure.stderr).ok,false);
  assert(!failure.stderr.includes(marker));
});
test('WorkBuddy kit contains only local connection metadata and a skill',async()=>{
  const buffer=agentKit('workbuddy',options);
  assert(!buffer.includes(marker));
  const contents=await unzip.Open.buffer(buffer);
  assert.deepEqual(contents.files.map(f=>f.path).sort(),['connector-meta.json','icon.svg','mcp.json','skills/starcanvas/SKILL.md']);
  const read=async name=>(await contents.files.find(f=>f.path===name).buffer()).toString();
  assert.deepEqual(JSON.parse(await read('mcp.json')),connectionFor(options));
  assert.equal(JSON.parse(await read('connector-meta.json')).source,'starcanvas');
  assert(!(await read('skills/starcanvas/SKILL.md')).includes('scripts/run.mjs'));
});
test('Doubao standalone and pinned kits include only approved dependencies',async()=>{
  const portable=agentKit('doubao',{cliRoot});
  assert(!portable.includes(userData));
  assert(!portable.includes(root));
  const kit=agentKit('doubao',options);
  assert(kit.includes(filename.replaceAll('\\','\\\\')));
  assert(!kit.includes(marker));
  const entries=(await unzip.Open.buffer(kit)).files;
  assert.equal(entries.length,11);
  assert(entries.every(f=>f.path==='SKILL.md'||/^scripts\/[a-zA-Z0-9.-]+$/.test(f.path)));
  const skill=(await entries.find(f=>f.path==='SKILL.md').buffer()).toString();
  assert(skill.startsWith('---\nname: starcanvas\n'));
  assert(skill.includes('scripts/run.mjs doctor'));
});
test('Basic settings expose connection controls in all three locales without running checks',()=>{
  const ts=require('typescript'),react=require('react');
  const {renderToStaticMarkup}=require('react-dom/server');
  require.extensions['.ts']=require.extensions['.tsx']=(m,file)=>m._compile(ts.transpileModule(fs.readFileSync(file,'utf8'),{
    compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX},fileName:file
  }).outputText,file);
  require.extensions['.css']=()=>{};
  const {WanJuanSettingsBasicTab}=require('../src/renderer/components/settings-basic-tab.tsx');
  for (const [appLanguage,action] of [['zh-CN','复制验证指令'],['zh-TW','複製驗證指令'],['en-US','Copy test prompt']]) {
    const html=renderToStaticMarkup(react.createElement(WanJuanSettingsBasicTab,{
      $e:{type:'FREE'},appLanguage,wanjuanT:x=>x,normalizeThemeMode:x=>x,currentLimits:{},users:[],presetPrompts:[]
    }));
    assert(html.includes(action) && html.includes('WorkBuddy'));
    assert(!html.includes('STARCANVAS_AUTOMATION_FILE'));
  }
});
test('trusted IPC requires a native choice, refuses overwrites and ignores untrusted origins',async()=>{
  const refs=require('../electron/main/electron-refs.cjs');
  const handlers=new Map();
  const destination=path.join(userData,'local.zip');
  let choice={canceled:true},dialogs=0;
  Object.assign(refs,{
    app:{isPackaged:false,getAppPath:()=>root,getPath:()=>userData,getVersion:()=>'1.5.1'},
    ipcMain:{handle:(name,handler)=>handlers.set(name,handler),on:()=>{}},
    dialog:{showSaveDialog:async()=>{dialogs++;return choice;}},
    BrowserWindow:{fromWebContents:()=>({})}
  });
  const url='http://127.0.0.1:41111';
  require('../electron/main/runtime-state.cjs').setDesktopBaseUrl(url);
  require('../electron/main/ipc.cjs').registerDesktopIpc();
  const call=handlers.get('wanjuan:agent-connection');
  const event={senderFrame:{url:url+'/index.html'}};
  assert.equal((await call({senderFrame:{url:'https://invalid.example/'}},'workbuddy')).ok,false);
  assert.equal((await call(event,{action:'doubao',path:destination})).ok,false);
  assert.equal(dialogs,0);
  assert.deepEqual((await call(event,'config')).config,connectionFor(options));
  assert.equal((await call(event,'doubao')).canceled,true);
  assert(!fs.existsSync(destination));
  choice={canceled:false,filePath:destination};
  assert.equal((await call(event,'workbuddy')).ok,true);
  assert.equal((await call(event,'doubao')).stage,'exists');
  assert.deepEqual(fs.readFileSync(destination),agentKit('workbuddy',options));
});
