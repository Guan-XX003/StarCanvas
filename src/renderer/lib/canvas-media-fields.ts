import { modelsForAudioTask } from './audio-model-routing';
import { resolveModelApiBindingIdHelper,resolveModelProtocolBindingHelper } from './model-binding';
import { SUNO_MV_MODELS, SUNO_DEFAULT_MV } from './suno-music-api';
import type { PlanNode } from './canvas-operation-plan';

export const planModel = (n:PlanNode) => n.type==='audioNode' ? n.data.ttsModel :
 n.type==='musicNode' ? n.data.sunoMv : n.data.selectedModel;

export function soundCapability(n:PlanNode) {
 const d=n.data, music=n.type==='musicNode';
 const models=music ? [SUNO_DEFAULT_MV,...SUNO_MV_MODELS.filter(m=>m!==SUNO_DEFAULT_MV)] :
   modelsForAudioTask([d.ttsMusicModels,d.audioModel].filter(Boolean).join('\n'),d,'speech').filter(m=>{
    const profile=d.modelProtocolRegistry?.[resolveModelProtocolBindingHelper(d.audioModelProtocolBindings,m)];
    return (!profile?.category||profile.category==='audio') &&
      !/(?:suno|chirp-|music|song|lyrics|stems|whisper|(?:^|[-_])asr|transcrib|transcription|voice-enrollment)/i.test(m);
   });
 if(models.length>200)throw Object.assign(Error('PLAN_MODEL_LIMIT'),{code:'PLAN_MODEL_LIMIT'});
 const parameters:Record<string,string[]>=music?
  {instrumental:['false','true'],customMode:['false','true']}:
  {responseFormat:['mp3','wav','opus','aac','flac'],speed:['1','0.5','0.75','0.9','1.1','1.25','1.5','2']};
 return {models,parameters,modelParameters:Object.fromEntries(models.map(m=>[m,parameters]))};
}

// Match the editors' mount defaults so their first synchronization is not
// mistaken for a subsequent user edit by the plan undo fence.
export function initializeSound(n:PlanNode) {
 const d=n.data;
 if(n.type==='musicNode')return {...n,data:{sunoAction:'generate',customMode:false,instrumental:false,
  sunoMv:SUNO_DEFAULT_MV,prompt:'',tags:'',title:'',continueClipId:'',continueAt:'',referenceClipId:'',coverAudioUrl:'',nodeKind:'music',...d}};
 return {...n,data:{mode:'tts',audioMode:'tts',nodeKind:'audio',prompt:'',text:d.audioUrl||'',
  wanjuanTtsModelManual:true,ttsModel:soundCapability(n).models[0]||'',voice:'alloy',responseFormat:'mp3',speed:'1',instructions:'',
  referenceAudioUrl:'',extraJson:'',sunoModel:'',sunoMv:'chirp-v3-5',title:'AI Music',tags:'pop, cinematic',
  instrumental:false,musicAction:'song',remoteTaskId:'',clipId:'',batchIds:'',sunoExtraJson:'',isInfill:false,...d}};
}

export function editorFields(n:PlanNode,patch:Record<string,string>){
 const data={...n.data,...patch};
 if(n.type==='audioNode'||n.type==='musicNode'){
  delete data.selectedModel;
  if(n.type==='audioNode' && patch.selectedModel)Object.assign(data,{ttsModel:patch.selectedModel,wanjuanTtsModelManual:true,wanjuanTtsModelAuto:false});
  if(n.type==='musicNode'){
   if(patch.selectedModel)data.sunoMv=patch.selectedModel;
   for(const name of ['customMode','instrumental'])if(Object.hasOwn(patch,name))data[name]=patch[name]==='true';
  }
 }else if(patch.selectedModel){
  data.wanjuanModelManual=true;data.wanjuanModelAuto=false;
  if(n.type==='seedanceNode')Object.assign(data,{seedanceSelectedModel:patch.selectedModel,seedanceModelManual:true});
 }
 return data;
}

export function planParameters(n:PlanNode,keys:string[]){
 const result:Record<string,string>={};
 const model=planModel(n);
 if(typeof model==='string')result.selectedModel=model;
 for(const key of keys){
  const value=n.data[key];
  if(typeof value==='string'||typeof value==='boolean')result[key]=String(value);
 }
 return result;
}

// The manual editor may guess a default channel. An external request needs
// an explicit binding so that a missing service cannot silently use another.
export function soundConnection(n:PlanNode){
 const d=n.data,music=n.type==='musicNode',model=planModel(n);
 if(!model||d.relaySelection)return null;
 const lookup=(name:string)=>resolveModelApiBindingIdHelper(d.audioModelApiBindings,name,'');
 const binding=music?(lookup('suno_music')?'suno_music':'suno-music'):model;
 const id=lookup(binding);
 const config=id&&Array.isArray(d.apiConfigs)&&d.apiConfigs.find(c=>c.id===id);
 if(!config||config.managed||typeof config.key!=='string'||!config.key.trim()||config.key.includes('__WANJUAN_MANAGED_RELAY__'))return null;
 const protocolId=resolveModelProtocolBindingHelper(d.audioModelProtocolBindings,binding);
 const profile=d.modelProtocolRegistry?.[protocolId];
 if(protocolId&&!profile)return null;
 const path=music?'/suno/submit/music':'/v1/audio/speech';
 const mapping:Record<string,string>=music?
  {model:'mv',prompt:'gpt_description_prompt',title:'title',tags:'tags',instrumental:'make_instrumental'}:
  {model:'model',input:'input',voice:'voice',format:'response_format',speed:'speed',instructions:'instructions',referenceAudio:''};
 if(profile&&(
   (music?!['suno-newapi','suno-music'].includes(profile.requestType):profile.requestType!=='openai-audio-speech')||
   profile.submitPath&&profile.submitPath!==path||profile.authType&&profile.authType!=='bearer'||
   music&&profile.pollPath&&profile.pollPath!=='/suno/fetch/{taskId}'||
   Object.keys(profile.extraBody||{}).length||
   Object.entries(profile.fieldValueTypes||{}).some(([k,v])=>music||k!=='speed'||v!=='number')||
   Object.entries(profile.fieldMapping||{}).some(([k,v])=>v!==mapping[k])))return null;
 try{
  const base=new URL(config.url);
  if(base.protocol!=='https:'||base.username||base.password||base.hash||base.search)return null;
  return {url:base.href.replace(/\/(?:v1\/?)?$/,''),key:config.key,path};
 }catch{return null;}
}
