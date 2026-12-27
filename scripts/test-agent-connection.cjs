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

const installer=require('../electron/main/agent-skill-install.cjs');
function layout(platform='darwin'){
  const home=fs.mkdtempSync(path.join(userData,"主目录 ' $ "))
  const appData=path.join(home,'AppData'),localData=path.join(home,'Local');
  return {...options,home,appData,localData,platform};
}
function profile(root,product,name,segment=product==='Doubao'?'.doubao':'.doubaowork') {
  const dir=path.join(root,product,name,segment,'agent_mode','workspace','.user_skills');
  fs.mkdirSync(dir,{recursive:true});
  return dir;
}
const ready=async()=>({ok:true});
test('macOS: choose a single profile, include embedded Work mode, pin executable paths and reuse exact files',async()=>{
  const opts=layout();
  const a=profile(opts.appData,'Doubao','A');
  const b=profile(opts.appData,'DoubaoWork','B');
  const targets=installer.scan(opts);
  assert.equal(targets.length,2);
  assert(!JSON.stringify(targets).includes(opts.home));
  const id=targets.find(t=>t.label.endsWith('B')).id;
  assert.deepEqual(await installer.install(opts,id,ready),{ok:true,reused:false});
  assert(!fs.existsSync(path.join(a,'starcanvas')));
  const dir=path.join(b,'starcanvas');
  const script=path.join(dir,'scripts','starcanvas.sh');
  const content=fs.readFileSync(script,'utf8');
  assert(content.includes(filename));
  assert(!content.includes(marker));
  const before=fs.statSync(script).ino;
  assert.deepEqual(await installer.install(opts,id,ready),{ok:true,reused:true});
  assert.equal(fs.statSync(script).ino,before);
  if(process.platform!=='win32'){
    const result=spawnSync('/bin/sh',[script,'tools'],{env:{PATH:'/usr/bin:/bin'},encoding:'utf8'});
    assert.equal(result.status,0,result.stderr);
    assert.equal(JSON.parse(result.stdout).length,32);
  }
  const read=()=>installer.scan(opts).find(t=>t.id===id).lastRead;
  installer.recordRead(id,{status:'pending',result:{projects:[]}});
  installer.recordRead(id,{status:'completed',result:{edges:[]}});
  assert.equal(read(),0);
  installer.recordRead(id,{status:'completed',result:{projects:[]}});
  assert(read()>0);
  fs.appendFileSync(script,'# user change');
  assert.equal((await installer.install(opts,id,ready)).stage,'conflict');
  assert(fs.readFileSync(script,'utf8').endsWith('# user change'));
});
test('Windows: match only known standalone roots, BOM-safe PowerShell with no policy override',async()=>{
  const opts=layout('win32');
  const a=profile(opts.localData,path.join('DoubaoWork','User Data'),'Default');
  profile(opts.appData,'DoubaoWork','Default');
  profile(opts.appData,'Doubao','Unsupported');
  const targets=installer.scan(opts);
  assert.equal(targets.length,2);
  const chosen=targets.find(t=>t.label.endsWith('(Local)'));
  assert((await installer.install(opts,chosen.id,ready)).ok);
  const shell=fs.readFileSync(path.join(a,'starcanvas','scripts','starcanvas.ps1'),'utf8');
  assert(shell.startsWith('\uFEFF')&&shell.includes('@args')&&!/bypass/i.test(shell));
});
test('WorkBuddy: no client configuration rewrite, no writes before desktop readiness or into a conflicting skill',async()=>{
  const opts=layout();
  const root=path.join(opts.home,'.workbuddy'),dir=path.join(root,'skills','starcanvas');
  assert.deepEqual(installer.scan(opts),[]);
  fs.mkdirSync(root);
  fs.writeFileSync(path.join(root,'mcp.json'),marker);
  const [{id}]=installer.scan(opts);
  assert.equal((await installer.install(opts,id,async()=>({ok:false,stage:'desktop'}))).stage,'desktop');
  assert(!fs.existsSync(dir));
  fs.mkdirSync(dir,{recursive:true});
  fs.writeFileSync(path.join(dir,'SKILL.md'),'custom');
  assert.equal((await installer.install(opts,id,ready)).stage,'conflict');
  assert.equal(fs.readFileSync(path.join(dir,'SKILL.md'),'utf8'),'custom');
  assert.equal(fs.readFileSync(path.join(root,'mcp.json'),'utf8'),marker);
});
test('reject path input, concurrent clicks, vanished profiles and symlink targets',async()=>{
  const opts=layout();
  for(const host of ['.trae-cn','.qoder-cn']) fs.mkdirSync(path.join(opts.home,host));
  assert.equal((await installer.install(opts,'../other',ready)).stage,'missing');
  const dirs=installer.scan(opts);
  assert.equal(dirs.length,2);
  const id=dirs[0].id;
  const first=installer.install(opts,id,ready);
  assert.equal((await installer.install(opts,id,ready)).stage,'busy');
  assert((await first).ok);
  const qoder=path.join(opts.home,'.qoder-cn');
  const removed=await installer.install(opts,dirs[1].id,async()=>{
    fs.renameSync(qoder,qoder+'.moved');return {ok:true};
  });
  assert.equal(removed.stage,'missing');
  fs.symlinkSync(qoder+'.moved',qoder,'junction');
  assert.equal(installer.scan(opts).length,1);
  assert(!fs.existsSync(path.join(qoder,'skills')));
});
test('skill CLI shares actual schemas and fails closed for unknown or incomplete calls',()=>{
  const tools=JSON.parse(cli('tools').stdout);
  assert.equal(tools.length,32);
  assert(tools.includes('starcanvas_canvas_preview'));
  assert(JSON.parse(cli('tools','starcanvas_canvas_preview').stdout).inputSchema.required.includes('projectId'));
  assert.equal(cli('call','other_shell_command').status,1);
  assert.equal(cli('call','starcanvas_canvas_preview').status,1);
});
