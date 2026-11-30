const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),ts=require('typescript'),Module=require('node:module');
require.extensions['.ts']=(m,f)=>m._compile(ts.transpileModule(fs.readFileSync(f,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX},fileName:f}).outputText,f);
require.extensions['.tsx']=require.extensions['.ts'];
let active,docReads=0;
const load=Module._load;
Module._load=function(name,parent,...rest){
 if(parent?.filename.endsWith('useAssistantConfigurationChat.ts')){
  if(name==='react')return {
   useRef:value=>{const i=active.index++;return active.hooks[i]||=( {current:value} );},
   useState:value=>{const i=active.index++,runtime=active;const slot=runtime.hooks[i]||=( {value:typeof value==='function'?value():value} );return [slot.value,next=>{slot.value=typeof next==='function'?next(slot.value):next;}];},
   useEffect:(fn,deps)=>{const i=active.index++,runtime=active,old=runtime.hooks[i];if(!old||deps?.some((v,n)=>v!==old.deps?.[n])){runtime.hooks[i]={deps,cleanup:old?.cleanup};runtime.effects.push(()=>{old?.cleanup?.();runtime.hooks[i].cleanup=fn();});}},
  };
  if(name==='../lib/assistant-doc-reader')return {fetchAssistantDocumentation:async()=>{docReads++;return 'POST /v1/images/generations\nAuthorization: Bearer SYNTHETIC_DOCUMENT_PRIVATE_KEY';}};
 }
 return load.call(this,name,parent,...rest);
};
const {useAssistantConfigurationChat:useFlow}=require('../src/renderer/hooks/useAssistantConfigurationChat.ts');
Module._load=load;
const {createAssistantConfigurationOwner:create}=require('../src/renderer/lib/assistant-configuration.ts');
const {buildAssistantAnalysisPrompt}=require('../electron/main/assistant-context.cjs');
const complete=()=>({question:'Review the proposed API configuration.',draft:{url:'https://api.example.com',docs:'',models:[{modelName:'new-image',category:'image',protocol:{name:'Images',config:{category:'image',requestType:'openai-images',submitPath:'/v1/images/generations'}}}]}});
const incomplete=()=>({question:'Which model and protocol?',draft:{url:'https://api.example.com',docs:'',models:[]}});
const gate=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve};};
function fixture(t){
 const originalWindow=global.window,prompts=[],runtime={index:0,hooks:[],effects:[]},views=new Map();
 let id='A',selection=1,reply=complete(),held=null,settings={apiConfigs:[],modelProtocolRegistry:{},drawingModel:'retained',imageModelApiBindings:{},imageModelProtocolBindings:{}},writes=0;
 const initial=structuredClone(settings),viewFor=id=>{if(!views.has(id))views.set(id,{messages:[],draft:'',busy:false});return views.get(id);};
 const client={operationScope:owner=>({selected:owner===id,selectionVersion:selection}),viewFor,set(owner,key,value){const v=viewFor(owner);v[key]=typeof value==='function'?value(v[key]):value;}};
 const owner=create(()=>settings,async(expected,patch,isCurrent)=>{assert(isCurrent());assert.deepEqual(settings,expected);writes++;settings={...settings,...patch};});
 global.window={wanjuanDesktop:{assistantAnalyzeConfig:async prompt=>{buildAssistantAnalysisPrompt(prompt);prompts.push(prompt);if(held)await held.promise;return {ok:true,value:JSON.stringify(reply)};}}};
 let flow;
 const render=()=>{active=runtime;runtime.index=0;flow=useFlow({owner,client,id,projectId:'project',language:'en-US',available:!viewFor(id).busy});for(const effect of runtime.effects.splice(0))effect();active=null;return flow;};
 render();
 t.after(()=>{for(const hook of runtime.hooks)hook?.cleanup?.();global.window=originalWindow;});
 return {render,get flow(){return render()},client,prompts,initial,get settings(){return settings},get writes(){return writes},setReply:value=>{reply=value},hold:()=>{held=gate();return held},select:value=>{id=value;selection++;render();},change:fn=>fn(settings),view:viewFor};
}
test('multi-turn chat retains a private key through analysis, but never sends or persists it in conversation data',async t=>{
 const f=fixture(t);f.setReply(incomplete());await f.flow.handle('Configure my image API');assert.equal(f.flow.state.phase,'collect');
 f.flow.setKey('SYNTHETIC_NEW_KEY');f.setReply(complete());await f.flow.handle('The model is new-image and the protocol is OpenAI Images');
 assert.equal(f.flow.state.phase,'review');assert.equal(f.writes,0);
 assert.doesNotMatch(JSON.stringify([f.prompts,f.view('A').messages,f.flow.state]),/SYNTHETIC_NEW_KEY/);
 await f.flow.commit();assert.equal(f.flow.state.phase,'applied');assert.equal(f.writes,1);assert.equal(f.settings.apiConfigs[0].key,'SYNTHETIC_NEW_KEY');
 const model=f.view('A').messages.find(m=>m.text==='Review the proposed API configuration.');assert.equal(model.modelReply,true);assert.equal(model.executionStatus,undefined);
 await f.flow.commit(true);assert.equal(f.flow.state.phase,'undone');assert.deepEqual(f.settings,f.initial);
});
test('a confirmation never writes before a separate gesture and duplicate confirmation cannot replay',async t=>{
 const f=fixture(t);await f.flow.handle('Configure an image API');assert.equal(f.flow.state.phase,'collect');assert.equal(f.writes,0);
 f.flow.setKey('SYNTHETIC_NEW_KEY');await f.flow.review();assert.equal(f.flow.state.phase,'review');assert.equal(f.writes,0);
 await Promise.all([f.flow.commit(),f.flow.commit()]);assert.equal(f.writes,1);
});
test('late analysis from A cannot create a review or touch B after a selection switch',async t=>{
 const f=fixture(t),held=f.hold(),pending=f.flow.handle('Configure my API');assert.equal(f.prompts.length,1);
 f.select('B');held.resolve();await pending;assert.equal(f.flow.state.phase,'idle');assert.deepEqual(f.view('B').messages,[]);assert.equal(f.writes,0);
});
test('switch away and back cannot revive an old review or its key',async t=>{
 const f=fixture(t);await f.flow.handle('Configure my API');f.flow.setKey('SYNTHETIC_NEW_KEY');await f.flow.review();assert.equal(f.flow.state.phase,'review');
 f.select('B');f.select('A');assert.equal(f.flow.state.phase,'idle');await f.flow.commit();assert.equal(f.writes,0);
});
test('a local settings conflict preserves later edits instead of applying the reviewed snapshot',async t=>{
 const f=fixture(t);await f.flow.handle('Configure my API');f.flow.setKey('SYNTHETIC_NEW_KEY');await f.flow.review();f.change(s=>{s.drawingModel='MANUAL_LATER'});await f.flow.commit();
 assert.equal(f.writes,0);assert.equal(f.settings.drawingModel,'MANUAL_LATER');assert.equal(f.flow.state.phase,'review');assert.match(f.flow.state.error,/changed/);
});
test('public documentation is not read until explicit consent, and private auth examples are redacted',async t=>{
 docReads=0;const f=fixture(t),partial=incomplete();partial.draft.docs='https://docs.example.com/api';partial.draft.models=[{modelName:'new-image',category:'image'}];f.setReply(partial);
 await f.flow.handle('Configure from these public docs');f.flow.setKey('SYNTHETIC_NEW_KEY');await f.flow.review();assert.equal(docReads,0);assert.equal(f.writes,0);
 const next=complete();next.draft.docs=partial.draft.docs;f.setReply(next);f.flow.setDocsConsent(true);await f.flow.review();assert.equal(docReads,1);assert.equal(f.flow.state.phase,'review');
 assert.doesNotMatch(f.prompts.join('\n'),/SYNTHETIC_DOCUMENT_PRIVATE_KEY|SYNTHETIC_NEW_KEY/);
});
test('pasted common credentials never enter an analysis request or a user message',async t=>{
 const f=fixture(t);await f.flow.handle('api_key: sk-abcdefghijklmnop');assert.equal(f.prompts.length,0);assert(!f.view('A').messages.some(m=>m.role==='user'));assert.match(f.flow.state.error,/private field/);
});
test('concurrent messages do not produce duplicate independent model calls',async t=>{
 const f=fixture(t),held=f.hold(),pending=f.flow.handle('Configure the first API');await f.flow.handle('Configure another API');assert.equal(f.prompts.length,1);held.resolve();await pending;assert.equal(f.writes,0);
});
test('a later configuration starts fresh instead of silently reusing the previous private key',async t=>{
 const f=fixture(t);await f.flow.handle('Configure this API');f.flow.setKey('SYNTHETIC_NEW_KEY');await f.flow.review();await f.flow.commit();
 await f.flow.handle('Configure another model');assert.equal(f.flow.state.phase,'collect');assert.equal(f.writes,1);assert.match(f.flow.state.error,/private field/);
});
test('later requests can explicitly reuse the existing channel without copying its key into chat',async t=>{
 const f=fixture(t);await f.flow.handle('Configure this API');f.flow.setKey('SYNTHETIC_NEW_KEY');await f.flow.review();await f.flow.commit();
 const channelId=f.settings.apiConfigs[0].id;f.flow.start();f.flow.chooseChannel(channelId);await f.flow.handle('Use that channel for this model');assert.equal(f.flow.state.phase,'review');
 await f.flow.commit();assert.equal(f.settings.apiConfigs.length,1);assert.equal(f.writes,2);assert.doesNotMatch(JSON.stringify(f.view('A').messages),/SYNTHETIC_NEW_KEY/);
});
test('the actual review component stays local, handles malformed old channel URLs and localizes three languages',()=>{
 const {jsx}=require('react/jsx-runtime'),{renderToStaticMarkup}=require('react-dom/server'),{AssistantConfigurationCard}=require('../src/renderer/components/assistant-configuration-card.tsx');
 for(const language of ['zh-CN','zh-TW','en-US']){
  const flow={state:{phase:'collect',draft:complete().draft,error:''},active:true,channelId:'',channels:[{id:'bad',name:'bad',url:'',hasKey:true}],chooseChannel(){},setKey(){},setDocsConsent(){},review(){},reset(){}};
  const html=renderToStaticMarkup(jsx(AssistantConfigurationCard,{flow,language}));assert.match(html,/type="password"/);assert.doesNotMatch(html,/SYNTHETIC_NEW_KEY/);if(language==='en-US')assert.doesNotMatch(html,/[\u3400-\u9fff]/);
 }
});
