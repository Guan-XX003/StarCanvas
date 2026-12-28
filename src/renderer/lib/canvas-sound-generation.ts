import {soundCapability,soundConnection,planModel} from './canvas-media-fields';
import {buildSunoGenerateBody,submitSunoMusic,pollSunoTask} from './suno-music-api';
import {relayFetchFor} from './relay-network';
import type {ApplicationGenerationExecution} from './application-generation-execution';

function fail(code:string):never {throw Object.assign(Error(code),{code});}

// Prepare exactly one of two known request bodies. No arbitrary endpoint,
// voice enrollment, extra JSON, reference uploads, cover or extend actions.
export function describeCanvasSound(node:any,prompt:string){
 const d=node.data,music=node.type==='musicNode',model=planModel(node),cap=soundCapability(node);
 if(d.planAudioReference||d.relaySelection||d.referenceAudioUrl||d.extraJson||d.sunoExtraJson||
    (music?(d.sunoAction||'generate')!=='generate':node.type!=='audioNode'||d.audioMode!=='tts'||d.mode!=='tts'))fail('OPERATION_MEDIA_UNSUPPORTED');
 if(!cap.models.includes(model))fail('OPERATION_MODEL_UNAVAILABLE');
 const connection=soundConnection(node);
 if(!connection)fail('OPERATION_CONFIGURATION_REQUIRED');
 if(!prompt.trim()||prompt.length>16000)fail('OPERATION_PARAMETER_UNAVAILABLE');
 for(const [key,values] of Object.entries(cap.parameters))if(!values.includes(String(d[key])))fail('OPERATION_PARAMETER_UNAVAILABLE');
 if(music?(typeof d.instrumental!=='boolean'||typeof d.customMode!=='boolean'||typeof d.tags!=='string'||typeof d.title!=='string'):
    (typeof d.voice!=='string'||typeof d.instructions!=='string'||!/^[A-Za-z0-9_.-]{1,80}$/.test(d.voice)))fail('OPERATION_PARAMETER_UNAVAILABLE');
 const keys=music?['sunoMv','sunoAction','instrumental','customMode','tags','title','nodeKind']:
  ['audioMode','mode','nodeKind','ttsModel','voice','instructions','speed','responseFormat','wanjuanTtsModelManual'];
 const nodeFields=Object.fromEntries(keys.map(k=>[k,d[k]]));
 const parameters=music?{customMode:d.customMode,instrumental:d.instrumental,tags:d.tags,title:d.title}:
  {voice:d.voice,speed:d.speed,responseFormat:d.responseFormat,instructions:d.instructions};
 if(Object.values(parameters).some(v=>typeof v!=='boolean'&&(typeof v!=='string'||v.length>512)))fail('OPERATION_PARAMETER_UNAVAILABLE');
 const body=music?buildSunoGenerateBody({mv:model,prompt,customMode:d.customMode,instrumental:d.instrumental,tags:d.tags,title:d.title}):
  {model,input:prompt,voice:d.voice,response_format:d.responseFormat,speed:Number(d.speed),...(d.instructions.trim()?{instructions:d.instructions.trim()}:{})};
 return {model,prompt,parameters:{...parameters,provider:new URL(connection.url).host},nodeFields,
  effectiveArguments:{body,music,model,connection},mediaCount:0,mayCharge:true,priceChecked:false,networkChecked:false};
}

// ApplicationGenerationExecution consumes the one-shot grant before the POST.
// Subsequent calls only poll the returned job. The private connection stays
// in the renderer and is never copied to node data, tasks or the public review.
export async function sendCanvasSound(args:any,execution:ApplicationGenerationExecution,signal:AbortSignal,transport=relayFetchFor(args.connection)){
 const {body,music,connection:{url,key,path}}=args;
 const send=(input:string,init:any)=>{signal.throwIfAborted();return transport(input,{...init,signal});};
 if(music){
  const id=await execution.submit(()=>submitSunoMusic(url,key,body,send));
  const {clips}=await pollSunoTask(url,key,id,{signal,fetchImpl:send});
  signal.throwIfAborted();
  const audioUrl=clips.find(c=>c.audioUrl)?.audioUrl;
  if(!audioUrl||clips.some(c=>c.audioUrl&&!/^https:\/\//i.test(c.audioUrl)))fail('OPERATION_MEDIA_NOT_READY');
  return {audioUrl,audioName:'Suno.mp3',sunoClips:clips,resultData:clips,text:audioUrl};
 }
 const response=await execution.submit(()=>send(url+path,{method:'POST',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify(body)}));
 if(!response.ok||!/^audio\//i.test(response.headers.get('content-type')||''))fail('OPERATION_MEDIA_NOT_READY');
 const blob=await response.blob();
 signal.throwIfAborted();
 if(!blob.size)fail('OPERATION_MEDIA_NOT_READY');
 const audioUrl=URL.createObjectURL(blob);
 return {audioUrl,audioName:'tts-'+Date.now()+'.'+body.response_format,resultData:audioUrl,text:audioUrl};
}
