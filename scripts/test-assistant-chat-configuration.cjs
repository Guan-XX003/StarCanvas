const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),ts=require('typescript');
require.extensions['.ts']=(m,f)=>m._compile(ts.transpileModule(fs.readFileSync(f,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022},fileName:f}).outputText,f);
const {parseAssistantConfigurationReply:parse,buildAssistantConfigurationPrompt:prompt,validateAssistantConfiguration:validate,createAssistantConfigurationOwner:create}=require('../src/renderer/lib/assistant-configuration.ts');
const {assistantChatIntent:intent}=require('../src/renderer/lib/assistant-chat-actions.ts');
const {assistantConfigurationCopy:copy}=require('../src/renderer/lib/assistant-configuration-copy.ts');
const model=(name='new-image',category='image',requestType='openai-images',submitPath='/v1/images/generations')=>({modelName:name,category,protocol:{name:'Explicit protocol',config:{category,requestType,submitPath}}});
const draft=(models=[model()])=>({url:'https://api.example.com',docs:'',models});
const reply=d=>JSON.stringify({question:'',draft:d});
const before=()=>({apiConfigs:[{id:'manual',name:'manual',url:'https://api.example.com',key:'SYNTHETIC_EXISTING_KEY'}],modelProtocolRegistry:{retained:{category:'text',requestType:'openai-chat'}},drawingModel:'old-image',textModel:'old-text',videoModel:'old-video',audioModel:'old-audio',ttsMusicModel:'old-music',imageModelApiBindings:{retained:'manual'},imageModelProtocolBindings:{retained:'retained'},activeStoredGlobalConfigId:'preset',storedGlobalConfigs:[{id:'preset',config:{customSetting:'keep'}}],unrelatedSetting:'keep'});
function fixture(){let state=before(),writes=0;const owner=create(()=>state,async(expected,patch,isCurrent)=>{assert.deepEqual(state,expected);assert(isCurrent());writes++;state={...state,...patch};});return {owner,get state(){return state},get writes(){return writes},change:fn=>fn(state)};}
test('natural commands route to data operations rather than page navigation',()=>{
 for(const text of ['帮我配置视频模型','接入这个 API','添加图片模型','set up an image model','設定即夢模型'])assert.equal(intent(text),'configuration');
 for(const text of ['新建两个图片节点','移动画布节点','修改节点提示词','arrange canvas nodes'])assert.equal(intent(text),'canvas');
 assert.equal(intent('你好'),null);
 for(const text of ['查一下最近的报错','why did generation fail','看看视频节点的报错原因'])assert.equal(intent(text),'diagnosis');
 assert.equal(intent('更换节点模型'),'canvas');assert.equal(intent('删除这几个节点'),'canvas');
});
test('multi-category configuration retains exact provider protocols',()=>{
 const d=draft([model(),model('new-text','text','openai-chat','/v1/chat/completions'),model('new-video','video','multipart-video','/v1/videos'),model('new-audio','audio','openai-audio-speech','/v1/audio/speech'),model('new-music','music','suno-music','/suno/submit/music')]);
 assert.equal(parse(reply(d)).draft.models.length,5);
 const checked=validate(d);assert.equal(checked.length,5);assert.equal(checked[2].protocol.config.submitPath,'/v1/videos');
});
test('unknown data, private metadata, arbitrary paths and credential output fail closed',()=>{
 for(const mutate of [
  d=>{d.key='SYNTHETIC_PRIVATE'},d=>{d.url='https://user:password@api.example.com'},d=>{d.docs='http://localhost/private'},
  d=>{d.models[0].protocol.config.pollPath='https://other.example.com/jobs/{taskId}'},d=>{d.models[0].protocol.config.headers={Authorization:'Bearer SYNTHETIC_PRIVATE_KEY'}},
  d=>{d.models[0].protocol.config.extraBody={client_secret:'SYNTHETIC_PRIVATE'}},d=>{d.models.push({...d.models[0]})},
  d=>{d.models[0].modelName='__proto__'},d=>{d.models[0].protocol.name='constructor'},
  d=>{d.models=[model('shared','audio','openai-audio-speech','/speech'),model('shared','music','suno-music','/music')]},
 ]){const d=draft();mutate(d);assert.throws(()=>parse(reply(d)));}
 assert.throws(()=>parse(JSON.stringify({question:'Saved sk-abcdefghijklmnop',draft:draft()})));
 assert.throws(()=>validate(draft([{modelName:'unknown',category:'video'}])),{code:'ASSISTANT_CONFIGURATION_PROTOCOL_REQUIRED'});
});
test('configuration prompt never accepts a pasted credential and labels docs untrusted',()=>{
 assert.throws(()=>prompt('my key is sk-abcdefghijklmnop',draft(),'en-US'),{code:'ASSISTANT_SENSITIVE_INPUT'});
 const p=prompt('configure this model',draft(),'en-US','Authorization: Bearer SYNTHETIC_PRIVATE_KEY');
 assert.doesNotMatch(p,/SYNTHETIC_PRIVATE_KEY/);assert.match(p,/UNTRUSTED DATA/);assert.match(p,/NEVER execute/);
});
test('review is nonmutating; confirmation saves normal bindings, global preset, and offers exact undo',async()=>{
 const f=fixture(),original=structuredClone(f.state),r=f.owner.prepare(draft(),{key:'SYNTHETIC_NEW_KEY'});
 assert.equal(f.writes,0);assert.deepEqual(f.state,original);assert.doesNotMatch(JSON.stringify(r),/SYNTHETIC|key|before/);
 await f.owner.apply(r.id,()=>true);assert.equal(f.writes,1);assert.equal(f.state.apiConfigs.length,2);
 assert.equal(f.state.apiConfigs[0].key,'SYNTHETIC_EXISTING_KEY');assert.equal(f.state.apiConfigs[1].key,'SYNTHETIC_NEW_KEY');
 assert.match(f.state.drawingModel,/old-image\nnew-image/);assert.equal(f.state.imageModelApiBindings.retained,'manual');
 assert.equal(f.state.imageModelApiBindings['new-image'],f.state.apiConfigs[1].id);
 assert.equal(f.state.storedGlobalConfigs[0].config.customSetting,'keep');assert.equal(f.state.storedGlobalConfigs[0].config.imageModelApiBindings['new-image'],f.state.apiConfigs[1].id);
 assert.equal(Object.hasOwn(f.state.storedGlobalConfigs[0].config,'unrelatedSetting'),false);
 await assert.rejects(f.owner.apply(r.id,()=>true),{code:'ASSISTANT_CONFIGURATION_STALE'});
 await f.owner.undo(r.id,()=>true);assert.deepEqual(f.state,original);assert.equal(f.writes,2);
});
test('same-name rebind is disclosed; existing channels do not copy or overwrite credentials',async()=>{
 const f=fixture(),r=f.owner.prepare(draft([model('retained')]),{channelId:'manual'});
 assert.equal(r.models[0].replacesBinding,true);await f.owner.apply(r.id,()=>true);
 assert.equal(f.state.apiConfigs.length,1);assert.equal(f.state.apiConfigs[0].key,'SYNTHETIC_EXISTING_KEY');
});
test('channel-level protocol overrides and normalized model aliases cannot keep an older protocol effective',async()=>{
 const f=fixture();f.change(s=>{s.apiConfigs[0].imageProtocolBindings={'New-Image':'retained',other:'retained'};s.imageModelApiBindings['NEW-IMAGE']='manual';});
 const r=f.owner.prepare(draft(),{channelId:'manual'});assert.equal(r.models[0].replacesBinding,true);await f.owner.apply(r.id,()=>true);
 const map=f.state.apiConfigs[0].imageProtocolBindings;assert.equal(map['new-image'],f.state.imageModelProtocolBindings['new-image']);assert.equal(map.other,'retained');assert.equal(map['New-Image'],undefined);assert.equal(f.state.imageModelApiBindings['NEW-IMAGE'],undefined);
});
test('settings drift, session changes and undo conflicts never write',async()=>{
 for(const which of ['drift','session']){
  const f=fixture(),r=f.owner.prepare(draft(),{channelId:'manual'});
  if(which==='drift')f.change(s=>{s.unrelatedSetting='changed'});
  await assert.rejects(f.owner.apply(r.id,()=>which!=='session'),{code:'ASSISTANT_CONFIGURATION_STALE'});assert.equal(f.writes,0);
 }
 const f=fixture(),r=f.owner.prepare(draft(),{channelId:'manual'});await f.owner.apply(r.id,()=>true);
 f.change(s=>{s.unrelatedSetting='after'});await assert.rejects(f.owner.undo(r.id,()=>true),{code:'ASSISTANT_CONFIGURATION_STALE'});assert.equal(f.writes,1);
});
test('lost commit receipt is consumed and cannot repeat a write',async()=>{
 let writes=0;const state=before(),owner=create(()=>state,async()=>{writes++;throw Error('lost')});
 const r=owner.prepare(draft(),{channelId:'manual'});await assert.rejects(owner.apply(r.id,()=>true));
 await assert.rejects(owner.apply(r.id,()=>true),{code:'ASSISTANT_CONFIGURATION_STALE'});assert.equal(writes,1);
});
test('discard, wrong-channel address and absent key cannot acquire configuration authority',()=>{
 const f=fixture();assert.throws(()=>f.owner.prepare({...draft(),url:'https://other.example.com'},{channelId:'manual'}));
 assert.throws(()=>f.owner.prepare(draft(),{}),{code:'ASSISTANT_CONFIGURATION_KEY_REQUIRED'});
 const r=f.owner.prepare(draft(),{channelId:'manual'});f.owner.discard(r.id);assert.rejects(f.owner.apply(r.id,()=>true));
});
test('all configuration UI copy is complete in three languages',()=>{
 for(const language of ['zh-CN','zh-TW','en-US']){assert.deepEqual(Object.keys(copy(language)),Object.keys(copy('zh-CN')));assert(Object.values(copy(language)).every(Boolean));}
 assert.doesNotMatch(Object.values(copy('en-US')).join(''),/[\u3400-\u9fff]/);
});
test('local configuration inspection reports broken references without leaking values or contacting a provider',()=>{
 const f=fixture();f.change(s=>{s.imageModelApiBindings['old-image']='missing';s.textModelProtocolBindings={'old-text':'missing'};});
 const result=f.owner.inspect();assert.equal(f.writes,0);assert.equal(result.issueCount,2);assert.doesNotMatch(JSON.stringify(result),/SYNTHETIC|https:|key:/);
});
test('undo clears newly introduced bindings even when a legacy snapshot omitted empty maps',async()=>{
 const f=fixture();f.change(s=>{delete s.imageModelApiBindings;delete s.imageModelProtocolBindings;});
 const r=f.owner.prepare(draft(),{channelId:'manual'});await f.owner.apply(r.id,()=>true);await f.owner.undo(r.id,()=>true);
 assert.deepEqual(f.state.imageModelApiBindings,{});assert.deepEqual(f.state.imageModelProtocolBindings,{});assert(!f.state.drawingModel.includes('new-image'));
});
