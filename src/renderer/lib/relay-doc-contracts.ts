import {relayCategory,relayCapabilities,validRelayModel,type RelayCatalogEvidence,type RelayCapability} from './relay-catalog';
import type {ProtocolConfig} from './app-types';

const standard:Record<string,{capability:RelayCapability;protocol:ProtocolConfig}>={
  '/v1/chat/completions':{capability:'text',protocol:{requestType:'openai-chat'}},
  '/v1/responses':{capability:'text',protocol:{requestType:'openai-responses',responseMapping:{text:['output.0.content.0.text','output_text']}}},
  '/v1/images/generations':{capability:'text-image',protocol:{requestType:'openai-images'}},
  '/v1/images/edits':{capability:'image-image',protocol:{requestType:'openai-images',editPath:'/v1/images/edits',fieldMapping:{referenceImage:'image'}}},
  '/v1/audio/speech':{capability:'speech',protocol:{requestType:'openai-audio-speech'}},
  '/v1/audio/transcriptions':{capability:'transcription',protocol:{requestType:'openai-audio-transcription'}},
  '/v1/videos':{capability:'text-video',protocol:{requestType:'multipart-video',pollPath:'/v1/videos/{taskId}',contentPath:'/v1/videos/{taskId}/content',executionMode:'async',responseMapping:{taskId:['id'],status:['status'],video:['video_url','url']}}},
  '/suno/submit/music':{capability:'music',protocol:{requestType:'suno-music',pollPath:'/suno/fetch/{taskId}',executionMode:'async',responseMapping:{taskId:['data','task_id','data.task_id'],status:['status','data.status'],audio:['data.0.audio_url','data.audio_url','audio_url']}}}
};
const get=(v:any,k:string)=>v&&typeof v==='object'&&Object.hasOwn(v,k)?v[k]:undefined;
const safeDocPath=(v:string)=>/^\/[A-Za-z0-9._/-]+$/.test(v)&&!v.includes('//')&&!v.split('/').includes('..');
function ref(schema:any,spec:any){
  if(typeof schema?.$ref!=='string')return schema;
  const name=schema.$ref.match(/^#\/components\/schemas\/([A-Za-z0-9_.-]+)$/)?.[1];
  return name?get(spec?.components?.schemas,name):null;
}
function documentedIds(operation:any,path:any,spec:any):string[]{
  const explicit=operation?.['x-models']||operation?.['x-model-ids']||path?.['x-models'];
  const schema=ref(operation?.requestBody?.content?.['application/json']?.schema||operation?.requestBody?.content?.['multipart/form-data']?.schema,spec);
  const field=ref(schema?.properties?.model,spec);
  const ids=Array.isArray(explicit)?explicit:Array.isArray(field?.enum)?field.enum:field?.const?[field.const]:[];
  return [...new Set(ids.filter(validRelayModel))] as string[];
}
function documentedAuth(operation:any,spec:any){
  const security=operation?.security??spec?.security;
  if(!Array.isArray(security)||!security.length)return '';
  const names=security.length===1?Object.keys(security[0]||{}):[];
  if(names.length!==1)return 'unsupported';
  const scheme=get(spec?.components?.securitySchemes,names[0]);
  if(scheme?.type==='http'&&String(scheme.scheme).toLowerCase()==='bearer')return 'bearer';
  const header=String(scheme?.name||'').toLowerCase();
  if(scheme?.type==='apiKey'&&scheme.in==='header'&&['x-api-key','api-key'].includes(header))return header;
  return 'unsupported';
}
export async function loadRelayDocumentation(text:string){
  if(text.length<=2*1024*1024&&/^\s*(?:openapi|swagger)\s*:/m.test(text)){
    try{
      const {parse}=await import('yaml');
      return parseRelayDocumentation(JSON.stringify(parse(text,{schema:'core',maxAliasCount:0,uniqueKeys:true})));
    }catch{}
  }
  return parseRelayDocumentation(text);
}
export function parseRelayDocumentation(text:string){
  const evidence:RelayCatalogEvidence[]=[],models=new Set<string>();
  let endpoint:string|undefined,auth:'bearer'|'x-api-key'='bearer';
  const add=(model:unknown,capability:unknown,protocol:any)=>{
    if(!validRelayModel(model))return;
    models.add(model);
    if(!relayCapabilities.includes(capability as RelayCapability)||!protocol||typeof protocol!=='object'||Array.isArray(protocol))return;
    const cap=capability as RelayCapability;
    evidence.push({model,capability:cap,protocol:{...protocol,category:relayCategory[cap]}});
  };
  let spec:any=null;
  if(text.length<=2*1024*1024)try{spec=JSON.parse(text);}catch{}
  if(spec&&typeof spec==='object'&&!Array.isArray(spec)){
    const extension=spec['x-starcanvas-relay'];
    if(typeof extension?.catalogPath==='string'&&safeDocPath(extension.catalogPath))endpoint=extension.catalogPath;
    if(extension?.catalogAuth==='x-api-key')auth='x-api-key';
    for(const row of Array.isArray(extension?.models)?extension.models:[]){
      if(validRelayModel(row?.id))models.add(row.id);
      for(const item of Array.isArray(row?.capabilities)?row.capabilities:[])add(row.id,item?.capability,item?.protocol);
    }
    const paths=spec.paths&&typeof spec.paths==='object'?spec.paths:{};
    for(const [path,raw] of Object.entries(paths).slice(0,2000)){
      if(!safeDocPath(path))continue;
      const item:any=raw;
      if(!endpoint&&item?.get&&(/\/models\/?$/i.test(path)||item.get['x-starcanvas-model-catalog']===true))endpoint=path;
      if(!item?.post)continue;
      const operation=item.post,ids=documentedIds(operation,item,spec);
      for(const id of ids)models.add(id);
      const explicit=operation['x-starcanvas-protocol'];
      const normalized=path.startsWith('/v1/')?path:'/v1'+path;
      const known=explicit||((path==='/v1/videos'||path==='/videos')&&!paths[path+'/{video_id}']&&!paths[path+'/{id}']&&!paths[path+'/{taskId}']?undefined:get(standard,path)||get(standard,normalized));
      if(!known)continue;
      const authType=documentedAuth(operation,spec);
      if(authType==='unsupported')continue;
      for(const id of ids)add(id,known.capability,{...known.protocol,submitPath:path,...(authType?{authType}:{})});
    }
    if(endpoint&&auth==='bearer'){
      const settings=paths[endpoint]?.get?.security||spec.security;
      const schemes=spec.components?.securitySchemes;
      const ids=Array.isArray(settings)&&settings.length===1?Object.keys(settings[0]||{}):[];
      const scheme=ids.length===1?get(schemes,ids[0]):null;
      if(scheme?.type==='apiKey'&&scheme.in==='header'&&String(scheme.name).toLowerCase()==='x-api-key')auth='x-api-key';
    }
  }
  return {models:[...models],evidence,endpoint,auth};
}

/** Optional prose interpretation. The model can suggest mappings, not model
 * identities or endpoints absent from the supplied document. */
export function parseRelayAnalysis(reply:unknown,document:string,knownModels:string[]){
  if(typeof reply!=='string'||reply.length>320000)return [];
  let value:any;try{value=JSON.parse(reply.trim().replace(/^\x60{3}(?:json)?\s*\n/i,'').replace(/\n\x60{3}$/,''));}catch{return [];}
  if(!Array.isArray(value?.routes)||value.routes.length>1000)return [];
  const allowed=new Set(knownModels);
  return value.routes.flatMap((row:any)=>{
    const raw=row?.protocol;
    if(!validRelayModel(row?.model)||!(allowed.has(row.model)||document.includes(row.model))||!relayCapabilities.includes(row.capability)||!raw||typeof raw!=='object'||Array.isArray(raw))return [];
    if(typeof row.evidence!=='string'||row.evidence.length<12||row.evidence.length>1800||!document.includes(row.evidence))return [];
    const documented=(path:any)=>typeof path==='string'&&(document.includes(path.replace(/\{taskId\}/g,'{id}'))||document.includes(path));
    if(!documented(raw.submitPath)||['editPath','pollPath','contentPath','statusPath','resultPath'].some(field=>raw[field]&&!documented(raw[field])))return [];
    return [{model:row.model,capability:row.capability,protocol:{...raw,category:relayCategory[row.capability as RelayCapability]}}];
  }) as RelayCatalogEvidence[];
}
