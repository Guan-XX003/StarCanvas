import {wanjuanResourceKind,wanjuanResourceSourceKind} from './resource';
import {canvasNodeTaskBusy} from './canvas-generation-preflight';
import {runBackupRestoreTransaction} from './backup-restore-transaction';
import {assertCanvasHasNoPlainExportCustomConfigs} from './custom-node-config-transform';

type State={
 ready:boolean;projectId:string;projects:any[];resources:any[];db:any;storage:any;canvas:any;
 publishCopy:(p:any)=>void;publishResources:(rows:any[])=>void;
};
function fail(code='PLAN_STALE'):never{throw Object.assign(Error(code),{code});}
const equal=(a:any,b:any)=>JSON.stringify(a)===JSON.stringify(b);
const resourceKey='transitResources';
const canvasKey=(id:string)=>'canvas-state-v1-'+id;
const prefix=(id:string)=>'starcanvas-checkpoint-v1:'+id.length+':'+id+':';
const validId=(s:string)=>/^backup-[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(s);
const MAX_BYTES=64*1024*1024;
const meta=(p:any)=>({backupId:p.backupId,createdAt:p.createdAt,nodeCount:p.state.nodes.length,
 edgeCount:p.state.edges.length,assetCount:p.assets.length});
const title=(r:any)=>String(r.pageTitle||r.title||r.name||'').slice(0,120);
function belongs(r:any,id:string){
 const scopes=[r?.projectId,r?.projectAssetBinding?.projectId,/^canvas:(.+)$/i.exec(r?.pageUrl)?.[1]].filter(Boolean);
 return scopes.length>0&&scopes.every(x=>x===id);
}
function validateCanvas(state:any){
 if(!Array.isArray(state?.nodes)||!Array.isArray(state.edges))fail('PLAN_INVALID');
 const ids=new Set(state.nodes.map((n:any)=>n?.id));
 if(ids.size!==state.nodes.length||state.nodes.some((n:any)=>typeof n?.id!=='string'||!n.id||!n.data)||
    state.edges.some((e:any)=>!ids.has(e?.source)||!ids.has(e?.target)))fail('PLAN_INVALID');
 if(state.nodes.some(canvasNodeTaskBusy))fail('PLAN_NODE_BUSY');
 // Device-bound custom node secrets must never be duplicated into snapshots.
 try{assertCanvasHasNoPlainExportCustomConfigs(state);}catch{fail('PLAN_NODE_UNSUPPORTED');}
}
function walkRefs(value:any,visit:(key:string)=>string){
 if(!value||typeof value!=='object')return;
 for(const [k,v] of Object.entries(value)){
  if(k.endsWith('Ref')&&typeof v==='string'&&v.startsWith('project-asset-v2-'))value[k]=visit(v);
  else if(typeof v==='string'&&v.startsWith('blob:'))fail('OPERATION_MEDIA_NOT_READY');
  else walkRefs(v,visit);
 }
}
async function digest(body:any){
 const bytes=new TextEncoder().encode(JSON.stringify(body));
 if(bytes.length>MAX_BYTES)fail('OPERATION_LIMIT');
 const hash=await crypto.subtle.digest('SHA-256',bytes);
 return Array.from(new Uint8Array(hash),x=>x.toString(16).padStart(2,'0')).join('');
}
async function readPoint(db:any,projectId:string,id:string){
 if(!validId(id))fail('OPERATION_NOT_FOUND');
 const record=await db.getItem(prefix(projectId)+id),p=record?.body;
 if(!p||p.projectId!==projectId||p.backupId!==id)fail('OPERATION_NOT_FOUND');
 if(record.checksum!==await digest(p)||!Array.isArray(p.assets))fail('OPERATION_STATE_CHANGED');
 validateCanvas(p.state);
 return p;
}
async function listIds(db:any,projectId:string){
 const start=prefix(projectId);
 return (await db.keys()).filter((s:string)=>s.startsWith(start)&&validId(s.slice(start.length))).map((s:string)=>s.slice(start.length));
}
function restoreEntries(p:any,id:string){
 const state=structuredClone(p.state),entries=new Map<string,any>(),refs=new Map<string,string>();
 for(const [key,data] of p.assets){
  if(typeof data!=='string'||!data||refs.has(key))fail('OPERATION_MEDIA_INVALID');
  const fresh='project-asset-v2-'+id+'-copy-'+refs.size;
  refs.set(key,fresh);entries.set(fresh,data);
 }
 walkRefs(state,k=>refs.get(k)??fail('OPERATION_MEDIA_NOT_READY'));
 // A copy must never reattach a live job by its old node or task ID.
 const nodes=new Map<string,string>(state.nodes.map((n:any)=>[n.id,'node-'+crypto.randomUUID()]));
 for(const n of state.nodes){
  n.id=nodes.get(n.id);
  for(const key of ['parentNode','parentId'])if(n[key])n[key]=nodes.get(n[key])??fail('PLAN_INVALID');
  for(const key of ['taskId','seedanceTaskId','clientSubmissionId','tianjiExecuteId','taskStatus'])delete n.data[key];
  for(const key of ['sourceNodeId','targetNodeId','parentNodeId'])if(nodes.has(n.data[key]))n.data[key]=nodes.get(n.data[key]);
  if(n.data.projectId===p.projectId)n.data.projectId=id;
  for(const binding of Object.values(n.data.projectAssetBindings||{}) as any[]){
   if(binding?.projectId===p.projectId)binding.projectId=id;
   if(nodes.has(binding?.nodeId))binding.nodeId=nodes.get(binding.nodeId);
  }
 }
 for(const e of state.edges){e.source=nodes.get(e.source);e.target=nodes.get(e.target);}
 entries.set(canvasKey(id),state);
 return entries;
}

export function createLibraryActions(read:()=>State){
 // Temporary handles avoid sharing filenames, raw identifiers and URLs.
 const handles=new WeakMap<object,string>();
 function handle(row:object){
  if(!handles.has(row))handles.set(row,'resource-'+crypto.randomUUID());
  return handles.get(row)!;
 }
 return async function prepare(operation:string,args:any){
  const before=read(),{db,storage,projectId,resources,projects}=before;
  if(!before.ready||!db||!storage||projects.filter(p=>p.id===projectId).length!==1)fail('PLAN_CANVAS_NOT_READY');
  const check=(guard:()=>void)=>{
   guard();const s=read();
   if(!s.ready||s.projectId!==projectId||s.db!==db||s.projects!==projects||
      operation.startsWith('library.')&&s.resources!==resources)fail();
  };
  const tx={localforage:db,chromeStorage:storage};
  if(operation==='library.list'){
   const rows=resources.filter(r=>belongs(r,projectId)&&(!args.kind||wanjuanResourceKind(r)===args.kind)&&
    (!args.favoritesOnly||r.isFavorite===true));
   const offset=args.offset||0,page=rows.slice(offset,offset+50);
   return {review:{kind:operation,count:page.length,includeNames:!!args.includeNames},commit(guard:()=>void){
    check(guard);
    return {projectId,total:rows.length,nextOffset:offset+50<rows.length?offset+50:null,
     resources:page.map(r=>({resourceId:handle(r),kind:wanjuanResourceKind(r),source:wanjuanResourceSourceKind(r),
      favorite:!!r.isFavorite,...(args.includeNames&&!/[\\/\r\n]|data:|blob:|[?&]token=/i.test(title(r))?{name:title(r)}:{})}))};
   }};
  }
  if(operation==='library.rename'||operation==='library.favorite'){
   const row=resources.find(r=>belongs(r,projectId)&&handles.get(r)===args.resourceId);
   if(!row||!row.id||resources.filter(r=>r.id===row.id).length!==1)fail('OPERATION_NOT_FOUND');
   const patch=operation==='library.rename'?{pageTitle:args.name}:{isFavorite:args.favorite};
   return {review:{kind:operation,current:title(row),...args},async commit(guard:()=>void){
    check(guard);
    const next={...row,...patch},rows=resources.map(r=>r===row?next:r);
    if(!equal(next,row)){
     await runBackupRestoreTransaction({...tx,localforageSet:[[resourceKey,rows]],chromeSet:{[resourceKey]:rows},
      async liveEditGuard(locked:any){
       if(locked){
        const local=await locked.localforage.getItem(resourceKey),mirror=locked.existingChrome[resourceKey];
        if(!equal(local??mirror,resources)||mirror!=null&&!equal(mirror,resources))fail('OPERATION_STATE_CHANGED');
       }
       check(guard);
      }});
     if(read().resources!==resources)fail('OPERATION_OUTCOME_UNKNOWN');
     handles.set(next,args.resourceId);before.publishResources(rows);
    }
    return {projectId,resourceId:args.resourceId,changed:!equal(next,row),favorite:!!next.isFavorite};
   }};
  }
  if(operation==='projects.backups'){
   return {review:{kind:operation},async commit(guard:()=>void){
    check(guard);const backups=[];let unavailable=0;
    for(const id of await listIds(db,projectId)){
     try{backups.push(meta(await readPoint(db,projectId,id)));}
     catch(error:any){
      if(!['OPERATION_STATE_CHANGED','PLAN_INVALID','PLAN_NODE_UNSUPPORTED','OPERATION_NOT_FOUND'].includes(error?.code))throw error;
      unavailable++;
     }
     check(guard);
    }
    return {projectId,unavailable,backups:backups.sort((a,b)=>b.createdAt-a.createdAt)};
   }};
  }
  if(operation==='projects.backup'){
   const capture=()=>{const c=read().canvas;return c?.projectId===projectId?c.checkpoint():null;};
   const live=capture();if(!live)fail('PLAN_CANVAS_NOT_READY');
   const {nodes,edges}=live;
   if(nodes.some(canvasNodeTaskBusy))fail('PLAN_NODE_BUSY');
   if(nodes.some((n:any)=>n.type==='customNode'&&n.data?.config!=null))fail('PLAN_NODE_UNSUPPORTED');
   const signature=JSON.stringify([nodes,edges]);
   const verify=(guard:()=>void)=>{
    check(guard);const current=capture();
    if(!current||current.nodes!==nodes||current.edges!==edges||JSON.stringify([current.nodes,current.edges])!==signature)fail();
   };
   return {review:{kind:operation,count:live.nodes.length},async commit(guard:()=>void){
    verify(guard);
    if((await listIds(db,projectId)).length>=20)fail('OPERATION_LIMIT');
    verify(guard);
    if((await live.save())?.status!=='committed')fail('OPERATION_STATE_CHANGED');
    verify(guard);
    const state=await db.getItem(canvasKey(projectId));validateCanvas(state);
    if(!equal(state.nodes.map((n:any)=>n.id),nodes.map((n:any)=>n.id))||
       !equal(state.edges.map((e:any)=>[e.source,e.target]),edges.map((e:any)=>[e.source,e.target])))fail();
    const refs=new Set<string>(),assets=[];
    walkRefs(state,k=>{refs.add(k);return k;});
    let size=0;
    for(const key of refs){
     const value=await db.getItem(key);
     if(typeof value!=='string'||!value)fail('OPERATION_MEDIA_NOT_READY');
     if((size+=value.length)>MAX_BYTES)fail('OPERATION_LIMIT');
     assets.push([key,value]);
    }
    const backupId='backup-'+crypto.randomUUID(),body={projectId,backupId,createdAt:Date.now(),state,assets};
    const key=prefix(projectId)+backupId,checksum=await digest(body);
    verify(guard);
    if(await db.getItem(key)!=null)fail('OPERATION_STATE_CHANGED');
    verify(guard);
    await db.setItem(key,{body,checksum});
    return {projectId,...meta(await readPoint(db,projectId,backupId))};
   }};
  }
  if(operation!=='projects.restore')fail('OPERATION_UNSUPPORTED');
  if(projects.length>=2000)fail('OPERATION_LIMIT');
  const point=await readPoint(db,projectId,args.backupId),checksum=await digest(point);
  return {review:{kind:operation,name:args.name,...meta(point)},async commit(guard:()=>void){
   check(guard);
   const p=await readPoint(db,projectId,args.backupId);
   if(checksum!==await digest(p))fail();
   const copy={id:'proj-'+crypto.randomUUID(),name:args.name,groupId:''};
   const entries=restoreEntries(p,copy.id),mirror='desktop-'+canvasKey(copy.id);
   check(guard);
   await runBackupRestoreTransaction({...tx,appendNewProject:copy,localforageSet:entries,requireAbsentLocalKeys:[...entries.keys()],
    chromeSet:{[mirror]:entries.get(canvasKey(copy.id))},requireAbsentChromeKeys:[mirror],
    liveEditGuard(locked:any){
     check(guard);
     if(locked){
      const list=locked.existingChrome.projects;
      const initial=projects.length===1&&projects[0].id==='default'&&(list==null||Array.isArray(list)&&!list.length);
      if(!initial&&!equal(projects,list))fail('OPERATION_STATE_CHANGED');
     }
    }});
   before.publishCopy(copy);
   return {projectId:copy.id,sourceProjectId:projectId,active:false,created:true,generationStarted:false,...meta(p)};
  }};
 };
}
