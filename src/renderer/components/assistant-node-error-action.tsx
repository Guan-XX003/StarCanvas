import {useLayoutEffect,useRef,useSyncExternalStore,type ComponentType} from 'react';
import {Wrench} from 'lucide-react';
import {requestAssistantNodeFailure} from '../lib/assistant-task-inspection';
import {nodeDiagnosisCopy} from '../lib/assistant-node-diagnosis-copy';

const subscribe=(listener:()=>void)=>(globalThis as any).wanjuanI18nRuntime?.subscribe(listener)||(()=>{});
const getLanguage=()=>(globalThis as any).wanjuanI18nRuntime?.getLanguage()||'zh-CN';
function ErrorAction({nodeId,taskId,captureInstance}:{nodeId:string;taskId:string;captureInstance:()=>()=>boolean}){
  const copy=nodeDiagnosisCopy(useSyncExternalStore(subscribe,getLanguage));
  return <button type="button" className="wj-node-ask-assistant nodrag nopan" aria-label={copy.ask}
    onPointerDown={event=>event.stopPropagation()} onClick={event=>{event.stopPropagation();requestAssistantNodeFailure({nodeId,taskId,isCurrent:captureInstance()});}}>
    <Wrench size={13} aria-hidden="true"/>{copy.ask}
  </button>;
}

// Mounted for the node instance, not for the error label. A subsequent run
// can hide the label without changing the identity of the first failure.
export function withAssistantNodeErrorAction(Node:ComponentType<any>){
  return function AssistantDiagnosableNode(props:any){
    const incarnation=useRef<symbol|null>(null);
    useLayoutEffect(()=>{incarnation.current=Symbol();return()=>{incarnation.current=null;};},[props.id,props.data?.projectId]);
    const {data,id}=props;
    const taskId=data?.assistantFailedTaskId||data?.taskId||data?.seedanceTaskId||data?.tianjiExecuteId||'';
    const failed=!!data?.errorMessage&&!data.loading&&!data.manuallyStopped&&!['已取消','服务商报告视频任务已取消'].includes(data.errorMessage);
    return <><Node {...props}/>{failed&&<ErrorAction nodeId={id} taskId={typeof taskId==='string'?taskId:''} captureInstance={()=>{const token=incarnation.current;return ()=>token!==null&&incarnation.current===token;}}/>}</>;
  };
}
