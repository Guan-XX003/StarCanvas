const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),ts=require('typescript');
require.extensions['.ts']=(m,file)=>m._compile(ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022},fileName:file}).outputText,file);
const {createCanvasPlanController}=require('../src/renderer/lib/canvas-operation-plan.ts');
const {createApplicationOperationDispatcher}=require('../src/renderer/lib/application-operations.ts');
const {inspectCanvasWorkflow}=require('../src/renderer/lib/canvas-workflow-check.ts');
const {createApplicationOperationService}=require('../electron/main/application-operation-service.cjs');
const {createApplicationOperationWorkflowService}=require('../electron/main/application-operation-workflow.cjs');
const {compileCanvasWorkflow}=require('../electron/main/canvas-workflow.cjs');
const pause=ms=>new Promise(r=>setTimeout(r,ms));
const create=(key,kind,x)=>({op:'create',key,kind,position:{x,y:0},fields:{prompt:'PRIVATE_QA'}});
const connect=(source,target)=>({op:'connect',source,target});
const operations=[create('movie','video',1000),create('still','image',0),connect('still','movie')];
const start={operation:'canvas.workflow.run',projectId:'qa',idempotencyKey:'unique-workflow-request-0001',arguments:{operations,targets:['movie'],exports:['movie']}};
test('stable dependency order, shared ancestors once, reject cycles and undeclared operations',()=>{
 const a={operations:[...operations,create('other','video',2000),connect('still','other')],targets:['other','movie']};
 assert.deepEqual(compileCanvasWorkflow(a).order,['still','other','movie']);
 for(const patch of [{operations:[...operations,connect('movie','still')]},{operations:[...operations,{op:'update',node:'still'}]},{targets:['still']},{targets:['missing']},{exports:['stranger']},{confirmed:true},{targets:['movie','movie']},{operations:[...operations,operations[1]]}]){
  assert.throws(()=>compileCanvasWorkflow({...start.arguments,...patch}));
 }
});
async function fixture(t,params=start,options={}){
 let state={ready:true,instanceId:'mount',projectId:'qa',nodes:[],edges:[]},service;
 const records=[],sent=[],writes=[];
 const canvas=createCanvasPlanController({read:()=>state,capabilities:()=>({promptNode:{models:[],parameters:{}},videoNode:{models:[],parameters:{}}}),
  prepareNode:(type,position,data)=>({type,id:data.__nodeId,position,data}),commit:(_,after)=>{state=after;}});
 const dispatcher=createApplicationOperationDispatcher({getProjectId:()=>state.projectId,getProjects:()=>[],getCanvas:()=>canvas,
  consume:(id,nonce)=>service.consume(id,nonce),getWorkflowRecords:()=>records,
  getAutomation:()=>({prepareCanvasGeneration:async nodeId=>({review:{kind:'generation'},async commit(guard){
   await guard('create');const submissionId=crypto.randomUUID(),id='task-'+sent.length;
   sent.push(nodeId);records.push({id,nodeId,projectId:state.projectId,clientSubmissionId:submissionId,status:'running'});
   return {ok:true,accepted:true,nodeId,submissionId};
  }})})});
 const base=createApplicationOperationService({
  prepare:v=>['media.export','projects.create'].includes(v.request.operation)?{kind:v.request.operation}:dispatcher.prepare(v),
  commit:async v=>{
   const r=service.list().find(x=>x.id===v.requestId);
   if(r?.operation==='projects.create'){service.consume(v.requestId,v.nonce);state.projectId='new-project';return {created:true,active:true,projectId:state.projectId};}
   if(r?.operation==='media.export'){
    const grant=service.consume(v.requestId,v.nonce);writes.push(grant.operation);
    return {exported:true,projectId:state.projectId,taskId:records.at(-1).id};
   }
   return dispatcher.commit(v);
  },release:dispatcher.release});
 service=createApplicationOperationWorkflowService(base,{interval:3,...options,inspect:async a=>{
  const r=await dispatcher.bridge.workflowCheck(a);if(!r.ok)throw Object.assign(Error(r.code),{code:r.code});return r.value;
 }});
 t.after(()=>{service.close();dispatcher.close();});
 const submit=r=>service.submit('external',r);
 const handle=await submit(params),read=()=>service.read('external',handle.request.id,handle.receipt);
 const cancel=()=>service.cancel('external',handle.request.id,handle.receipt);
 async function wait(fn){
  for(let i=0;i<500;i++){const r=read();if(fn(r))return r;await pause(5);}
  assert.fail(JSON.stringify(read()));
 }
 async function approve(op){
  const r=await wait(v=>v.status==='awaiting_confirmation'||['failed','outcome_unknown'].includes(v.status));
  const child=service.list().find(c=>c.status==='awaiting_confirmation');
  assert.equal(child?.operation,op,JSON.stringify(r));assert.equal(child.workflow.id,r.id);
  service.approve(child.id,child.revision);
  await wait(v=>v.status!=='awaiting_confirmation'||v.workflow.stage!==r.workflow.stage);
 }
 function complete(){
  const record=records.at(-1);record.status='completed';
  const n=state.nodes.find(x=>x.id===record.nodeId);
  n.data={...n.data,taskId:record.id,[n.type==='promptNode'?'imageUrl':'videoUrl']:'file:///PRIVATE_QA'};
 }
 return {handle,read,submit,wait,approve,complete,records,sent,writes,cancel,service,get state(){return state;}};
}
async function first(f){
 await f.approve('canvas.plan.apply');
 await f.approve('canvas.plan.generate');
 await f.wait(v=>v.workflow.stage==='wait');
}
test('project -> reviewed graph -> exact task AND node output -> dependent -> approved export',async t=>{
 const params={...start,arguments:{...start.arguments,projectName:'QA'}};
 const f=await fixture(t,params);
 await f.approve('projects.create');await first(f);
 assert.equal(f.sent.length,1);
 f.records[0].status='completed';await pause(24);
 assert.equal(f.read().workflow.stage,'wait');
 assert.equal((await f.submit(params)).request.id,f.handle.request.id);
 assert.throws(()=>f.service.read('external',f.handle.request.id,'wrong'));
 await assert.rejects(f.submit({...params,arguments:start.arguments}),{code:'OPERATION_IDEMPOTENCY_CONFLICT'});
 f.complete();await f.approve('canvas.plan.generate');assert.equal(f.sent.length,2);
 f.complete();await f.wait(r=>r.workflow.stage==='export');assert.equal(f.writes.length,0);
 await f.approve('media.export');const r=await f.wait(v=>v.status==='completed');
 assert.deepEqual(r.workflow.completed,['still','movie']);assert.equal(r.result.exports[0].taskId,'task-1');
 assert.equal(r.projectId,'new-project');assert.doesNotMatch(JSON.stringify(r),/PRIVATE|file:/);
});
test('known failure pauses and only explicit revision-bound resume can request a fresh approval',async t=>{
 const f=await fixture(t);await first(f);f.complete();await f.approve('canvas.plan.generate');
 f.records.at(-1).status='failed';
 const paused=await f.wait(v=>v.workflow.canResume);assert.equal(f.sent.length,2);
 const args={id:paused.id,receipt:f.handle.receipt,revision:paused.revision};
 const resume={operation:'canvas.workflow.resume',projectId:'qa',idempotencyKey:'qa-resume-request-0001',arguments:args};
 await assert.rejects(f.submit({...resume,arguments:{...args,revision:1}}),{code:'OPERATION_TOO_LATE'});
 await f.submit(resume);assert.equal((await f.submit(resume)).replayed,true);
 await f.wait(v=>v.status==='awaiting_confirmation');assert.equal(f.sent.length,2);
 await f.approve('canvas.plan.generate');assert.equal(f.sent.length,3);assert.equal(f.sent[1],f.sent[2]);
 f.complete();await f.approve('media.export');await f.wait(r=>r.status==='completed');
});
for(const mode of ['cancel','unknown','rewire','switch','stale-output','invalidate']){
 test(mode+' halts without reissuing generation',async t=>{
  const f=await fixture(t);await first(f);
  if(mode==='cancel')f.cancel();
  if(mode==='invalidate')f.service.invalidate();
  if(mode==='unknown')f.records[0].status='unknown';
  if(mode==='switch')f.state.projectId='another';
  if(mode==='rewire')f.state.edges=[];
  if(mode==='stale-output'){f.complete();f.state.nodes[1].data.taskId='foreign';}
  const r=await f.wait(v=>v.status==='outcome_unknown');assert.equal(r.workflow.canResume,false);
  await pause(15);assert.equal(f.sent.length,1);assert.equal(f.writes.length,0);
 });
}
test('different submission on identical project and node cannot advance a workflow',()=>{
 const ref={version:1,projectId:'qa',nodeId:'n',submissionId:crypto.randomUUID()};
 const task={id:'old',projectId:'qa',nodeId:'n',clientSubmissionId:crypto.randomUUID(),status:'completed'};
 assert.equal(inspectCanvasWorkflow({stage:'wait',previous:[],pending:ref,...ref},[{id:'n',data:{imageUrl:'x'}}],[task]).status,'pending');
});
test('expiry retires the queued approval and leaves a non-replaying idempotency tombstone',async t=>{
 let now=Date.now();
 const f=await fixture(t,start,{now:()=>now});
 await f.wait(r=>r.status==='awaiting_confirmation');
 now+=660000;
 await assert.rejects(f.submit(start),{code:'OPERATION_EXPIRED'});
 assert.equal(f.sent.length,0);
 assert.equal(f.service.list().some(x=>x.status==='awaiting_confirmation'),false);
});
test('rejecting the first paid step ends the whole run and never sends a model request',async t=>{
 const f=await fixture(t);
 await f.approve('canvas.plan.apply');
 await f.wait(v=>v.status==='awaiting_confirmation');
 const child=f.service.list().find(v=>v.status==='awaiting_confirmation');
 f.service.reject(child.id,child.revision);
 await f.wait(v=>v.status==='rejected');
 assert.equal(f.sent.length,0);assert.equal(f.read().workflow.canResume,false);
});
test('each retry warns about a new charge in all desktop languages',()=>{
 const {applicationWorkflowStepCopy}=require('../src/renderer/lib/application-operation-copy.ts');
 for(const [lang,pattern] of [['zh-CN',/再次扣费/],['zh-TW',/再次扣費/],['en-US',/charge/]]){
  const step={canvas:true,stepIndex:2,totalSteps:3,stage:'generate',attempt:2};
  assert.match(applicationWorkflowStepCopy(lang,step),pattern);
  assert.doesNotMatch(applicationWorkflowStepCopy(lang,{...step,attempt:1}),pattern);
 }
});
