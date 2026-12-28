const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),ts=require('typescript');
require.extensions['.ts']=(m,file)=>m._compile(ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022},fileName:file}).outputText,file);
const {createLibraryActions}=require('../src/renderer/lib/application-library-actions.ts');
const {createApplicationOperationDispatcher}=require('../src/renderer/lib/application-operations.ts');
const {createApplicationOperationService}=require('../electron/main/application-operation-service.cjs');
const {installStorageWriteBarrier}=require('../src/renderer/lib/storage-write-barrier.ts');
const {libraryReviewText}=require('../src/renderer/lib/application-operation-copy.ts');
const asset='project-asset-v2-qa-photo',original='canvas-state-v1-qa';
function fixture(){
 const resources=[{id:'private',pageUrl:'canvas:qa',pageTitle:'PRIVATE',type:'image/png',url:'file:///PRIVATE'},
  {id:'private2',projectId:'qa',type:'audio/mpeg',pageTitle:'file:///PRIVATE',isFavorite:true},
  {id:'b',projectId:'other',type:'video/mp4'},{id:'no-scope',type:'image/png'},
  {id:'conflict',projectId:'qa',pageUrl:'canvas:other'}];
 const projects=[{id:'qa',name:'PRIVATE_PROJECT'}];
 const values=new Map([[asset,'data:image/png;base64,QUJD'],['transitResources',structuredClone(resources)]]);
 const disk=structuredClone({projects,transitResources:resources,lastOpenedProjectId:'qa'});
 let interrupt=false;
 const db={keys:async()=>[...values.keys()],getItem:async k=>structuredClone(values.get(k)),
  async setItem(k,v){values.set(k,structuredClone(v));},async removeItem(k){values.delete(k);}};
 const storage={
  get(keys,cb){cb(structuredClone(Object.fromEntries(keys.filter(k=>k in disk).map(k=>[k,disk[k]]))));},
  set(data,cb){if(interrupt){interrupt=false;throw Error('offline');}Object.assign(disk,structuredClone(data));cb?.();},
  remove(keys,cb){for(const k of keys)delete disk[k];cb?.();}};
 const chromeObject={storage:{local:storage}};
 const barrier=installStorageWriteBarrier({localforage:db,chromeStorage:storage,installChromeFacade:true,chromeObject});
 const live={nodes:[{id:'a',type:'promptNode',data:{prompt:'PRIVATE',imageUrlRef:asset,taskId:'prior'}},
   {id:'b',type:'videoNode',data:{sourceNodeId:'a'}}],edges:[{id:'line',source:'a',target:'b'}],
  async save(){await db.setItem(original,{nodes:live.nodes,edges:live.edges});return {status:'committed'};}};
 const state={db,storage:chromeObject.storage.local,ready:true,resources,projects,projectId:'qa',canvas:{projectId:'qa',checkpoint:()=>live},
  publishCopy:p=>{state.projects=[...state.projects,p];},publishResources:r=>{state.resources=r;}};
 const prepare=createLibraryActions(()=>state);
 const run=async(op,a={})=>(await prepare(op,a)).commit(()=>{});
 return {run,prepare,db,state,disk,values,live,barrier,interrupt:()=>{interrupt=true;}};
}
test('all six operations require selected scope, reject hidden fields, provide review in three languages',async()=>{
 const {parseApplicationOperationRequest:parse,applicationOperationNeedsApproval:need,applicationOperationRequiresSelection:selected}=await import('../electron/shared/application-operation-contract.mjs');
 for(const [operation,args] of Object.entries({'library.list':{},'library.favorite':{resourceId:'x',favorite:false},'library.rename':{resourceId:'x',name:'short'},'projects.backup':{},'projects.backups':{},'projects.restore':{name:'QA',backupId:'id'}})){
  const input={operation,arguments:args,projectId:'qa',idempotencyKey:crypto.randomUUID()};
  assert.ok(need(parse(input))&&selected(operation));
  for(const lang of ['zh-CN','zh-TW','en'])assert.ok(libraryReviewText(lang,{kind:operation,createdAt:Date.now()}));
  assert.throws(()=>parse({...input,projectId:''}));assert.throws(()=>parse({...input,arguments:{...args,overwrite:true}}));
 }
});
test('list filters foreign, ambiguous and unowned media, strips raw IDs and URLs, names opt in',async()=>{
 const {run}=fixture(),a=await run('library.list');
 assert.equal(a.total,2);assert.doesNotMatch(JSON.stringify(a),/private|file:/i);
 assert.equal((await run('library.list',{kind:'image',includeNames:true})).resources[0].name,'PRIVATE');
 const fav=await run('library.list',{includeNames:true,favoritesOnly:true});
 assert.equal(fav.total,1);assert.equal(fav.resources[0].name,undefined);
 await assert.rejects(run('library.rename',{resourceId:'private',name:'bad'}),{code:'OPERATION_NOT_FOUND'});
});
test('favorite sets explicit value, rename keeps files, both mirrors agree',async()=>{
 const {run,state,db,disk}=fixture(),{resourceId}=(await run('library.list')).resources[0];
 assert.equal((await run('library.favorite',{resourceId,favorite:true})).changed,true);
 assert.equal((await run('library.favorite',{resourceId,favorite:true})).changed,false);
 await run('library.rename',{resourceId,name:'花瓶'});
 assert.equal(state.resources[0].pageTitle,'花瓶');assert.equal(state.resources[0].url,'file:///PRIVATE');
 assert.deepEqual(state.resources,await db.getItem('transitResources'));assert.deepEqual(state.resources,disk.transitResources);
});
test('stale resource edit, stale project, failed second mirror leave original intact',async()=>{
 const {prepare,run,state,db,interrupt,disk}=fixture(),{resourceId}=(await run('library.list')).resources[0];
 const op=await prepare('library.favorite',{resourceId,favorite:true});
 state.resources=[...state.resources];await assert.rejects(op.commit(()=>{}),{code:'PLAN_STALE'});
 interrupt();await assert.rejects(run('library.favorite',{resourceId,favorite:true}));
 assert.deepEqual(await db.getItem('transitResources'),state.resources);assert.deepEqual(disk.transitResources,state.resources);
 const p=await prepare('projects.backup',{});state.projectId='other';await assert.rejects(p.commit(()=>{}),{code:'PLAN_STALE'});
});
test('checkpoint survives restart, restores a detached second graph and copies embedded data',async()=>{
 const {run,state,db,disk,barrier}=fixture();
 const result=await run('projects.backup');
 assert.doesNotMatch(JSON.stringify(result),/PRIVATE|data:|prior/);assert.equal(result.assetCount,1);
 const again=createLibraryActions(()=>state);
 assert.equal((await (await again('projects.backups',{})).commit(()=>{})).backups[0].backupId,result.backupId);
 const before=await db.getItem(original);
 await db.setItem(asset,'changed');
 const copy=await (await again('projects.restore',{backupId:result.backupId,name:'copy'})).commit(()=>{});
 const restored=await db.getItem('canvas-state-v1-'+copy.projectId);
 assert.equal(disk.lastOpenedProjectId,'qa');assert.equal(state.projectId,'qa');
 assert.deepEqual(disk.projects,state.projects);assert.equal(state.projects.length,2);
 assert.deepEqual(restored,disk['desktop-canvas-state-v1-'+copy.projectId]);
 assert.equal(restored.nodes[0].data.taskId,undefined);assert.notEqual(restored.nodes[0].id,'a');
 assert.equal(restored.nodes[1].data.sourceNodeId,restored.nodes[0].id);
 assert.equal(restored.edges[0].target,restored.nodes[1].id);
 assert.equal(await db.getItem(restored.nodes[0].data.imageUrlRef),'data:image/png;base64,QUJD');
 assert.equal(await db.getItem(asset),'changed');assert.deepEqual(await db.getItem(original),before);
 assert.equal(barrier.getState().holdUntilReload,false);await db.setItem('later',1);
});
test('interrupted restore rolls back staged data and project list together',async()=>{
 const {run,state,values,interrupt,disk}=fixture(),{backupId}=await run('projects.backup');
 const before=structuredClone(values);interrupt();
 await assert.rejects(run('projects.restore',{backupId,name:'QA'}));
 assert.deepEqual(values,before);assert.equal(state.projects.length,1);assert.deepEqual(disk.projects,state.projects);
});
test('corrupt checkpoint and conflicting destination list cannot restore',async()=>{
 const {run,disk,values,state}=fixture(),{backupId}=await run('projects.backup');
 disk.projects.push({id:'elsewhere'});await assert.rejects(run('projects.restore',{backupId,name:'X'}),{code:'OPERATION_STATE_CHANGED'});
 values.get([...values.keys()].find(k=>k.endsWith(backupId))).body.state.nodes[0].data.prompt='tampered';
 await assert.rejects(run('projects.restore',{backupId,name:'X'}),{code:'OPERATION_STATE_CHANGED'});
 assert.equal(state.projects.length,1);
 assert.equal((await run('projects.backups')).unavailable,1);
});
test('reject busy nodes, stale graph, missing embedded asset and local configuration',async()=>{
 const {run,prepare,live,values}=fixture();
 live.nodes[0].data.loading=true;await assert.rejects(run('projects.backup'),{code:'PLAN_NODE_BUSY'});
 live.nodes[0].data.loading=false;const p=await prepare('projects.backup',{});live.edges=[...live.edges];
 await assert.rejects(p.commit(()=>{}),{code:'PLAN_STALE'});
 values.delete(asset);await assert.rejects(run('projects.backup'),{code:'OPERATION_MEDIA_NOT_READY'});
 live.nodes[0].type='customNode';live.nodes[0].data.config={};await assert.rejects(run('projects.backup'),{code:'PLAN_NODE_UNSUPPORTED'});
 assert.equal((await run('projects.backups')).backups.length,0);
});
test('desktop dispatcher approval, cancellation, replay and restore with private receipt',async t=>{
 const f=fixture(),actions={prepare:f.prepare};let service;
 const d=createApplicationOperationDispatcher({getProjectId:()=>f.state.projectId,getProjects:()=>f.state.projects,getCanvas:()=>null,
  getAutomation:()=>null,getLocalActions:()=>actions,consume:(id,n)=>service.consume(id,n)});
 service=createApplicationOperationService({prepare:d.prepare,commit:d.commit,release:d.release});
 t.after(()=>{service.close();d.close();});
 async function send(operation,args={},cancel=false){
  const input={operation,projectId:'qa',arguments:args,idempotencyKey:crypto.randomUUID()};
  const submit=()=>service.submit('external',input),h=await submit(),read=()=>service.read('external',h.request.id,h.receipt);
  const wait=async expected=>{for(let i=0;i<200;i++){let r=read();if(r.status===expected)return r;await new Promise(res=>setTimeout(res,4));}assert.fail(JSON.stringify(read()));};
  const pending=await wait('awaiting_confirmation');assert.ok(!pending.result);
  if(cancel){service.cancel('external',pending.id,h.receipt);return;}
  await service.approve(pending.id,pending.revision);const result=(await wait('completed')).result;
  assert.ok((await submit()).replayed);assert.doesNotMatch(JSON.stringify(result),/PRIVATE|file:|data:/);return result;
 }
 await send('projects.backup',{},true);assert.equal((await send('projects.backups')).backups.length,0);
 const {resourceId}=(await send('library.list')).resources[0];
 await send('library.favorite',{resourceId,favorite:true});await send('library.rename',{resourceId,name:'test'});
 const {backupId}=await send('projects.backup');await send('projects.restore',{backupId,name:'copy'});
 assert.equal(f.state.projects.length,2);
});
test('in-place edits during approval stop snapshot capture',async()=>{
 const {prepare,live,values}=fixture(),p=await prepare('projects.backup',{});
 live.nodes[0].data.prompt='new value';
 await assert.rejects(p.commit(()=>{}),{code:'PLAN_STALE'});assert.ok(!values.has(original));
});
test('paging exposes only the selected 50 resources and an opaque ID does not survive reopening',async()=>{
 const {state,run}=fixture();
 state.resources=Array.from({length:51},(_,i)=>({id:'q'+i,projectId:'qa',pageTitle:'A',type:'video/mp4'}));
 const first=await run('library.list',{kind:'video'});assert.equal(first.nextOffset,50);assert.equal(first.resources.length,50);
 const last=await run('library.list',{kind:'video',offset:first.nextOffset});assert.equal(last.resources.length,1);assert.equal(last.nextOffset,null);
 await assert.rejects(createLibraryActions(()=>state)('library.favorite',{resourceId:last.resources[0].resourceId,favorite:true}),{code:'OPERATION_NOT_FOUND'});
});
