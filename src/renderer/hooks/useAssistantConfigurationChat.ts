import {useEffect,useRef,useState} from 'react';
import {buildAssistantConfigurationPrompt,parseAssistantConfigurationReply,validateAssistantConfiguration,type ConfigurationDraft} from '../lib/assistant-configuration';
import {assistantConfigurationCopy} from '../lib/assistant-configuration-copy';
import {fetchAssistantDocumentation} from '../lib/assistant-doc-reader';
import {containsLikelyAssistantSecret,redactAssistantDocumentation} from '../lib/assistant-onboarding';
const empty=():ConfigurationDraft=>({url:'',docs:'',models:[]});

/** All pending proposals/keys are volatile and bound to this exact selection.
 * Encrypted history gets plain receipts only, never authority or credentials. */
export function useAssistantConfigurationChat({owner,client,id,projectId,language,available}:{owner:any;client:any;id:string;projectId:string;language:string;available:boolean}){
  const c=assistantConfigurationCopy(language);
  const [state,setState]=useState<any>({phase:'idle',draft:empty(),error:'',review:null});
  const current=useRef<any>({phase:'idle',draft:empty(),error:'',review:null}),epoch=useRef(0),key=useRef(''),channel=useRef(''),docsConsent=useRef(false),mounted=useRef(true);
  const turns=useRef<string[]>([]);
  const update=(patch:any)=>{current.current={...current.current,...patch};if(mounted.current)setState(current.current);};
  const context=useRef({id,projectId,available,owner,language});context.current={id,projectId,available,owner,language};
  const active=()=>client.operationScope(id)?.selected===true;
  const append=(text:string,role='assistant',kind:'local'|'model'|'confirmed'='local')=>client.set(id,'messages',[...client.viewFor(id).messages,{role,text,...(role==='assistant'?(kind==='model'?{modelReply:true}:kind==='confirmed'?{executionStatus:'confirmed'}:{}):{})}]);
  function discard(){if(current.current.review?.id)owner?.discard(current.current.review.id);}
  function reset(){if(['saving','undoing','uncertain'].includes(current.current.phase))return;epoch.current++;discard();key.current='';channel.current='';turns.current=[];docsConsent.current=false;update({phase:'idle',draft:empty(),error:'',review:null});}
  useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;epoch.current++;discard();key.current='';};},[]);
  useEffect(()=>{epoch.current++;discard();key.current='';channel.current='';turns.current=[];docsConsent.current=false;update({phase:'idle',draft:empty(),error:'',review:null});},[id,projectId]);
  function start(){if(['working','saving','undoing','uncertain'].includes(current.current.phase))return;discard();key.current='';turns.current=[];epoch.current++;update({phase:'collect',draft:empty(),error:'',review:null,keyEntered:false});append(c.intro);}
  function problem(error:any){const code=error?.code;return code==='ASSISTANT_CONFIGURATION_KEY_REQUIRED'?c.keyRequired:code==='ASSISTANT_CONFIGURATION_PROTOCOL_REQUIRED'?c.protocolRequired:code==='ASSISTANT_CONFIGURATION_INVALID'?c.missing:code==='ASSISTANT_CONFIGURATION_STALE'?c.stale:code==='ASSISTANT_CONFIGURATION_OUTCOME_UNKNOWN'?c.unknown:c.failed;}
  function readyForReview(draft:ConfigurationDraft){
    validateAssistantConfiguration(draft);
    const review=owner.prepare(draft,{channelId:channel.current||undefined,key:key.current||undefined});key.current='';
    update({phase:'review',draft,review,error:'',keyEntered:false});
  }
  async function analyze(text:string,readDocs=false){
    if(!active()||['working','saving','undoing','uncertain'].includes(current.current.phase))return;
    if(!context.current.available){update({phase:'collect',error:c.unavailable});return;}
    if(containsLikelyAssistantSecret(text)){update({phase:'collect',error:c.secret});return;}
    const before=current.current.draft,draft=structuredClone(before),request=++epoch.current,ownerId=id,project=projectId,selection=client.operationScope(id)?.selectionVersion;
    const valid=()=>mounted.current&&epoch.current===request&&context.current.id===ownerId&&context.current.projectId===project&&active()&&client.operationScope(id)?.selectionVersion===selection;
    discard(); // Never reuse an older key-bearing confirmation after an edit.
    // Discard clears the old ticket's key, not the new local password input.
    update({phase:'working',error:'',review:null});client.set(id,'busy',true);
    try{
      let document='';
      if(readDocs&&draft.docs){if(!docsConsent.current)throw Object.assign(new Error(),{code:'ASSISTANT_CONFIGURATION_PROTOCOL_REQUIRED'});document=redactAssistantDocumentation(await fetchAssistantDocumentation(draft.docs));}
      if(!valid())return;
      const result=await window.wanjuanDesktop?.assistantAnalyzeConfig?.(buildAssistantConfigurationPrompt(text,draft,language,document,turns.current));
      if(!valid())return;
      if(!result?.ok)throw Object.assign(new Error(),{code:result?.code});
      const parsed=parseAssistantConfigurationReply(result.value);update({phase:'collect',draft:parsed.draft});
      if(parsed.question)append(parsed.question,'assistant','model');
      try{readyForReview(parsed.draft);}catch(error){update({phase:'collect',error:problem(error)});}
    }catch(error){if(valid())update({phase:'collect',error:problem(error)});}
    finally{client.set(ownerId,'busy',false);if(valid()&&current.current.phase==='working')update({phase:'collect'});}
  }
  async function handle(text:string){
    if(['idle','applied','undone'].includes(current.current.phase))start();
    if(['working','saving','undoing','uncertain'].includes(current.current.phase))return;
    if(containsLikelyAssistantSecret(text)){update({error:c.secret});return;}
    turns.current=[...turns.current,text].slice(-8);while(turns.current.join('').length>48000)turns.current.shift();
    client.set(id,'draft','');append(text,'user');await analyze(text);
  }
  async function review(){
    if(current.current.phase!=='collect')return;
    if(!context.current.available){update({error:c.unavailable});return;}
    try{readyForReview(current.current.draft);}
    catch(error){
      if(error?.code==='ASSISTANT_CONFIGURATION_KEY_REQUIRED'){update({error:c.keyRequired});return;}
      if(current.current.draft.docs&&docsConsent.current)await analyze(c.analyze,true);
      else update({error:problem(error)});
    }
  }
  async function commit(undo=false){
    const expected=undo?'applied':'review';if(current.current.phase!==expected||!active())return;
    if(!context.current.available){update({error:c.unavailable});return;}
    const ticket=current.current.review?.id,selection=client.operationScope(id)?.selectionVersion,request=epoch.current,ownerId=id,project=projectId;
    const valid=()=>mounted.current&&epoch.current===request&&context.current.id===ownerId&&context.current.projectId===project&&active()&&client.operationScope(id)?.selectionVersion===selection;
    update({phase:undo?'undoing':'saving',error:''});client.set(id,'busy',true);
    try{
      await (undo?owner.undo(ticket,valid):owner.apply(ticket,valid));
      append(undo?c.undone:c.saved,'assistant','confirmed');
      if(valid())update({phase:undo?'undone':'applied'});
    }catch(error){if(valid())update({phase:error?.code==='ASSISTANT_CONFIGURATION_STALE'?expected:'uncertain',error:error?.code==='ASSISTANT_CONFIGURATION_STALE'?c.stale:c.unknown});}
    finally{client.set(ownerId,'busy',false);}
  }
  function setKey(value:string){if(current.current.phase!=='collect')return;key.current=value;update({keyEntered:!!value});}
  function chooseChannel(value:string){if(current.current.phase!=='collect')return;channel.current=value;key.current='';const selected=owner?.channels().find((x:any)=>x.id===value),changed=selected&&selected.url.replace(/\/$/,'')!==current.current.draft.url.replace(/\/$/,'');update({draft:{...current.current.draft,...(selected?{url:selected.url}:{}),models:changed?current.current.draft.models.map((m:any)=>{const {protocol,...rest}=m;return rest;}):current.current.draft.models},keyEntered:false});}
  return {state,start,reset,handle,review,commit,setKey,chooseChannel,setDocsConsent:(value:boolean)=>{docsConsent.current=value;update({docsAllowed:value});},channelId:channel.current,channels:available&&state.phase==='collect'?owner?.channels()||[]:[],active:state.phase!=='idle',working:['working','saving','undoing'].includes(state.phase)};
}
