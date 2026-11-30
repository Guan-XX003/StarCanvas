import {applicationTaskDiagnostic,applicationTaskStatus,applicationTaskType} from '../../../electron/shared/application-task-data.mjs';
import {containsLikelyAssistantSecret} from './assistant-onboarding';
import {resolveModelApiBindingIdHelper} from './model-binding';
import {WANJUAN_MANAGED_RELAY_CONFIG_ID,wanjuanBoundConnectionKey} from './managed-relay';
import {findApplicationTask} from './application-task-records';
import type {RelaySelection} from './relay-catalog';

type Category='text'|'image'|'video'|'audio'|'music';
export type NodeFailureRef={nodeId:string;taskId:string;isCurrent:()=>boolean;source?:'task'};
type RouteScope='model'|'node'|'default'|'special';
type LocalProblem='missing_key'|'missing_channel'|'missing_protocol'|'missing_model';
export type FailureRoute={category:Category;modelName:string;apiConfigId?:string;apiBaseUrl?:string;bindingId?:string;scope:RouteScope;localProblem?:LocalProblem;publicAttemptId?:string;assistantRelaySelection?:RelaySelection;assistantRelayProtocolId?:string};
export type FailurePatch={kind:'key'|'binding';channel:string;previousChannel?:string;model:string;category:Category};
const fields={text:['textModelApiBindings','textApiKey','textApiUrl'],image:['imageModelApiBindings','imageApiKey','imageApiUrl'],video:['videoModelApiBindings','videoApiKey','videoApiUrl'],audio:['audioModelApiBindings','audioApiKey','audioApiUrl'],music:['audioModelApiBindings','audioApiKey','audioApiUrl']} as const;
const localProblems=new Set(['missing_key','missing_channel','missing_protocol','missing_model']);

// Never display URLs, user-entered channel labels, provider bodies, or raw request data.
// IDs are local metadata, not arbitrary error strings.
export function safeFailureIdentifier(value:unknown,credentials:string[]=[]){
  return typeof value==='string'&&value.length<=256&&/^[\p{L}\p{N}_.: /()@\[\]-]+$/u.test(value)&&!value.includes('://')&&!containsLikelyAssistantSecret(value)&&!credentials.some(key=>key&&value.includes(key))?value:'';
}
export function exactFailedNodeTask(records:any[],request:NodeFailureRef,projectId:string){
  if(!request.taskId||!projectId||!request.isCurrent())return null;
  let task:any;try{task=findApplicationTask(records,request.taskId,{exactOnly:true});}catch{return null;}
  return task?.nodeId===request.nodeId&&task.projectId===projectId&&applicationTaskStatus(task)==='failed'?task:null;
}
export function exactFailedTaskRecord(records:any[],request:NodeFailureRef){
  if(!request.isCurrent())return null;
  let task:any;try{task=findApplicationTask(records,request.taskId,{exactOnly:true});}catch{return null;}
  return (typeof task?.nodeId==='string'?task.nodeId:'')===request.nodeId&&applicationTaskStatus(task)==='failed'?task:null;
}
const base=(v:unknown)=>typeof v==='string'?v.trim().replace(/\/+$/,''):'';
const usable=(channel:any)=>channel&&typeof channel.url==='string'&&!!channel.url.trim();

/** Only exact, locally owned task provenance participates. The result is
 * safe UI metadata; the mutation details are reconstructed on review. */
export function inspectNodeFailure(task:any,settings:any){
  const category=(task.assistantAttempt===true&&Object.hasOwn(fields,task.assistantRouteCategory)?task.assistantRouteCategory:applicationTaskType(task)) as Category;
  const slot=Object.hasOwn(fields,category)?fields[category]:null;
  const channels:any[]=Array.isArray(settings?.apiConfigs)?settings.apiConfigs:[];
  const credentials=channels.map(c=>typeof c?.key==='string'?c.key:'');
  for(const keyName of ['textApiKey','imageApiKey','videoApiKey','audioApiKey'])if(typeof settings?.[keyName]==='string')credentials.push(settings[keyName]);
  const safe=(value:unknown)=>safeFailureIdentifier(value,credentials);
  const model=safe(task.modelName),diagnostic=applicationTaskDiagnostic(task);
  const localProblem:LocalProblem|null=localProblems.has(task.assistantLocalProblem)?task.assistantLocalProblem:null;
  const scope:RouteScope|undefined=['model','node','default','special'].includes(task.assistantRouteScope)?task.assistantRouteScope:undefined;
  const channelId=scope?task.assistantRouteChannelId:task.apiConfigId,routeBase=scope?task.assistantRouteBase:task.apiBaseUrl;
  const explicit=typeof channelId==='string'&&!!channelId;
  const matchedChannels=explicit?channels.filter(c=>c?.id===channelId):[];
  const failedChannel=matchedChannels.length===1?matchedChannels[0]:null;
  const route=matchedChannels.length>1?'unknown':failedChannel&&usable(failedChannel)&&base(failedChannel.url)===base(routeBase)?'same':explicit?(failedChannel?'changed':'missing'):scope==='default'&&slot&&base(routeBase)&&base(settings?.[slot[2]])===base(routeBase)?'default':'unknown';
  const currentBinding=slot&&model?resolveModelApiBindingIdHelper(settings?.[slot[0]],task.modelName,''):'';
  const currentChannel=channels.find(c=>c?.id===currentBinding);
  let repair:FailurePatch|null=null,patchKey:string|undefined;
  // Managed/session credentials must never be replaced by a manual key.
  if(settings&&route==='same'&&failedChannel&&safe(failedChannel.id)&&!failedChannel.managed&&failedChannel.id!==WANJUAN_MANAGED_RELAY_CONFIG_ID&&failedChannel.credentialSource!=='managed-relay'&&wanjuanBoundConnectionKey(failedChannel)!=='__WANJUAN_MANAGED_RELAY__'&&
      (scope==='node'||scope==='model'&&currentBinding===failedChannel.id||scope==='special'||!scope)&&
      (!String(failedChannel.key||'').trim()||diagnostic?.status==='401')){
    repair={kind:'key',channel:safe(failedChannel.id),model,category};
  }
  // One defensible model-binding repair: restore the exact original channel
  // when the global binding alone now dangles, never change a node override.
  if(settings&&slot&&route==='same'&&scope==='model'&&model&&currentBinding&&!currentChannel&&safe(currentBinding)&&safe(failedChannel.id)&&String(failedChannel.key||'').trim()){
    repair={kind:'binding',channel:safe(failedChannel.id),previousChannel:safe(currentBinding),model,category};
    patchKey=slot[0];
  }
  // Some legacy video IDs came directly from upstream. Only show local IDs
  // or the opaque local label stored by the actual submission owner.
  const taskLabel=category!=='video'||/^(?:video-local-|local-video-|custom-local-)[a-f0-9-]{36}$/.test(task.id)?safe(task.id):
    /^video-run-[a-f0-9-]{36}$/.test(task.assistantPublicAttemptId)?safe(task.assistantPublicAttemptId):'';
  return {meta:{project:safe(task.projectId),node:safe(task.nodeId),task:taskLabel,model,category,channel:safe(channelId)||safe(task.assistantBindingId),channelName:safe(failedChannel?.name),
    status:diagnostic?.status||'unknown',kind:diagnostic?.kind||'unknown',route,localProblem,
    currentMissingKey:!!(route==='same'&&!wanjuanBoundConnectionKey(failedChannel)),currentBindingMissing:!!(scope==='model'&&currentBinding&&!currentChannel)},repair,patchKey};
}

export function recordedFailureRoute({category,scope,apiConfigId,apiBaseUrl,bindingId,localProblem,publicAttemptId,assistantRelaySelection,assistantRelayProtocolId}:FailureRoute){
  let routeBase:string|undefined;
  try{const url=new URL(apiBaseUrl||'');if(['https:','http:'].includes(url.protocol)&&!url.username&&!url.password&&!url.search&&!url.hash&&!containsLikelyAssistantSecret(url.pathname))routeBase=apiBaseUrl;}catch{/* Unknown route; do not offer a repair. */}
  return {assistantAttempt:true,assistantRouteCategory:category,assistantPublicAttemptId:publicAttemptId,assistantRouteChannelId:apiConfigId,assistantRouteBase:routeBase,assistantBindingId:bindingId,assistantRouteScope:scope,assistantLocalProblem:localProblem,...(assistantRelaySelection&&assistantRelayProtocolId?{assistantRelaySelection,assistantRelayProtocolId}:{})};
}

/** Record a real local attempt rejected before a provider request. No remote
 * error, prompt or credential is required to diagnose this class of failure. */
export function recordLocalGenerationFailure({nodeId,projectId,route,reason,setNodes,updateTasks}:{nodeId:string;projectId:string;route:FailureRoute;reason:string;setNodes:any;updateTasks:any}){
  return recordNodeLocalFailure({nodeId,projectId,route,reason,updateTasks,updateNode:patch=>setNodes((nodes:any[])=>nodes.map(node=>node.id===nodeId?{...node,data:{...node.data,...patch}}:node))});
}
export function recordNodeLocalFailure({nodeId,projectId,route,reason,updateNode,updateTasks}:{nodeId:string;projectId:string;route:FailureRoute;reason:string;updateNode:(patch:any)=>void;updateTasks:any}){
  const id=`local-${route.category}-${crypto.randomUUID()}`;
  updateTasks?.((list:any[])=>[...list,{id,nodeId,projectId,type:route.category,status:'failed',progress:0,createdAt:Date.now(),modelName:route.modelName,errorMsg:reason,...recordedFailureRoute(route)}]);
  updateNode({loading:false,taskId:id,assistantFailedTaskId:id,errorMessage:reason});
  return id;
}
