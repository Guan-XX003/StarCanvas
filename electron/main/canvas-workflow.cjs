// A workflow schedules normal operations. It never consumes a grant, invokes
// a provider, or treats a successful submission as a successful generation.
const crypto=require('node:crypto');
const contract=import('../shared/application-operation-contract.mjs');
const fail=code=>{throw Object.assign(Error(code),{code});};
function check(value){if(!value)fail('OPERATION_INVALID_REQUEST');}
const exact=(obj,names)=>check(obj&&typeof obj==='object'&&!Array.isArray(obj)&&Object.keys(obj).every(k=>names.includes(k)));
const alias=s=>typeof s==='string'&&/^[a-zA-Z0-9_-]{1,80}$/.test(s)&&!Object.hasOwn(Object.prototype,s);

// Only newly declared nodes may be generated. The selected output closure
// includes every generated upstream node exactly once, even for fan-out.
function compileCanvasWorkflow(a){
 exact(a,['projectName','operations','targets','exports']);
 const {operations,targets,exports:outputs=[]}=a;
 check(Array.isArray(operations)&&operations.length&&operations.length<=60);
 check(Array.isArray(targets)&&targets.length&&targets.length<=12&&new Set(targets).size===targets.length);
 check(Array.isArray(outputs)&&outputs.length<=12&&new Set(outputs).size===outputs.length);
 const nodes=new Map(),links=[],order=[],done=new Set(),visiting=new Set();
 for(const op of operations){
  if(op?.op==='connect'){exact(op,['op','source','target']);links.push(op);continue;}
  check(alias(op?.key)&&!nodes.has(op.key));
  if(op.op==='create'){
   exact(op,['op','key','kind','position','fields']);
   check(['text','image','video','seedance','audio','music'].includes(op.kind));
   check(op.fields&&typeof op.fields==='object'&&!Array.isArray(op.fields)&&Object.values(op.fields).every(v=>typeof v==='string'));
  }else{
   exact(op,['op','key','source','position']);
   check(op.op==='reference'&&!a.projectName&&typeof op.source==='string'&&op.source.length);
  }
  exact(op.position,['x','y']);
  check([op.position.x,op.position.y].every(v=>Number.isFinite(v)&&Math.abs(v)<=100000));
  nodes.set(op.key,op);
 }
 const generates=k=>nodes.get(k)?.op==='create'&&nodes.get(k).kind!=='text';
 const inputs=new Map([...nodes.keys()].map(k=>[k,[]]));
 for(const {source,target} of links){
  check(nodes.has(source)&&generates(target)&&!inputs.get(target).includes(source));
  inputs.get(target).push(source);
 }
 function visit(k){
  if(done.has(k))return;
  if(visiting.has(k))fail('PLAN_CONNECTION_CYCLE');
  visiting.add(k);
  for(const src of inputs.get(k))visit(src);
  visiting.delete(k);done.add(k);
  if(generates(k))order.push(k);
 }
 for(const k of targets){check(generates(k));visit(k);}
 check(done.size===nodes.size&&order.length<=12&&outputs.every(k=>order.includes(k)));
 return {order,outputs,proposal:{version:1,operations:[...nodes.values(),...links]}};
}

function createCanvasWorkflows(base,{keys,now,id,ttlMs,inspect,notify,interval=500}){
 const runs=new Map(),children=new Map();
 let closed=false;
 function view(p){
  return {id:p.id,operation:'canvas.workflow.run',projectId:p.projectId,status:p.status,revision:p.revision,
   createdAt:p.createdAt,expiresAt:p.expiresAt,...(p.code?{code:p.code}:{}),
   workflow:{stage:p.stage,order:p.order.slice(),current:p.current,completed:p.completed.map(x=>x.key),
    canResume:p.paused,attempt:p.attempt,...(p.planId?{planId:p.planId}:{}),
    ...(p.pending?{activeNodeId:p.pending.nodeId}:{})},
   ...(p.done||p.paused?{result:{steps:structuredClone(p.completed),exports:structuredClone(p.files),
    generationCompleted:p.completed.length===p.order.length}}:{})};
 }
 function update(p,status,code=''){
  if(status===p.status&&p.lastStage===p.stage&&p.code===code&&p.lastCurrent===p.current)return;
  p.status=status;p.code=code;p.lastStage=p.stage;p.lastCurrent=p.current;p.revision++;
  try{notify();}catch{}
 }
 function finish(p,status,code=''){
  p.done=true;p.paused=false;clearTimeout(p.timer);update(p,status,code);
 }
 function stop(p,status){
  if(p.done)return;
  let unknown=!!p.pending;
  if(p.child)try{base.cancel('external',p.child.request.id,p.child.receipt);}catch{unknown=true;}
  finish(p,unknown?'outcome_unknown':status,unknown?'OPERATION_OUTCOME_UNKNOWN':status==='expired'?'OPERATION_EXPIRED':'');
 }
 function prune(){
  for(const [key,p] of runs)if(now()>=p.expiresAt){
   stop(p,'expired');clearTimeout(p.expiry);runs.delete(key);
   for(const [leaf,c]of children)if(c.id===key)children.delete(leaf);
  }
 }
 function owned(actor,runId,receipt){
  prune();const p=runs.get(runId);
  if(actor!=='external'||!p||typeof receipt!=='string'||!/^[a-f0-9]{64}$/.test(receipt)||
    !crypto.timingSafeEqual(Buffer.from(receipt),Buffer.from(p.receipt)))fail('OPERATION_NOT_FOUND');
  return p;
 }
 function active(p){
  if(!p.done&&(closed||now()>=p.expiresAt))stop(p,'expired');
  return !p.done&&!p.paused;
 }
 function later(p,ms=interval){
  if(!active(p))return;
  p.timer=setTimeout(()=>tick(p).catch(async e=>{
   const code=(await contract).applicationOperationErrorCode(e);
   if(active(p))finish(p,p.pending||code==='OPERATION_OUTCOME_UNKNOWN'?'outcome_unknown':'failed',code);
  }),ms);
  p.timer.unref?.();
 }
 async function start(p,operation,args){
  const child=await base.submit('external',{operation,arguments:args,projectId:p.projectId,
   idempotencyKey:'canvas-step-'+p.id+'-'+(++p.serial)},{deadline:p.expiresAt,workflowId:p.id});
  if(!active(p)){try{base.cancel('external',child.request.id,child.receipt);}catch{}return;}
  p.child=child;
  const index=(p.projectName?1:0)+(p.stage==='project'?0:p.stage==='apply'?1:2+p.completed.length+p.files.length);
  children.set(child.request.id,{id:p.id,stage:p.stage,stepIndex:index,totalSteps:(p.projectName?1:0)+1+p.order.length+p.outputs.length,canvas:true,attempt:p.attempt});
  later(p,0);
 }
 async function tick(p){
  if(!active(p))return;
  if(p.child){
   const r=base.read('external',p.child.request.id,p.child.receipt);
   if(['preparing','queued','running','awaiting_confirmation'].includes(r.status)){
    update(p,r.status==='awaiting_confirmation'?r.status:'running');return later(p);
   }
   p.child=null;
   if(r.status!=='completed')return finish(p,r.status,r.code||'');
   const value=r.result;
   switch(p.stage){
    case 'project':
     if(!value?.active||!value.created||!value.projectId)fail('OPERATION_OUTCOME_UNKNOWN');
     p.projectId=value.projectId;p.stage='read';break;
    case 'read':p.ticket=value.ticketId;p.stage='preview';break;
    case 'preview':
     p.planId=value.planId;p.ids=value.nodeIdsByKey;
     if(!p.order.every(k=>typeof p.ids[k]==='string'))fail('PLAN_INVALID');
     p.stage='apply';break;
    case 'apply':
     if(value.status!=='applied'||!p.order.every(k=>value.createdNodeIds.includes(p.ids[k])))fail('PLAN_STALE');
     p.stage='generate';break;
    case 'generate':
     if(!value?.generationStarted||!value.taskReference||value.resultBranch||value.nodeId!==p.ids[p.current]||
      value.taskReference.nodeId!==value.nodeId||value.taskReference.projectId!==p.projectId)fail('OPERATION_OUTCOME_UNKNOWN');
     p.pending=value.taskReference;p.stage='wait';break;
    case 'export':
     if(!value?.exported||value.taskId!==p.exportId||value.projectId!==p.projectId)fail('OPERATION_OUTCOME_UNKNOWN');
     p.files.push({key:p.current,...value});break;
   }
  }
  if(p.stage==='generate'&&p.completed.length===p.order.length)p.stage='export';
  if(p.stage==='export'&&p.files.length===p.outputs.length){p.current='';p.stage='done';return finish(p,'completed');}
  if(p.stage==='generate')p.current=p.order[p.completed.length];
  if(p.stage==='export')p.current=p.outputs[p.files.length];
  update(p,'running');
  if(p.stage==='project')return start(p,'projects.create',{name:p.projectName});
  if(p.stage==='read')return start(p,'canvas.read',{scope:'structure'});
  if(p.stage==='preview')return start(p,'canvas.plan.preview',{ticketId:p.ticket,proposal:p.proposal});
  if(p.stage==='apply')return start(p,'canvas.plan.apply',{planId:p.planId});
  const nodeId=p.ids[p.current];
  const info=await inspect({projectId:p.projectId,planId:p.planId,nodeId,stage:p.stage,
   previous:p.completed.map(x=>x.reference),pending:p.pending,failed:p.failed});
  if(!active(p))return;
  if(p.stage==='wait'){
   if(info.status==='failed'){
    p.failed=p.pending;p.pending=null;p.paused=true;update(p,'failed','OPERATION_FAILED');return;
   }
   if(info.status==='stopped')return finish(p,'cancelled');
   if(info.status==='unknown')return finish(p,'outcome_unknown','OPERATION_OUTCOME_UNKNOWN');
   if(['pending','queued','running'].includes(info.status))return later(p);
   if(info.status!=='completed'||typeof info.taskId!=='string'||!info.taskId)fail('OPERATION_OUTCOME_UNKNOWN');
   p.completed.push({key:p.current,nodeId,taskId:info.taskId,reference:p.pending});
   p.pending=null;p.attempt=1;p.stage='generate';return later(p,0);
  }
  if(info.status!=='ready')fail('PLAN_STALE');
  if(p.stage==='generate'){
   p.failed=null;return start(p,'canvas.plan.generate',{planId:p.planId,nodeId});
  }
  p.exportId=p.completed.find(x=>x.key===p.current).taskId;
  return start(p,'media.export',{id:p.exportId});
 }
 async function submit(actor,input){
  const c=await contract;
  if(closed||actor!=='external'||typeof inspect!=='function')fail('OPERATION_INVALID_AUTHORITY');
  exact(input,['operation','projectId','idempotencyKey','arguments']);
  const {projectId,idempotencyKey,arguments:a}=input,run=input.operation==='canvas.workflow.run';
  const scope={projectId,idempotencyKey};
  c.parseApplicationOperationRequest({...scope,operation:'canvas.read',arguments:{}});
  const key=JSON.stringify([actor,idempotencyKey]),digest=crypto.createHash('sha256').update(JSON.stringify(input)).digest('hex');
  prune();const prior=keys.get(key);
  if(prior){
   if(prior.kind!=='canvas'||prior.digest!==digest)fail('OPERATION_IDEMPOTENCY_CONFLICT');
   const p=runs.get(prior.id);if(!p)fail('OPERATION_EXPIRED');
   return {request:view(p),receipt:p.receipt,replayed:true};
  }
  if(keys.size>=4096)fail('OPERATION_LIMIT');
  let p;
  if(run){
   const plan=compileCanvasWorkflow(a);
   c.parseApplicationOperationRequest({...scope,operation:'canvas.plan.preview',arguments:{ticketId:'validate',proposal:plan.proposal}});
   if(a.projectName!==undefined)c.parseApplicationOperationRequest({...scope,operation:'projects.create',arguments:{name:a.projectName}});
   if(runs.size>=64||[...runs.values()].some(x=>!x.done))fail('OPERATION_LIMIT');
   p={...plan,projectId,projectName:a.projectName,id:id(),createdAt:now(),expiresAt:now()+Math.min(600000,ttlMs),receipt:crypto.randomBytes(32).toString('hex'),
    revision:0,serial:0,current:'',paused:false,stage:a.projectName?'project':'read',completed:[],files:[],attempt:1};
   runs.set(p.id,p);
   // Bound even a paused run or an unresponsive renderer. Keep only the
   // idempotency tombstone after expiry, never prompts or exported paths.
   p.expiry=setTimeout(prune,Math.max(1,p.expiresAt-now()+1));p.expiry.unref?.();
  }else{
   exact(a,['id','receipt','revision']);p=owned(actor,a.id,a.receipt);
   if(!p.paused||p.done||p.projectId!==projectId||a.revision!==p.revision)fail('OPERATION_TOO_LATE');
   p.paused=false;p.stage='generate';p.attempt++;
  }
  keys.set(key,{id:p.id,kind:'canvas',digest});
  update(p,'preparing');later(p,0);
  return {request:view(p),receipt:p.receipt,replayed:false};
 }
 return {submit,has:key=>runs.has(key),read:(...args)=>view(owned(...args)),
  cancel(...args){const p=owned(...args);stop(p,'cancelled');return view(p);},
  decorate(r){const w=children.get(r.id);return w?{...r,workflow:w}:r;},
  invalidate(){for(const p of runs.values())stop(p,'expired');},
  close(){closed=true;this.invalidate();for(const p of runs.values())clearTimeout(p.expiry);runs.clear();children.clear();}};
}
module.exports={compileCanvasWorkflow,createCanvasWorkflows};
