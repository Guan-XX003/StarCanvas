import {selectAssistantGenerationTask} from '../../../electron/shared/assistant-generation-task.mjs';
import {applicationTaskSummaryStatus,applicationTaskIdentifier} from '../../../electron/shared/application-task-data.mjs';
import {canvasNodeTaskBusy} from './canvas-generation-preflight';
import type {PlanNode} from './canvas-operation-plan';

function stale():never{throw Object.assign(Error('PLAN_STALE'),{code:'PLAN_STALE'});}

// This read stays inside the desktop. Never return task payloads, user inputs
// or media locations. A finished provider job can precede React's node update.
export function inspectCanvasWorkflow(input:any,nodes:PlanNode[],records:any[]){
 const {stage,nodeId,projectId,pending,previous,failed}=input;
 const byId=new Map(nodes.map(n=>[n.id,n]));
 function observe(ref:any){
  const node=byId.get(ref.nodeId);
  if(!node||ref.projectId!==projectId)stale();
  const task=selectAssistantGenerationTask(ref,records);
  if(!task)return {status:'pending'};
  const status=applicationTaskSummaryStatus(task);
  if(status!=='completed')return {status};
  const d=node.data,output=node.type==='promptNode'?d.imageUrl:node.type==='audioNode'||node.type==='musicNode'?d.audioUrl:d.videoUrl;
  if(canvasNodeTaskBusy(node)||!output)return {status:'pending'};
  const binding=d.taskId||d.seedanceTaskId;
  if(binding&&binding!==task.id)stale();
  if(!binding&&![task.resultUrl,task.imageUrl,task.videoUrl,task.audioUrl].includes(output))stale();
  if(records.filter(t=>t.id===task.id).length!==1)stale();
  return {status,taskId:applicationTaskIdentifier(task.id)};
 }
 const target=byId.get(nodeId);
 if(!target)stale();
 for(const ref of previous)if(observe(ref).status!=='completed')stale();
 if(stage==='wait'){
  if(pending?.nodeId!==nodeId)stale();
  return observe(pending);
 }
 if(stage==='export'){
  if(!previous.some(r=>r.nodeId===nodeId))stale();
 }else{
  if(stage!=='generate'||canvasNodeTaskBusy(target))stale();
  if(failed&&(failed.nodeId!==nodeId||observe(failed).status!=='failed'))stale();
  const d=target.data;
  if(d.imageUrl||d.videoUrl||d.audioUrl||d.sunoClips?.length||d.resultData||d.images?.length||d.videoVersions?.length||d.imageVersions?.length)stale();
 }
 return {status:'ready'};
}
