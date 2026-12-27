// Real text-generation hook, synthetic state and closed-network fake fetch.
const assert=require('node:assert/strict'),fs=require('node:fs'),Module=require('node:module'),ts=require('typescript');
for(const ext of ['.ts','.tsx'])require.extensions[ext]=(module,file)=>module._compile(ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX},fileName:file}).outputText,file);
const load=Module._load;Module._load=function(name,parent,...rest){if(name==='react'&&parent?.filename.endsWith('useTextGeneration.ts'))return {useCallback:fn=>fn};return load.call(this,name,parent,...rest)};
const {useTextGeneration}=require('../src/renderer/hooks/useTextGeneration.ts');Module._load=load;
const {buildAssistantSelectedTaskResponse}=require('../src/renderer/lib/assistant-onboarding.ts');
const {mediaUrlToDataUrl}=require('../src/renderer/lib/reference-media.ts');
const PRIVATE='SYNTHETIC_PRIVATE';
async function run({configuration, dynamic=false,fail=false,video=false,late=false,network=false,stopped=false,switched=false}={}){
 let nodes=[{id:'qa-text',type:'textNode',data:{selectedContextResources:video?[{type:'video',url:`https://media.invalid/${PRIVATE}.mp4?token=${PRIVATE}`}]:[]}}],edges=[],tasks=[],requests=[],notices=[],logs=[],assets=[];
 const oldConsole={log:console.log,warn:console.warn,error:console.error},oldFetch=global.fetch,oldWindow=global.window,oldStorage=global.localStorage;
 console.log=(...x)=>logs.push(x);console.warn=(...x)=>logs.push(x);console.error=(...x)=>logs.push(x);
 global.localStorage={getItem:()=>null,setItem:()=>{}};global.window={wanjuanDesktop:{}};
 const projectIdRef = {current:'qa-project'};
 const controllers = new Map();
 const replacement = new AbortController();
 global.fetch=async (url,init)=>{assert.ok(String(url).startsWith('https://fixture.invalid'));requests.push({url,init});
 if (network) throw Error(PRIVATE);
 if (stopped) {
   controllers.get('qa-text').abort();
   tasks = tasks.map(task => ({ ...task, stoppedByUser:true, status:'failed' }));
   nodes[0].data.loading = false;
 }
 if (switched) {
   projectIdRef.current = 'another-project';
   nodes = [{id:'qa-text',type:'textNode',data:{text:'another project'}}];
 }
 if (late) {
   controllers.set('qa-text', replacement);
   nodes[0].data.taskId = 'newer';
   nodes[0].data.text = 'newer text';
   nodes[0].data.loading = true;
 }
 return fail?Response.json({error:{message:`rate limit ${PRIVATE} https://private.invalid/key`}}, {status:429}):Response.json({choices:[{message:{content:'synthetic result'}}]})};
 try{
  const deps={propTextApiKey:'fixture-key',propTextApiUrl:'https://fixture.invalid',textModel:'fixture-model',apiConfigs:[],textModelApiBindings:{},textModelProtocolBindings:dynamic?{'fixture-model':'fixture-protocol'}:{},modelProtocolRegistry:dynamic?{'fixture-protocol':{requestType:'openai-chat',submitPath:'/v1/chat/completions'}}:{},planLimits:{},getNodes:()=>nodes,getEdges:()=>edges,setNodes:f=>{nodes=f(nodes)},setEdges:f=>{edges=f(edges)},showToast:value=>notices.push(value),addGeneratedAsset:(...a)=>assets.push(a),updateTaskList:f=>{tasks=f(tasks)},projectIdRef,abortControllersRef:{current:controllers},customPublicUploadConfig:{},presetPrompts:[],seedanceUploadMode:'',setDailyGenerationCount(){},tosConfig:{}};
  if(configuration) Object.assign(deps,{propTextApiUrl:'',propTextApiKey:''},configuration);
  await useTextGeneration(deps).generateText('qa-text',`private prompt ${PRIVATE}`);
  assert.equal(controllers.get('qa-text'), late ? replacement : undefined, 'retire only the controller owned by this request');
  return {nodes,tasks,requests,notices,logs,assets};
 }finally{Object.assign(console,oldConsole);global.fetch=oldFetch;global.window=oldWindow;global.localStorage=oldStorage}
}
(async()=>{
 const {autoConnectModels}=require('../src/renderer/lib/auto-model-connection.ts');
 let configuration;
 await autoConnectModels({
   configurationSnapshot:()=>({}),configurationRevision:()=>0,
   commitConfigurationPatch:async(_,patch,current,publish)=>{assert.ok(current());publish(patch)}
 },{address:'https://fixture.invalid/v1',key:'fixture-key',signal:new AbortController().signal,saving(){}},
 ()=>true,patch=>configuration=patch,async()=>({status:200,body:{data:['gpt-4o-mini','deepseek-chat']}}));
 const connected=await run({configuration});
 assert.equal(connected.requests.length,1);
 assert.equal(connected.requests[0].url,'https://fixture.invalid/v1/chat/completions');
 assert.equal(JSON.parse(connected.requests[0].init.body).model,'gpt-4o-mini');
 assert.equal(new Headers(connected.requests[0].init.headers).get('authorization'),'Bearer fixture-key');
 assert.equal(connected.nodes[0].data.text,'synthetic result');
 for(const dynamic of [false,true])for(const fail of [false,true]){
  const r=await run({dynamic,fail,video:!dynamic});assert.equal(r.requests.length,1,`request was not sent: ${JSON.stringify({dynamic,fail,logs:r.logs,notices:r.notices})}`);assert.doesNotMatch(JSON.stringify(r.logs),/SYNTHETIC_PRIVATE|private\.invalid|media\.invalid|fixture-key/,'logs must not include request or media');
  assert.equal(r.tasks[0].status,fail?'failed':'completed');
  if(fail){assert.match(r.tasks[0].errorMsg,/HTTP 429/);assert.doesNotMatch(r.tasks[0].errorMsg,/SYNTHETIC_PRIVATE|private\.invalid/);assert.doesNotMatch(JSON.stringify(r.notices),/SYNTHETIC_PRIVATE|private\.invalid/);assert.doesNotMatch(r.nodes[0].data.errorMessage,/SYNTHETIC_PRIVATE|private\.invalid/);assert.match(buildAssistantSelectedTaskResponse(r.tasks,r.tasks[0].id,'en-US'),/rate limit/i)}
  else{assert.equal(r.nodes[0].data.text,'synthetic result');assert.equal(r.assets.length,1)}
 }
 for (const dynamic of [false, true]) {
   const late = await run({ dynamic, late:true });
   assert.equal(late.nodes[0].data.text,'newer text');
   assert.equal(late.nodes[0].data.loading,true);
   assert.equal(late.assets.length,0);
   assert.equal(late.tasks[0].status,'completed');
   const stopped = await run({dynamic, stopped:true});
   assert.equal(stopped.tasks[0].status,'failed');
   assert.equal(stopped.assets.length,0);
   assert.equal(stopped.nodes[0].data.text,undefined);
   const switched = await run({dynamic, switched:true});
   assert.equal(switched.tasks[0].projectId,'qa-project');
   assert.equal(switched.nodes[0].data.text,'another project');
   assert.equal(switched.assets.length,0);
   const offline = await run({ dynamic, network:true });
   assert.equal(offline.tasks[0].status,'failed');
 }
 const conversion=await run({dynamic:true,video:true});assert.equal(conversion.requests.length,0,'unreadable video is not sent to the model');assert.equal(conversion.tasks[0].status,'failed');assert.doesNotMatch(JSON.stringify([conversion.logs,conversion.notices,conversion.tasks[0].errorMsg,conversion.nodes[0].data.errorMessage]),/SYNTHETIC_PRIVATE|private\.invalid|media\.invalid|fixture-key/);
 const oldFetch=global.fetch,oldWarn=console.warn,log=[];global.fetch=async()=>{throw Error(`network ${PRIVATE}`)};console.warn=(...args)=>log.push(args);
 try{assert.equal(await mediaUrlToDataUrl(`https://private.invalid/${PRIVATE}`),`https://private.invalid/${PRIVATE}`);assert.doesNotMatch(JSON.stringify(log),/SYNTHETIC_PRIVATE|private\.invalid/)}finally{global.fetch=oldFetch;console.warn=oldWarn}
 console.log('PASS_TEXT_GENERATION_LOG_AND_ERROR_PRIVACY');
})().catch(error=>{console.error(error);process.exitCode=1});
