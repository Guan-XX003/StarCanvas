import type {ApiConfig,ProtocolConfig} from './app-types';
import {validateButlerProtocolSafety} from './butler-protocol-safety';
import {containsLikelyAssistantSecret} from './assistant-onboarding';

export const relayCapabilities=['text','text-image','image-image','text-video','image-video','speech','transcription','music'] as const;
export type RelayCapability=typeof relayCapabilities[number];
type Category='text'|'image'|'video'|'audio'|'music';
export type RelayRoute={model:string;capability:RelayCapability;protocol:string;available:boolean;verified?:boolean};
export type RelaySelection={channelId:string;model:string;capability:RelayCapability};
export type RelayCatalogEvidence={model:string;capability:RelayCapability;protocol:ProtocolConfig};
export type RelayCandidate={model:string;capability:RelayCapability;protocol:ProtocolConfig};
export const relayCategory:Record<RelayCapability,Category>={text:'text','text-image':'image','image-image':'image','text-video':'video','image-video':'video',speech:'audio',transcription:'audio',music:'music'};
const requestTypes:Record<RelayCapability,string[]>={text:['openai-chat','openai-responses','gemini-generate-content'],'text-image':['openai-images','ark-image-generation','gpt-image-2-async','vectorengine-image-generation','gemini-generate-content'],'image-image':['openai-images','ark-image-generation','vectorengine-image-generation','gemini-generate-content'],'text-video':['openai-video','json-video','multipart-video','seedance-json'],'image-video':['openai-video','json-video','multipart-video','seedance-json'],speech:['openai-audio-speech'],transcription:['openai-audio-transcription'],music:['suno-music']};
const own=(v:any,k:string)=>v&&typeof v==='object'&&Object.hasOwn(v,k)?v[k]:undefined;
const bad=(code:string):never=>{throw Object.assign(new Error(code),{code});};
export const relayRouteKey=(m:string,c:RelayCapability)=>JSON.stringify([m,c]);
export const relaySelectionKey=(selection:RelaySelection)=>JSON.stringify([selection.channelId,selection.model,selection.capability]);
// Document field order is not a protocol change; array order still matters for result fallbacks.
const protocolFingerprint=(protocol:unknown)=>JSON.stringify(protocol,(_key,value)=>
  value&&typeof value==='object'&&!Array.isArray(value)?Object.fromEntries(Object.keys(value).sort().map(key=>[key,value[key]])):value);
export function validRelayModel(value:unknown):value is string{
  return typeof value==='string'&&/^[A-Za-z0-9][A-Za-z0-9_.:/@-]{0,255}$/.test(value)&&!value.includes('://')&&!containsLikelyAssistantSecret(value)&&!['constructor','prototype'].includes(value);
}
export function normalizeRelayBase(value:string){
  try{
    const u=new URL(value.trim());
    if(u.protocol!=='https:'||u.username||u.password||u.search||u.hash||containsLikelyAssistantSecret(u.pathname))return '';
    return u.origin+u.pathname.replace(/\/+$/,'');
  }catch{return '';}
}
function sameEndpoint(value:string,base:string){
  if(!value||value.length>4000||/^\/\//.test(value)||/[\s\\]/.test(value))bad('RELAY_UNSAFE_ENDPOINT');
  const next=new URL(value,base+'/'),origin=new URL(base).origin;
  if(next.origin!==origin||next.username||next.password||next.hash||containsLikelyAssistantSecret(next.pathname+next.search))bad('RELAY_UNSAFE_ENDPOINT');
  for(const name of next.searchParams.keys())if(/token|key|password|secret|authorization|credential|signature/i.test(name))bad('RELAY_UNSAFE_ENDPOINT');
  return next.href;
}
const catalogPath=(base:string)=>base.replace(/\/v1$/,'')+'/v1/models';
type CatalogRead=(url:string,auth:'bearer'|'x-api-key',signal?:AbortSignal)=>Promise<{status:number;body?:unknown}>;
type CatalogObserver = (id:string, item:unknown) => void;
function catalogPage(payload:any, observe?:CatalogObserver, onUnsupportedId?:()=>void){
  const data=Array.isArray(payload)?payload:[payload?.data,payload?.models,payload?.items,payload?.list,payload?.data?.models].find(Array.isArray);
  if(!data)bad('RELAY_CATALOG_INVALID');
  const models:string[]=[];
  for(const item of data){
    const id=typeof item==='string'?item:item?.id ?? item?.model ?? item?.modelName;
    // Some advertised literal IDs contain spaces or brackets. Keep arbitrary display
    // names and the separate executable relay import validator strict.
    const knownName = !!onUnsupportedId && typeof id === "string" &&
      (/^minimax H3(?: 768 Spica|-self)?$/i.test(id) || /^claude-haiku-5[.-]5(?:-thinking)?\[1m\]$/i.test(id));
    if(!knownName && !validRelayModel(id)){
      // Automatic setup may count unsupported display names without exposing
      // them to the UI or bindings. Other catalog consumers stay strict.
      if(!onUnsupportedId || typeof id!=='string')bad('RELAY_CATALOG_INVALID');
      onUnsupportedId!();
      continue;
    }
    models.push(id);
    observe?.(id,item);
  }
  const next=payload?.next??payload?.links?.next??payload?.pagination?.next;
  const cursor=payload?.next_cursor??payload?.pagination?.next_cursor??(payload?.has_more===true?payload.last_id:undefined);
  if(next!=null&&next!==''&&typeof next!=='string'||cursor!=null&&typeof cursor!=='string')bad('RELAY_CATALOG_INVALID');
  if(payload?.has_more===true&&!next&&!cursor)bad('RELAY_CATALOG_INCOMPLETE');
  return {models:models as string[],next,cursor};
}
export async function scanRelayCatalog({base,read,endpoint,auth='bearer',signal,observe,onUnsupportedId}:{base:string;read:CatalogRead;observe?:CatalogObserver;onUnsupportedId?:()=>void;endpoint?:string;auth?:'bearer'|'x-api-key';signal?:AbortSignal}){
  const root=normalizeRelayBase(base);
  if(!root)bad('RELAY_INVALID_BASE');
  const first=endpoint?sameEndpoint(endpoint,root):catalogPath(root);
  const seen=new Set<string>(),ids=new Set<string>();
  let href=first;
  while(href){
    signal?.throwIfAborted();
    if(seen.has(href)||seen.size>=200||ids.size>=10000)bad('RELAY_CATALOG_INCOMPLETE');
    seen.add(href);
    const response=await read(href,auth,signal);
    if((response.status===404||response.status===405)&&seen.size===1)return {models:[],source:'unavailable' as const};
    if(response.status===401||response.status===403)bad('RELAY_CATALOG_AUTH');
    if(response.status<200||response.status>=300)bad('RELAY_CATALOG_INCOMPLETE');
    const {models,next,cursor}=catalogPage(response.body,observe,onUnsupportedId);
    for(const model of models)ids.add(model);
    if(ids.size>10000)bad('RELAY_CATALOG_INCOMPLETE');
    if(next)href=sameEndpoint(new URL(next,href).href,root);
    else if(cursor){
      const url=new URL(first);
      url.searchParams.set((response.body as any)?.next_cursor||(response.body as any)?.pagination?.next_cursor?'cursor':'after',cursor);
      href=sameEndpoint(url.href,root);
    }else href='';
  }
  return {models:[...ids],source:'catalog' as const};
}

const includesField=(v:any)=>typeof v==='string'&&v.length>0||Array.isArray(v)&&v.some(includesField);
export function readRelayField(data:unknown,paths:unknown){
  for(const item of Array.isArray(paths)?paths:[paths]){
    if(typeof item!=='string'||!/^[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*$/.test(item))continue;
    const found=item.split('.').reduce((current,key)=>own(current,key),data);
    if(found!==undefined&&found!==null&&found!=='')return found;
  }
  return undefined;
}
const protocolFields=new Set(['category','requestType','submitPath','editPath','pollPath','statusPath','resultPath','contentPath','fieldMapping','fieldValueTypes','responseMapping','executionMode','pollingMethod','parameterOptions','parameterAdapter','parameterMode','parameterModeLocked','extraBody','requiresReferenceImage','useAspectRatioAsSize','referenceImageItemShape','referenceImageMode','referenceImageAsArray','contentType','authType']);
/** Executable route validator, not a protocol inference function. */
export function validateRelayCandidate(candidate:RelayCandidate,base:string){
  const {model,capability,protocol:p}=candidate;
  if(!validRelayModel(model)||!relayCapabilities.includes(capability)||!p||p.category!==relayCategory[capability]||!requestTypes[capability]?.includes(String(p.requestType))||!p.submitPath)return false;
  if(!validateButlerProtocolSafety(p,base).ok)return false;
  if(Object.keys(p).some(key=>!protocolFields.has(key))||p.pollingMethod&&p.pollingMethod!=='GET')return false;
  if(p.authType&&!['bearer','x-api-key','api-key'].includes(p.authType))return false;
  if((capability==='image-image'||capability==='image-video')&&!p.editPath&&!p.fieldMapping?.referenceImage&&!p.fieldMapping?.image)return false;
  const async=p.executionMode==='async'||['video','music'].includes(relayCategory[capability])||p.requestType==='gpt-image-2-async';
  const m=p.responseMapping||{};
  if(async&&(!p.pollPath||!/\{(?:taskId|task_id|id)\}/.test(p.pollPath)||!includesField(m.taskId)||!includesField(m.status)||!includesField(m.video||m.audio||m.image||m.url)))return false;
  const serialized=JSON.stringify(p);
  return serialized.length<32000&&!containsLikelyAssistantSecret(serialized)&&!/(?:^|[^\w])(?:__proto__|constructor|prototype)(?:$|[^\w])/.test(serialized);
}
export function resolveRelaySelection(selection:unknown,configs:ApiConfig[],registry:Record<string,ProtocolConfig>,categories:Category[]){
  const s=selection as RelaySelection;
  if(!s||typeof s.channelId!=='string'||!validRelayModel(s.model)||!relayCapabilities.includes(s.capability)||!categories.includes(relayCategory[s.capability]))return null;
  const config=configs.find(x=>x?.id===s.channelId);
  const route=config?.relayModels?.find(x=>x?.model===s.model&&x.capability===s.capability&&x.available===true);
  const protocol=route&&own(registry,route.protocol);
  return config&&route&&protocol&&validateRelayCandidate({model:s.model,capability:s.capability,protocol},config.url||'')?{config,route,protocol}:null;
}
export function listRelaySelections(configs:ApiConfig[],categories:Category[],capabilities?:RelayCapability[]){
  return (configs||[]).flatMap(config=>(config?.relayModels||[]).filter(route=>route.available&&categories.includes(relayCategory[route.capability])&&(!capabilities||capabilities.includes(route.capability)))
    .map(route=>({value:{channelId:config.id,model:route.model,capability:route.capability},channel:config.name||config.id,verified:route.verified===true})));
}

export function matchRelayEvidence(models:string[],evidence:RelayCatalogEvidence[],base:string){
  const found=new Set(models),byRoute=new Map<string,{row:RelayCandidate;signature:string}>(),conflicts=new Set<string>(),recognized=new Set<string>();
  for(const row of evidence){
    if(!row||!found.has(row.model)||!relayCapabilities.includes(row.capability)||!validateRelayCandidate(row,base))continue;
    const key=relayRouteKey(row.model,row.capability),old=byRoute.get(key),signature=protocolFingerprint(row.protocol);
    if(old&&old.signature!==signature)conflicts.add(key);
    else{byRoute.set(key,{row,signature});recognized.add(row.model);}
  }
  return {models,candidates:[...byRoute].filter(([key])=>!conflicts.has(key)).map(([,entry])=>entry.row),pending:models.filter(model=>!recognized.has(model)),conflicts:conflicts.size};
}
/** One additive transaction. Protocol drift never silently rewires a saved node. */
export function buildRelayImport(settings:any,input:{base:string;key:string;channelId?:string;newId:string;candidates:RelayCandidate[];models:string[];catalogVerified:boolean;catalog?:ApiConfig['relayCatalog']}){
  const base=normalizeRelayBase(input.base),key=input.key.trim();
  if(!base||!key||key.length>4096||/[\u0000-\u001f\u007f]/.test(key)||key.includes('__WANJUAN_MANAGED_RELAY__'))bad('RELAY_INVALID_CONNECTION');
  const configs:ApiConfig[]=Array.isArray(settings.apiConfigs)?settings.apiConfigs:[];
  const target=input.channelId?configs.find(c=>c.id===input.channelId):configs.find(c=>c.key===key&&normalizeRelayBase(c.url||'')===base);
  if(input.channelId&&(!target||normalizeRelayBase(target.url||'')!==base||target.key!==key))bad('ASSISTANT_CONFIGURATION_STALE');
  const id=target?.id||input.newId;
  const stored=[...(target?.relayModels||[])],catalog=new Set(input.models);
  const registry={...settings.modelProtocolRegistry},changes={added:0,unchanged:0,changed:0,missing:0};
  const registryByProtocol=new Map<string,string>();
  for(const [name,protocol] of Object.entries(registry)){
    const signature=protocolFingerprint(protocol);
    if(!registryByProtocol.has(signature))registryByProtocol.set(signature,name);
  }
  const changedRoutes:{model:string;capability:RelayCapability}[]=[];
  const known=new Map(stored.map((route,index)=>[relayRouteKey(route.model,route.capability),index]));
  for(const c of input.candidates){
    if(!catalog.has(c.model)||!validateRelayCandidate(c,base))bad('RELAY_INVALID_PROTOCOL');
    const fingerprint=relayRouteKey(c.model,c.capability),offset=known.get(fingerprint);
    const signature=protocolFingerprint(c.protocol);
    if(offset!==undefined){
      if(protocolFingerprint(registry[stored[offset].protocol])===signature)changes.unchanged++;
      else {changes.changed++;changedRoutes.push({model:c.model,capability:c.capability});}
      continue;
    }
    const protocol=registryByProtocol.get(signature)||'relay-protocol-'+crypto.randomUUID();
    if(!registryByProtocol.has(signature)){registry[protocol]=c.protocol;registryByProtocol.set(signature,protocol);}
    known.set(fingerprint,stored.length);
    stored.push({model:c.model,capability:c.capability,protocol,available:true});
    changes.added++;
  }
  const missingRoutes=input.catalogVerified?stored.filter(row=>!catalog.has(row.model)).map(row=>({model:row.model,capability:row.capability})):[];
  changes.missing=missingRoutes.length;
  const delta={changedRoutes,missingRoutes};
  if(!changes.added)return {patch:null,changes,delta,id};
  const channel:ApiConfig=target?{...target,relayModels:stored,...(input.catalog?{relayCatalog:input.catalog}:{})}:{id,name:new URL(base).host+(configs.some(c=>c.name===new URL(base).host)?' · '+(configs.length+1):''),url:base,key,protocolFormat:'auto',relayModels:stored,...(input.catalog?{relayCatalog:input.catalog}:{})};
  const apiConfigs=target?configs.map(c=>c.id===id?channel:c):[...configs,channel];
  const patch:any={apiConfigs,modelProtocolRegistry:registry};
  if(settings.activeStoredGlobalConfigId)patch.storedGlobalConfigs=(settings.storedGlobalConfigs||[]).map((profile:any)=>profile.id===settings.activeStoredGlobalConfigId
    ?{...profile,config:{...profile.config,apiConfigs,modelProtocolRegistry:registry},updatedAt:Date.now()}:profile);
  return {patch,changes,delta,id};
}
