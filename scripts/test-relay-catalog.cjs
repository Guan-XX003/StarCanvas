const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),ts=require('typescript');
require.extensions['.ts']=(m,f)=>m._compile(ts.transpileModule(fs.readFileSync(f,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022},fileName:f}).outputText,f);
const {scanRelayCatalog,matchRelayEvidence,buildRelayImport,resolveRelaySelection,relaySelectionKey,validateRelayCandidate}=require('../src/renderer/lib/relay-catalog.ts');
const {loadRelayDocumentation,parseRelayDocumentation,parseRelayAnalysis}=require('../src/renderer/lib/relay-doc-contracts.ts');
const {createAssistantConfigurationOwner}=require('../src/renderer/lib/assistant-configuration.ts');
const {submitSunoMusic,pollSunoTask}=require('../src/renderer/lib/suno-music-api.ts');
const {relayRunReceipt,relayVerificationKey,readRelayVerification,publishRelayVerification}=require('../src/renderer/lib/relay-verification.ts');
const base='https://relay-a.invalid',key='sk-fixture-instance-A-123456789',second='https://relay-b.invalid';
const textProtocol={category:'text',requestType:'openai-chat',submitPath:'/v1/chat/completions'};
const jsonVideo={category:'video',requestType:'json-video',submitPath:'/clips/create',pollPath:'/clips/status/{taskId}',responseMapping:{taskId:['job.id'],status:['job.state'],video:['job.url']}};
const music={category:'music',requestType:'suno-music',submitPath:'/songs',pollPath:'/songs/{taskId}',responseMapping:{taskId:['job.id'],status:['job.state'],audio:['job.audio']}};
const models=Array.from({length:56},(_,i)=>'model-'+i),routes=models.map(model=>({model,capability:'text',protocol:textProtocol}));
const initial=()=>({apiConfigs:[{id:'manual',url:'https://manual.invalid',key:'manual-key'}],textModel:'model-0',textModelApiBindings:{'model-0':'manual'},modelProtocolRegistry:{}});

test('all pages retained, including exact case and aliases, and no generation request',async()=>{
  const visited=[];
  const result=await scanRelayCatalog({base,read:async(url,auth)=>{
    visited.push([url,auth]);
    return visited.length===1?{status:200,body:{models:models.slice(0,33),next:'/v1/models?cursor=second'}}:{status:200,body:{data:[...models.slice(33),'Model-0'].map(id=>({id}))}};
  }});
  assert.equal(result.models.length,57);
  assert.deepEqual(visited,[[base+'/v1/models','bearer'],[base+'/v1/models?cursor=second','bearer']]);
});
test('partial, hostile next URL, malformed data and auth failure never look like full catalogs',async()=>{
  for(const next of ['https://other.invalid/api',base+'/v1/models?access_token=private',base+'/v1/models']){
    let calls=0;
    await assert.rejects(scanRelayCatalog({base,read:async()=>{calls++;return {status:200,body:{data:[{id:'one'}],next}};}}));
    assert.equal(calls,1);
  }
  await assert.rejects(scanRelayCatalog({base,read:async url=>url.includes('page=2')?{status:503}:{status:200,body:{data:['one'],next:'?page=2'}}}),{code:'RELAY_CATALOG_INCOMPLETE'});
  await assert.rejects(scanRelayCatalog({base,read:async()=>({status:401})}),{code:'RELAY_CATALOG_AUTH'});
  assert.deepEqual(await scanRelayCatalog({base,read:async()=>({status:404})}),{models:[],source:'unavailable'});
});
test('OpenAPI reads explicit IDs, local refs and documented catalog metadata; absent protocol remains pending',()=>{
  const doc=JSON.stringify({openapi:'3.0.0','x-starcanvas-relay':{catalogPath:'/custom/models',catalogAuth:'x-api-key',models:[{id:'video-01',capabilities:[{capability:'text-video',protocol:jsonVideo},{capability:'image-video',protocol:{...jsonVideo,fieldMapping:{referenceImage:'image_url'}}}]}]},
    components:{schemas:{ChatModel:{type:'string',enum:['Text.Exact','text.exact']}}},
    paths:{'/v1/chat/completions':{post:{requestBody:{content:{'application/json':{schema:{properties:{model:{$ref:'#/components/schemas/ChatModel'}}}}}}}}}});
  const parsed=parseRelayDocumentation(doc),matched=matchRelayEvidence([...parsed.models,'unknown'],parsed.evidence,base);
  assert.equal(parsed.endpoint,'/custom/models');assert.equal(parsed.auth,'x-api-key');
  assert.equal(matched.candidates.length,4);assert.deepEqual(matched.pending,['unknown']);
  assert.equal(validateRelayCandidate({model:'video',capability:'text-video',protocol:{...jsonVideo,pollPath:'https://other.invalid/{taskId}'}},base),false);
  assert.equal(validateRelayCandidate({model:'video',capability:'text-video',protocol:{...jsonVideo,responseMapping:{taskId:['job']}}},base),false);
  const snippet='POST /v1/chat/completions uses Text.Exact';
  assert.equal(parseRelayAnalysis(JSON.stringify({routes:[{model:'Text.Exact',capability:'text',evidence:snippet,protocol:textProtocol}]}),snippet,[]).length,1);
  assert.equal(parseRelayAnalysis(JSON.stringify({routes:[{model:'Text.Exact',capability:'text',evidence:snippet,protocol:{...textProtocol,submitPath:'/invented'}}]}),snippet,[]).length,0);
});
test('two same-name routes are distinct; imports are additive, idempotent and preserve manual defaults',()=>{
  const before=initial();
  const a=buildRelayImport(before,{base,key,newId:'a',candidates:routes,models,catalogVerified:true});
  assert.equal(a.changes.added,56);assert.equal(Object.keys(a.patch.modelProtocolRegistry).length,1);
  const configured={...before,...a.patch};
  const b=buildRelayImport(configured,{base:second,key:'second-fixture',newId:'b',candidates:routes.slice(0,1),models:[models[0]],catalogVerified:true});
  assert.equal(b.changes.added,1);
  const next={...configured,...b.patch};
  const selectA={channelId:'a',model:'model-0',capability:'text'},selectB={...selectA,channelId:'b'};
  assert.notEqual(relaySelectionKey(selectA),relaySelectionKey(selectB));
  assert.equal(resolveRelaySelection(selectA,next.apiConfigs,next.modelProtocolRegistry,['text']).config.url,base);
  assert.equal(resolveRelaySelection(selectB,next.apiConfigs,next.modelProtocolRegistry,['text']).config.url,second);
  assert.equal(resolveRelaySelection({...selectA,channelId:'deleted'},next.apiConfigs,next.modelProtocolRegistry,['text']),null);
  assert.deepEqual(next.textModelApiBindings,before.textModelApiBindings);
  const again=buildRelayImport(next,{base,key,newId:'a-new',candidates:routes.map(row=>({...row,protocol:{submitPath:textProtocol.submitPath,requestType:textProtocol.requestType,category:textProtocol.category}})),models,catalogVerified:true});
  assert.equal(again.id,'a');assert.equal(again.patch,null);assert.equal(again.changes.unchanged,56);
  const changed=buildRelayImport(next,{base,key,newId:'a-new',candidates:[{...routes[0],protocol:{...textProtocol,submitPath:'/alternate/chat'}}],models:[models[0]],catalogVerified:true});
  assert.equal(changed.patch,null);assert.equal(changed.changes.changed,1);assert.equal(changed.changes.missing,55);
  assert.deepEqual(changed.delta.changedRoutes,[{model:'model-0',capability:'text'}]);
  assert.deepEqual(changed.delta.missingRoutes.map(row=>row.model),models.slice(1));
});
test('OpenAPI YAML loads lazily and an exact completed route alone earns a success receipt',async()=>{
  const yaml=['openapi: "3.1.0"','paths:','  /v1/chat/completions:','    post:','      x-models: [my-chat]'].join('\n');
  const parsed=await loadRelayDocumentation(yaml);
  assert.equal(parsed.evidence[0]?.model,'my-chat');
  const route={model:'my-chat',capability:'text',protocol:'relay-protocol-1',available:true};
  const a=relayRunReceipt({config:{id:'a'},route}),b=relayRunReceipt({config:{id:'b'},route});
  publishRelayVerification([{...a,status:'completed'},{...b,status:'failed'},{...b,status:'completed',stoppedByUser:true}]);
  assert.equal(readRelayVerification().size,1);
  assert(readRelayVerification().has(relayVerificationKey(a.assistantRelaySelection,route.protocol)));
  assert(!readRelayVerification().has(relayVerificationKey(a.assistantRelaySelection,'other-protocol')));
  assert(!readRelayVerification().has(relayVerificationKey(b.assistantRelaySelection,route.protocol)));
  publishRelayVerification([]);
});
test('existing owner previews without writes, reads back via the writer, protects new edits and undoes the entire import',async()=>{
  let state=initial(),epoch=0,writes=0;const first=structuredClone(state);
  global.window={wanjuanDesktop:{
    proxyFetch:async payload=>{assert.equal(payload.method,'GET');assert(payload.strictRelay);assert.equal(payload.headers.Authorization,'Bearer '+key);return {status:200,bodyBase64:Buffer.from(JSON.stringify({data:models})).toString('base64')};},
    abortProxyFetch:async()=>({ok:true}),
  }};
  const owner=createAssistantConfigurationOwner(()=>state,async(expected,patch,fence)=>{assert(fence());assert.deepEqual(state,expected);state={...state,...structuredClone(patch)};writes++;epoch++;},()=>epoch);
  const document=JSON.stringify({'x-starcanvas-relay':{models:routes.map(r=>({id:r.model,capabilities:[{capability:r.capability,protocol:r.protocol}]}))}});
  const options={base,key,document,analyze:false,signal:new AbortController().signal,isCurrent:()=>true};
  try{
    const review=await owner.prepareRelayImport(options);assert.equal(review.relay.added,56);assert.equal(writes,0);assert(!JSON.stringify(review).includes(key));
    owner.discard(review.id);await assert.rejects(owner.apply(review.id,()=>true));
    const stale=await owner.prepareRelayImport(options);epoch++;await assert.rejects(owner.apply(stale.id,()=>true));assert.equal(writes,0);
    const ready=await owner.prepareRelayImport(options);await owner.apply(ready.id,()=>true);assert.equal(state.apiConfigs.length,2);
    await owner.undo(ready.id,()=>true);assert.deepEqual(state,first);assert.equal(writes,2);
  }finally{delete global.window;}
});
test('Suno uses documented submit, task ID, poll and audio result without assuming default paths',async()=>{
  const calls=[],fetch=async(url,init)=>{calls.push([url,init.method]);return new Response(JSON.stringify(init.method==='POST'?{job:{id:'song-1'}}:{job:{state:'SUCCESS',audio:'https://media.invalid/synthetic.mp3'}}));};
  const id=await submitSunoMusic(base,key,{prompt:'synthetic'},fetch,music);
  const result=await pollSunoTask(base,key,id,{fetchImpl:fetch,protocol:music,intervalMs:0});
  assert.deepEqual(calls,[[base+'/songs','POST'],[base+'/songs/song-1','GET']]);
  assert.equal(result.clips[0].audioUrl,'https://media.invalid/synthetic.mp3');
});
