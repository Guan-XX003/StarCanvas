import {useLayoutEffect,useRef,useState} from 'react';
import {inspectNodeFailure,type NodeFailureRef} from '../lib/assistant-node-diagnosis';
import {getAssistantRetry} from '../lib/assistant-node-retry';
import {subscribeAssistantNodeFailure} from '../lib/assistant-task-inspection';

export function useAssistantNodeDiagnosis({client,id,projectId,owner,editable,sessionAvailable,sessionFailed,read,open}:{client:any;id:string;projectId:string;owner:any;editable:boolean;sessionAvailable:boolean;sessionFailed:boolean;read?:(request:NodeFailureRef,projectId:string)=>any;open:()=>void}){
  const [state,setState]=useState<any>(null),card=useRef<any>(null),live=useRef({client,id,projectId,owner,editable,sessionAvailable,sessionFailed,read,open});
  const pending=useRef<{request:NodeFailureRef;projectId:string}|null>(null);
  const publish=(next:any)=>{card.current=next;setState(next);};
  const mark=(item:any,patch:any)=>{if(card.current===item)publish({...item,...patch});};
  function discard(item:any){if(item?.ticket)item.owner?.discard(item.ticket);}
  function scopeMatches(item:any){
    const now=live.current,scope=now.client.operationScope(item.id);
    const sameCanvas=now.id===item.id&&now.projectId===item.projectId&&now.owner===item.owner&&item.request.isCurrent();
    return sameCanvas&&(item.localOnly?!scope:scope?.selected===true&&scope.selectionVersion===item.selection);
  }
  const canEdit=(item:any)=>!!item&&item.request.source!=='task'&&!item.localOnly&&!item.projectMismatch&&live.current.editable;
  function diagnose(request:NodeFailureRef){
    const now=live.current,scope=now.client.operationScope(now.id);
    const localOnly=!scope&&(!now.sessionAvailable||now.sessionFailed);
    const item={request,id:now.id,projectId:now.projectId,owner:now.owner,selection:scope?.selectionVersion,localOnly,projectMismatch:!!scope?.projectId&&scope.projectId!==now.projectId};
    const task=scopeMatches(item)?now.read?.(request,now.projectId):null;
    const inspected=task?(now.owner?.inspectFailure(task)||inspectNodeFailure(task,null)):null;
    publish({...item,presentationId:crypto.randomUUID(),matchTask:(candidate:any)=>candidate===task,meta:inspected?.meta||null,repair:request.source==='task'?null:inspected?.repair||null,phase:'diagnosed',error:''});
  }
  useLayoutEffect(()=>{live.current={client,id,projectId,owner,editable,sessionAvailable,sessionFailed,read,open};});
  useLayoutEffect(()=>{
    const unsubscribe=subscribeAssistantNodeFailure(request=>{
      const now=live.current,scope=now.client.operationScope(now.id);
      if(['saving','undoing','retrying'].includes(card.current?.phase))return false;
      discard(card.current);
      // Opening the drawer initializes the encrypted workspace the first
      // time. Only that initial load may attach to a newly resolved session.
      if(!scope&&now.id==='$local'&&now.sessionAvailable&&!now.sessionFailed){
        pending.current={request,projectId:now.projectId};publish(null);
      }else{pending.current=null;diagnose(request);}
      now.open();
    });
    return()=>{unsubscribe();discard(card.current);card.current=null;};
  },[]);
  useLayoutEffect(()=>{
    if(card.current&&!scopeMatches(card.current)){discard(card.current);publish(null);}
    const queued=pending.current;
    if(!queued)return;
    if(queued.projectId!==projectId||!queued.request.isCurrent()){pending.current=null;return;}
    if(client.operationScope(id)?.selected||sessionFailed||!sessionAvailable){pending.current=null;diagnose(queued.request);}
  },[id,projectId,owner,client.operationScope(id)?.selectionVersion,editable,sessionFailed,sessionAvailable]);
  function assert(item:any){
    if(card.current!==item||!scopeMatches(item))return null;
    const candidate=live.current.read?.(item.request,item.projectId);
    return candidate&&item.matchTask(candidate)?candidate:null;
  }
  function preview(key=''){
    const item=card.current;
    if(!item||item!==state||item.phase!=='diagnosed'||!item.repair||!canEdit(item))return;
    const task=assert(item);if(!task){mark(item,{error:'stale'});return;}
    try{
      const ticket=item.owner.prepareFailureRepair(task,item.repair,key);
      mark(item,{phase:'review',ticket:ticket.id,error:''});
    }catch(error){mark(item,{error:['ASSISTANT_CONFIGURATION_KEY_REQUIRED','ASSISTANT_CONFIGURATION_INVALID'].includes(error?.code)?'keyError':'stale'});}
  }
  function cancel(){
    const item=card.current;
    if(!item||item!==state||['saving','undoing','retrying'].includes(item.phase))return;
    if(item.phase==='review'){discard(item);mark(item,{phase:'diagnosed',ticket:null,error:''});}
    else if(item.phase==='retry')mark(item,{phase:item.returnPhase,retry:null,retryFence:null,error:''});
    else{discard(item);publish(null);}
  }
  async function commit(undo=false){
    const item=card.current;
    if(!item||item!==state||item.phase!==(undo?'applied':'review')||!canEdit(item))return;
    if(!assert(item)){discard(item);mark(item,{phase:'stale',ticket:null,error:'stale'});return;}
    const action={...item,phase:undo?'undoing':'saving',error:''};publish(action);
    const valid=()=>!!assert(action)&&canEdit(action);
    try{
      await (undo?item.owner.undo(item.ticket,valid):item.owner.apply(item.ticket,valid));
      if(card.current===action&&scopeMatches(action))mark(action,{phase:undo?'undone':'applied',ticket:undo?null:item.ticket});
      else discard(action);
      if(undo)discard(action);
    }catch(error){
      discard(action);mark(action,{phase:'stale',ticket:null,error:error?.code==='ASSISTANT_CONFIGURATION_STALE'?'stale':'uncertain'});
    }
  }
  function reviewRetry(){
    const item=card.current;
    if(!item||item!==state||!['diagnosed','applied','undone'].includes(item.phase)||!item.meta||!canEdit(item))return;
    const task=assert(item),retry=task&&getAssistantRetry(item.projectId,item.request.nodeId,item.request.taskId);
    if(!retry){mark(item,{error:'retryUnavailable'});return;}
    try{mark(item,{phase:'retry',returnPhase:item.phase,retry,retryFence:item.owner.retryConfigurationFence(),error:''});}
    catch{mark(item,{error:'retryUnavailable'});}
  }
  function confirmRetry(){
    const item=card.current;
    if(!item||item!==state||item.phase!=='retry'||!canEdit(item))return;
    if(!assert(item)||!item.retryFence()||!item.retry.valid()){
      mark(item,{phase:item.returnPhase,retry:null,retryFence:null,error:'retryMismatch'});return;
    }
    const action={...item,phase:'retrying',retry:null,retryFence:null};
    publish(action);
    try{item.retry.send();mark(action,{phase:item.returnPhase,error:'retrySent',retried:true});}
    catch{mark(action,{phase:item.returnPhase,error:'retryMismatch'});}
  }
  return {state:state&&state.id===id&&state.projectId===projectId?state:null,editable:editable&&!!state&&state.request.source!=='task'&&!state.projectMismatch&&!state.localOnly,preview,cancel,commit,reviewRetry,confirmRetry};
}
