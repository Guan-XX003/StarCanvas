const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),ts=require('typescript');
for(const ext of ['.ts','.tsx'])require.extensions[ext]=(m,f)=>m._compile(ts.transpileModule(fs.readFileSync(f,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX},fileName:f}).outputText,f);
const {exactFailedNodeTask,exactFailedTaskRecord,inspectNodeFailure,recordLocalGenerationFailure,recordedFailureRoute}=require('../src/renderer/lib/assistant-node-diagnosis.ts');
const {guideCopy,guideTopics,matchGuideQuestion}=require('../src/renderer/lib/app-guide.ts');
const {assistantChatIntent}=require('../src/renderer/lib/assistant-chat-actions.ts');
const {createAssistantConfigurationOwner}=require('../src/renderer/lib/assistant-configuration.ts');
const {captureAssistantRetry,getAssistantRetry}=require('../src/renderer/lib/assistant-node-retry.ts');
const {compactGlobalTasks}=require('../src/renderer/lib/global-tasks.ts');
const beforeKey='sk-qa-previous-only-123456789',afterKey='sk-qa-replacement-only-123456789';
const endpoint='https://service.example.com/v1',channel={id:'qa-connection',url:endpoint,key:beforeKey},modelName='qa-model',nodeId='qa-node',projectId='qa-project';
const route=recordedFailureRoute({scope:'model',apiConfigId:channel.id,apiBaseUrl:endpoint,bindingId:channel.id});
const make=(extras={})=>({id:'run-first',nodeId,projectId,modelName,type:'text',status:'failed',errorMsg:'HTTP 401 PRIVATE_BODY https://private.example/file?token=PRIVATE_SIGNED',prompt:'PRIVATE_PROMPT',...route,...extras});
const settings=()=>({apiConfigs:[channel,{id:'qa-unrelated',url:'https://unrelated.example.com',key:'PRIVATE_UNRELATED'}],textModelApiBindings:{[modelName]:channel.id,'another-model':channel.id},activeStoredGlobalConfigId:'qa-preset',storedGlobalConfigs:[{id:'qa-preset',updatedAt:10,config:{apiConfigs:[channel]}}]});

test('current attempt records do not get merged even for the same node, model and prompt',()=>{
  const first=make({createdAt:1}),second=make({id:'run-next',createdAt:2,errorMsg:'HTTP 429'});
  const tasks=compactGlobalTasks([first,second]);
  const request={taskId:first.id,nodeId,isCurrent:()=>true};
  assert.deepEqual(tasks.map(t=>t.id),[second.id,first.id]);
  assert.equal(exactFailedNodeTask(tasks,request,projectId),first);
  assert.equal(exactFailedNodeTask([second],request,projectId),null);
  assert.equal(exactFailedNodeTask([first,{...first}],request,projectId),null);
  assert.equal(exactFailedNodeTask(tasks,request,'other-project'),null);
  assert.equal(exactFailedNodeTask(tasks,{...request,nodeId:'other-node'},projectId),null);
  assert.equal(exactFailedNodeTask(tasks,{...request,taskId:nodeId},projectId),null,'never fall back to latest task of the given node');
  assert.equal(exactFailedNodeTask(tasks,{...request,isCurrent:()=>false},projectId),null);
  assert.equal(exactFailedNodeTask([make({stoppedByUser:true})],request,projectId),null);
});
test('401 is distinct from verified missing key, unknown cause and missing original channel',()=>{
  const auth=inspectNodeFailure(make(),settings());
  assert.equal(auth.meta.status,'401');assert.equal(auth.meta.route,'same');
  assert.equal(auth.meta.localProblem,null);assert.equal(auth.repair.kind,'key');
  const fresh=settings();fresh.apiConfigs=[{...channel,key:''}];
  const absent=inspectNodeFailure(make({errorMsg:'No configured credential',assistantLocalProblem:'missing_key'}),fresh);
  assert.equal(absent.meta.localProblem,'missing_key');assert.equal(absent.repair.kind,'key');
  assert.equal(inspectNodeFailure(make({errorMsg:'PRIVATE_BODY'}),settings()).repair,null);
  const missing=inspectNodeFailure(make({assistantRouteChannelId:'missing'}),settings());
  assert.equal(missing.meta.route,'missing');assert.equal(missing.repair,null);
  const changed=inspectNodeFailure(make({assistantRouteBase:'https://other.example.com'}),settings());
  assert.equal(changed.meta.route,'changed');assert.equal(changed.repair,null);
  assert.equal(inspectNodeFailure(make(),{...settings(),apiConfigs:[{...channel,managed:true}]}).repair,null);
  assert.doesNotMatch(JSON.stringify([auth,absent,missing,changed]),/private_|sk-qa-|https:/i);
  assert.equal(recordedFailureRoute({scope:'model',apiBaseUrl:endpoint+'?token=PRIVATE_SIGNED'}).assistantRouteBase,undefined);
});
test('historic task lookup is exact and read-only, never a node/latest fallback',()=>{
  const older=make(),newer=make({id:'run-new',errorMsg:'HTTP 429'});
  const ref={source:'task',nodeId,taskId:older.id,isCurrent:()=>true};
  assert.equal(exactFailedTaskRecord([newer,older],ref),older);
  assert.equal(exactFailedTaskRecord([newer],ref),null);
  assert.equal(exactFailedTaskRecord([older,{...older}],ref),null);
  assert.equal(exactFailedTaskRecord([older],{...ref,nodeId:'other'}),null);
  assert.equal(exactFailedTaskRecord([older],{...ref,taskId:nodeId}),null);
  assert.equal(exactFailedTaskRecord([{...older,status:'completed'}],ref),null);
});
test('explicit how-to questions pick localized chapters, actual errors and commands keep their own flow',()=>{
  assert.equal(matchGuideQuestion('怎么接入中转站？'),'relay');
  assert.equal(matchGuideQuestion('如何連線畫布節點？'),'canvas');
  assert.equal(matchGuideQuestion('How do I troubleshoot errors?'),'errors');
  assert.equal(matchGuideQuestion('How do I troubleshoot this error?'),null);
  assert.equal(assistantChatIntent('How do I troubleshoot this error?'),'diagnosis');
  assert.equal(matchGuideQuestion('怎么处理刚才的错误？'),null);
  assert.equal(assistantChatIntent('怎么处理刚才的错误？'),'diagnosis');
  assert.equal(matchGuideQuestion('请接入中转站'),null);
  for(const locale of ['zh-CN','zh-TW','en-US'])for(const topic of guideTopics)assert.equal(guideCopy(locale)[topic].length,2);
});
test('secure preview, cancellation, shared key commit/readback and undo reuse one transaction owner',async()=>{
  let value=settings(),count=0;
  const initial=structuredClone(value);
  const owner=createAssistantConfigurationOwner(()=>value,async(expected,patch,current)=>{
    assert(current());assert.deepEqual(expected,value);count++;value={...value,...structuredClone(patch)};
  });
  const task=make(),expected=owner.inspectFailure(task).repair;
  let ticket=owner.prepareFailureRepair(task,expected,afterKey);
  assert.equal(count,0);assert.doesNotMatch(JSON.stringify(ticket),/sk-qa-|https:/);
  owner.discard(ticket.id);await assert.rejects(owner.apply(ticket.id,()=>true),{code:'ASSISTANT_CONFIGURATION_STALE'});
  ticket=owner.prepareFailureRepair(task,expected,afterKey);
  await owner.apply(ticket.id,()=>true);assert.equal(count,1);
  assert.equal(value.apiConfigs[0].key,afterKey);assert.deepEqual(value.apiConfigs.slice(1),initial.apiConfigs.slice(1));
  assert.deepEqual(value.textModelApiBindings,initial.textModelApiBindings);
  assert.equal(value.storedGlobalConfigs[0].config.apiConfigs[0].key,afterKey);
  await owner.undo(ticket.id,()=>true);assert.deepEqual(value,initial);assert.equal(count,2);
  await assert.rejects(owner.apply(ticket.id,()=>true),{code:'ASSISTANT_CONFIGURATION_STALE'});
});
test('restoring a dangling model binding never changes a key or unrelated model; edit fences reject stale confirmation and undo',async()=>{
  let value=settings(),writes=0;value.textModelApiBindings[modelName]='missing-channel';
  const owner=createAssistantConfigurationOwner(()=>value,async(expected,patch,current)=>{assert(current());++writes;value={...value,...patch};});
  const task=make({errorMsg:'Unspecified failure'}),repair=owner.inspectFailure(task).repair;
  assert.deepEqual(repair,{kind:'binding',channel:channel.id,previousChannel:'missing-channel',model:modelName,category:'text'});
  let ticket=owner.prepareFailureRepair(task,repair,'');
  value={...value,unrelated:'after preview'};
  await assert.rejects(owner.apply(ticket.id,()=>true),{code:'ASSISTANT_CONFIGURATION_STALE'});
  ticket=owner.prepareFailureRepair(task,repair,'');
  await assert.rejects(owner.apply(ticket.id,()=>false),{code:'ASSISTANT_CONFIGURATION_STALE'});
  assert.equal(writes,0);await owner.apply(ticket.id,()=>true);
  assert.equal(value.textModelApiBindings[modelName],channel.id);assert.deepEqual(value.apiConfigs,settings().apiConfigs);
  value={...value,unrelated:'after save'};
  await assert.rejects(owner.undo(ticket.id,()=>true),{code:'ASSISTANT_CONFIGURATION_STALE'});assert.equal(writes,1);
});
test('preflight failure has a new local ID paired with the actual node before any provider IO',()=>{
  let nodes=[{id:nodeId,data:{taskId:'previous',loading:true}}],tasks=[];
  const taskId=recordLocalGenerationFailure({nodeId,projectId,route:{category:'text',modelName,scope:'model',bindingId:'missing',localProblem:'missing_channel'},reason:'Missing connection',setNodes:fn=>nodes=fn(nodes),updateTasks:fn=>tasks=fn(tasks)});
  assert.equal(nodes[0].data.taskId,taskId);assert.equal(nodes[0].data.assistantFailedTaskId,taskId);assert.equal(nodes[0].data.loading,false);
  assert.equal(exactFailedNodeTask(tasks,{taskId,nodeId,isCurrent:()=>true},projectId).assistantLocalProblem,'missing_channel');
});
test('retry retains original arguments, guards project, task and live input, and does not send before confirmation',()=>{
  let p=projectId,edges=[],calls=[];
  const data={prompt:'original prompt',selectedModel:modelName,taskId:'retry-run-1',onGenerateText:(...args)=>calls.push(args)},node={id:nodeId,type:'textNode',data};
  const keep=captureAssistantRetry({kind:'text',nodeId,projectId,getProjectId:()=>p,getNodes:()=>[node],getEdges:()=>edges,args:[data.prompt,false,modelName],contract:'contract'});
  keep(data.taskId);
  const run=getAssistantRetry(p,nodeId,data.taskId);assert(run);assert.equal(calls.length,0);
  p='other';assert.equal(run.valid(),false);p=projectId;
  data.prompt='new prompt';assert.equal(run.valid(),false);data.prompt='original prompt';
  edges=[{target:nodeId}];assert.equal(run.valid(),false);edges=[];
  const old=data.taskId;data.taskId='later';assert.equal(run.valid(),false);data.taskId=old;
  run.send();assert.deepEqual(calls,[[nodeId,'original prompt',false,modelName,{assistantRetryContract:'contract'}]]);
  assert.throws(()=>run.send(),{code:'ASSISTANT_CONFIGURATION_STALE'});
  assert.equal(getAssistantRetry(p,nodeId,data.taskId),null);
});
test('settings epoch rejects a repair and retry review even after an intervening edit has been reverted',async()=>{
  let epoch=1,writes=0;
  const owner=createAssistantConfigurationOwner(settings,async()=>{writes++;},()=>epoch);
  const task=make(),ticket=owner.prepareFailureRepair(task,owner.inspectFailure(task).repair,afterKey),fence=owner.retryConfigurationFence();
  assert(fence());epoch+=2;
  assert.equal(fence(),false);
  await assert.rejects(owner.apply(ticket.id,()=>true),{code:'ASSISTANT_CONFIGURATION_STALE'});
  assert.equal(writes,0);owner.discard(ticket.id);
});
test('video preserves raw upstream identity exclusively for local matching',()=>{
  const id='SYNTHETIC_UNRECOGNIZED_REMOTE_SECRET',label='video-run-11111111-2222-4000-8000-aaaaaaaaaaaa';
  const task=make({id,type:'video',assistantRouteCategory:'video',assistantPublicAttemptId:label});
  assert.equal(exactFailedNodeTask([task],{nodeId,taskId:id,isCurrent:()=>true},projectId),task);
  const value=inspectNodeFailure(task,settings()).meta;
  assert.equal(value.task,label);assert.doesNotMatch(JSON.stringify(value),new RegExp(id));
});
test('chat card localizes and distinguishes confirmed facts, possible cause and unverified generation',()=>{
  const {createElement}=require('react'),{renderToStaticMarkup}=require('react-dom/server');
  const {AssistantNodeDiagnosisCard}=require('../src/renderer/components/assistant-node-diagnosis-card.tsx');
  const {repair,meta}=inspectNodeFailure(make(),settings());
  for(const language of ['zh-CN','zh-TW','en-US']){
    const html=renderToStaticMarkup(createElement(AssistantNodeDiagnosisCard,{language,flow:{state:{phase:'diagnosed',repair,meta},editable:true}}));
    assert.match(html,/type="password"/);assert.doesNotMatch(html,/sk-qa-|PRIVATE_|https:/);
    if(language==='en-US'){assert.match(html,/Confirmed/);assert.match(html,/Possible cause/);assert.match(html,/Still to verify/);assert.match(html,/does not establish that the key expired/);}
  }
});

test('a retry left open beyond the retention window cannot submit', t => {
  let now = Date.now(), sent = 0;
  t.mock.method(Date, 'now', () => now);
  const taskId = 'retry-review-expiry';
  const node = {id: nodeId, type: 'textNode', data: {taskId, prompt: 'fixture', onGenerateText: () => sent++}};
  const retain = captureAssistantRetry({kind: 'text', nodeId, projectId, getProjectId: () => projectId,
    getNodes: () => [node], getEdges: () => [], args: ['fixture'], contract: 'fixture'});
  retain(taskId);
  const review = getAssistantRetry(projectId, nodeId, taskId);
  assert.ok(review?.valid());
  now += 31 * 60 * 1000;
  assert.equal(getAssistantRetry(projectId, nodeId, taskId), null);
  assert.equal(review.valid(), false);
  assert.throws(() => review.send(), {code: 'ASSISTANT_CONFIGURATION_STALE'});
  assert.equal(sent, 0);
});

test('replacing a retained attempt invalidates the previous confirmation', () => {
  const taskId = 'retry-review-replaced';
  const node = {id: nodeId, type: 'textNode', data: {taskId, onGenerateText() {}}};
  const retain = captureAssistantRetry({kind: 'text', nodeId, projectId, getProjectId: () => projectId,
    getNodes: () => [node], getEdges: () => [], args: [], contract: 'fixture'});
  retain(taskId);
  const previous = getAssistantRetry(projectId, nodeId, taskId);
  retain(taskId);
  assert.equal(previous.valid(), false);
  assert.throws(() => previous.send(), {code: 'ASSISTANT_CONFIGURATION_STALE'});
  assert.ok(getAssistantRetry(projectId, nodeId, taskId)?.valid());
});
