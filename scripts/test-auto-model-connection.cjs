const assert = require("node:assert/strict");
const { test } = require("node:test");
const fs = require("node:fs");
const ts = require("typescript");
require.extensions[".ts"] = (module, filename) => module._compile(
  ts.transpileModule(fs.readFileSync(filename, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    fileName: filename,
  }).outputText, filename);

const { autoConnectModels, connectionBase } = require("../src/renderer/lib/auto-model-connection.ts");
const { modelsForAudioTask } = require("../src/renderer/lib/audio-model-routing.ts");
const { resolveMediaModelContract } = require("../src/renderer/lib/media-model-contract.ts");
const { canvasGenerationApiPresence } = require("../src/renderer/lib/canvas-generation-preflight.ts");
const { listJixinTemplateModels } = require("../src/renderer/lib/model-connections.ts");
const address = "https://catalog.example.invalid/proxy/v1/chat/completions";
const key = "SYNTHETIC_FIXTURE_ONLY";
function setup(settings = {}) {
  const abort = new AbortController();
  const state = { settings, count:0, version:0, saving:0, editable:true, abort };
  const writer = {
    configurationSnapshot: () => structuredClone(state.settings),
    configurationRevision: () => state.version,
    async commitConfigurationPatch(expected, patch, current, publish) {
      assert.deepEqual(expected, state.settings);
      assert.equal(current(), true);
      state.count++;
      publish(patch);
    },
  };
  state.run = (read, url=address) => autoConnectModels(writer, {address:url,key,signal:abort.signal,saving:()=>state.saving++},
    () => state.editable, patch => state.settings = {...state.settings,...patch}, read);
  return state;
}
const page = data => async () => ({status:200,body:{data}});

test("two fields configure canvas routes across pages and distinguish both audio tasks", async () => {
  const s = setup();
  let reads=0;
  const result = await s.run(async (url, auth, provided, signal) => {
    assert.equal(auth,"bearer"); assert.equal(provided,key); assert.equal(signal,s.abort.signal);
    assert.equal(url,"https://catalog.example.invalid/proxy/v1/models"+(reads?"?cursor=2":""));
    return {status:200,body:reads++ ? {data:["gpt-4o-mini","tts-1","whisper-1","suno_music","unrecognized"]} :
      {data:["gpt-4o-mini","gpt-image-1","sora-2"],next_cursor:"2"}};
  });
  assert.deepEqual([reads, s.count, s.saving, result.added],[2,1,1,6]);
  assert.deepEqual(result.pending,["unrecognized"]);
  assert.ok(!JSON.stringify(result).includes(key));
  const cfg = s.settings;
  for (const [type, category, selectedModel] of [
    ["textNode","text","gpt-4o-mini"],["promptNode","image","gpt-image-1"],["videoNode","video","sora-2"]]) {
    assert.equal(canvasGenerationApiPresence({type,data:{...cfg,selectedModel}},{}),"present");
    if(category==="text") continue;
    const route = resolveMediaModelContract({category, model:selectedModel, apiConfigs:cfg.apiConfigs,
      apiBindings:cfg[category+"ModelApiBindings"],protocolBindings:cfg[category+"ModelProtocolBindings"],registry:cfg.modelProtocolRegistry});
    assert.equal(route.apiConfig.key,key);
    assert.equal(route.apiConfig.url,"https://catalog.example.invalid/proxy");
    assert.equal(route.protocol.submitPath,category==="image"?"/v1/images/generations":"/v1/videos");
  }
  assert.deepEqual(modelsForAudioTask(cfg.audioModel,cfg,"speech"),["tts-1"]);
  assert.deepEqual(modelsForAudioTask(cfg.audioModel,cfg,"transcription"),["whisper-1"]);
  assert.deepEqual(modelsForAudioTask(["whisper-1","suno_music"],cfg,"speech"),[]);
  assert.deepEqual(modelsForAudioTask("legacy",{},"transcription"),["legacy"]);
  assert.equal(cfg.audioModelApiBindings.suno_music,cfg.apiConfigs[0].id);
});

test("only locally supported paths and unambiguous catalog evidence are applied", async () => {
  const s=setup();
  const receipt=await s.run(page([
    {id:"private-camera",supported_endpoints:["/v1/images/generations"],submitPath:"https://other.invalid/"},
    {id:"private-chat",supported_endpoints:["/v1/responses"]},
    {id:"gpt-4o",supported_endpoints:["/v1/images/generations"]},
    {id:"sora-2",supported_endpoints:["https://other.invalid/"]},
    {id:"ambiguous",endpoints:["chat","tts"]},"text-embedding-3-small",
    {id:"mixed",endpoints:["chat"]},{id:"mixed",endpoints:["tts"]}]));
  assert.deepEqual(receipt.groups,{image:["private-camera"],text:["private-chat"]});
  assert.equal(receipt.pending.length,5);
  assert.ok(!JSON.stringify(s.settings).includes("other.invalid"));
});

test("rescan preserves manual bindings and existing profiles, without duplicating channels",async()=>{
  const existing = {id:"existing",key,url:connectionBase(address),name:"manual"};
  const s=setup({apiConfigs:[existing],textModel:"gpt-4o",textModelApiBindings:{"gpt-4o":"manual"},
    textModelProtocolBindings:{"gpt-4o":"local"},activeStoredGlobalConfigId:"a",
    storedGlobalConfigs:[{id:"a",config:{keep:true}},{id:"b",config:{}}]});
  const read=page(["gpt-4o","deepseek-chat"]);
  assert.equal((await s.run(read)).added,1);
  assert.equal((await s.run(read)).added,0);
  assert.equal(s.count,1);
  assert.deepEqual(s.settings.apiConfigs,[existing]);
  assert.deepEqual(s.settings.textModelApiBindings,{"gpt-4o":"manual","deepseek-chat":"existing"});
  assert.equal(s.settings.storedGlobalConfigs[0].config.textModel,"gpt-4o\ndeepseek-chat");
  assert.equal(s.settings.storedGlobalConfigs[0].config.keep,true);
  assert.deepEqual(s.settings.storedGlobalConfigs[1].config,{});
});

test("exact provider matches use local presets only for returned IDs",async()=>{
  const s=setup(), row=listJixinTemplateModels().find(m=>m.category==="image");
  const r=await s.run(page([row.name]),"https://jixing.guancn.uk/v1");
  assert.equal(r.added,1);
  assert.equal(s.settings.imageModelProtocolBindings[row.name],row.protocol);
  assert.equal(s.settings.textModel,undefined);
});

test("invalid addresses, rejected keys, incomplete scans, drift, and cancellation do not write",async()=>{
  for(const url of ["http://bad.invalid","https://bad.invalid?key=1","https://u:p@bad.invalid","https://bad.invalid/#x"]) {
    await assert.rejects(setup().run(()=>assert.fail("unexpected read"),url),/INVALID_ADDRESS/);
  }
  for(const reason of ["abort","change","managed","auth","redirect","echo"]) {
    const s=setup();
    await assert.rejects(s.run(async()=>{
      if(reason==="abort")s.abort.abort();
      if(reason==="change")s.version++;
      if(reason==="managed")s.editable=false;
      if(reason==="auth")return {status:401};
      return {status:200,body:{data:["gpt-4o",reason==="echo"?key:"whisper-1"],next:reason==="redirect"?"https://other.invalid/v1/models":null}};
    }));
    assert.equal(s.count+s.saving,0);
  }
});

test("unsupported display names cannot break a mixed catalog or appear in receipts",async()=>{
  const s=setup();
  const r=await s.run(page(["gpt-4o","Bad name","https://other.invalid"]));
  assert.equal(r.added,1);
  assert.equal(r.unsupported,2);
  assert.equal(s.settings.textModel,"gpt-4o");
  assert.doesNotMatch(JSON.stringify(r),/Bad name|other.invalid/);
});

test("openai-video in the relay catalog resolves like its local /v1/videos route",async()=>{
  const s=setup(), model="qa-relay-movie-720p";
  const r=await s.run(page([
    {id:model,supported_endpoint_types:["openai","openai-video"],submitPath:"https://other.invalid/"},
    {id:"qa-photo",supported_endpoint_types:["image-generation","openai-video"]},
    {id:"qa-no-type",supported_endpoint_types:["openai"]},
    {id:"gpt-4o",supported_endpoint_types:["openai-video"]},
  ]),"https://jixing.guancn.uk/v1");
  assert.deepEqual(r.groups,{video:[model]});
  assert.deepEqual(r.pending,["qa-photo","qa-no-type","gpt-4o"]);
  const cfg=s.settings;
  const route=resolveMediaModelContract({category:"video",model,apiConfigs:cfg.apiConfigs,
    apiBindings:cfg.videoModelApiBindings,protocolBindings:cfg.videoModelProtocolBindings,registry:cfg.modelProtocolRegistry});
  assert.equal(route.apiConfig.url,"https://jixing.guancn.uk");
  assert.equal(route.protocol.submitPath,"/v1/videos");
  assert.equal(route.protocol.pollPath,"/v1/videos/{taskId}");
  assert.ok(!JSON.stringify(cfg).includes("other.invalid"));
});

test("Jixin Grok sends the selected portrait tier and seconds without a landscape default", async () => {
  const {normalizeVideoRequestProfile,createVideoParameterContext}=require("../src/renderer/lib/video-request-parameters.ts");
  const {createVideoBaseRequest,finalizeVideoJsonRequest}=require("../src/renderer/lib/video-request-body.ts");
  const s=setup(),model="grok-imagine-video",baseUrl="https://jixing.guancn.uk";
  const read=page([{id:model,supported_endpoint_types:["openai","openai-video"]}]);
  await s.run(read,baseUrl+"/v1");
  const cfg=s.settings, protocol=cfg.modelProtocolRegistry[cfg.videoModelProtocolBindings[model]];
  assert.deepEqual(protocol.parameterOptions.qualities,["720P","480P"]);
  assert.deepEqual(protocol.parameterOptions.aspectRatios,["16:9","9:16","1:1","4:3","3:4","2:3","3:2"]);
  assert.deepEqual(protocol.parameterOptions.durations,Array.from({length:15},(_,i)=>String(i+1)));
  assert.equal(protocol.mediaConditioningSupported,false);
  const profile=normalizeVideoRequestProfile(protocol,{modelName:model,apiUrl:baseUrl,category:"video"});
  // Exercise the adapter only. No generation, billing or polling.
  for(const aspectRatio of protocol.parameterOptions.aspectRatios)
  for(const resolution of protocol.parameterOptions.qualities)
  for(const duration of protocol.parameterOptions.durations){
    const context=createVideoParameterContext({profile,modelName:model,baseUrl,resolution,duration,aspectRatio});
    const req=createVideoBaseRequest({model,prompt:"cup",profile,context,requestType:profile.requestType});
    const body=finalizeVideoJsonRequest(req.body,{model,profile,context});
    assert.deepEqual(body,{model,prompt:"cup",resolution:resolution.toLowerCase(),seconds:Number(duration),aspect_ratio:aspectRatio});
  }
  const other=setup();
  await other.run(read);
  assert.notEqual(other.settings.videoModelProtocolBindings[model],cfg.videoModelProtocolBindings[model]);
});

test("Jimeng and regular videos have disjoint pickers and share the exact channel bindings", async()=>{
  const {isSeedanceVideo,splitVideoModels,videoNodeMismatch}=require("../src/renderer/lib/video-model-routing.ts");
  const {listConfiguredModels}=require("../src/renderer/lib/model-connections.ts");
  const sd=["cc-sd2-mini-720","ch0107-sd-2.5-720p","cc-sd2.6-4k","1311-seedance-2-5-720p","vendor/SD2.6","doubao-seedance-2-0-260128"];
  const normal=["cc-muse2","muse-video","zyg-muse-video-fl","zyg-muse-video-v2","cc-kling-4.5-480","grok-imagine-video"];
  const rows=[...sd,...normal].map(id=>({id,supported_endpoint_types:["openai","openai-video"]}));
  const s=setup(),r=await s.run(page(rows),"https://jixing.guancn.uk/v1");
  assert.deepEqual(r.groups,{jimeng:sd,video:normal});
  assert.equal(s.settings.seedanceModel,sd.join("\n"));
  assert.equal(s.settings.videoModel,normal.join("\n"));
  for(const model of listConfiguredModels(s.settings)){
    assert.equal(model.category,sd.includes(model.name)?"jimeng":"video");
    assert.equal(model.channelName,"jixing.guancn.uk");
    assert.equal(s.settings.videoModelApiBindings[model.name],s.settings.apiConfigs[0].id);
    assert.ok(videoNodeMismatch(model.category==="jimeng"?"videoNode":"seedanceNode",model.name));
  }
  assert.equal((await s.run(page(rows),"https://jixing.guancn.uk/v1")).added,0);
  assert.deepEqual(splitVideoModels("cc-sd2.6-720\nmuse-video","cc-muse2\nCC-SD2.6-720"),
    {seedanceModel:"CC-SD2.6-720",videoModel:"muse-video\ncc-muse2"});
  for(const id of ["sdxl","stable-diffusion","seedream-4","mysd2.6","cc-muse2","sd20"])assert.equal(isSeedanceVideo(id),false);
});

test("bare SD and Muse identifiers are usable without forcing incompatible metadata",async()=>{
  const s=setup();
  const r=await s.run(page(["SD2.0","seedance-2-5","cc-sd2.6-flash-720","muse-video",{id:"sd2.5",category:"image"}]));
  assert.deepEqual(r.groups,{jimeng:["SD2.0","seedance-2-5","cc-sd2.6-flash-720"],video:["muse-video"]});
  assert.deepEqual(r.pending,["sd2.5"]);
});

test("different providers can advertise different controls for the same model, without changing node family",async()=>{
  const id="vendor/SD2.6", a=setup(),b=setup();
  await a.run(page([{id,supported_endpoints:["/v1/videos"],parameters:{duration:[5,10],resolution:["720p","1080p"],ratio:["9:16","16:9"]}}]));
  await b.run(page([{id,supported_endpoint_types:["multipart-video"],supported_parameters:["size","seconds"]}]),"https://other.example.invalid/v1");
  const profiles=[a,b].map(({settings})=>{
    assert.equal(settings.seedanceModel,id);
    assert.equal(settings.videoModel,undefined);
    return settings.modelProtocolRegistry[settings.videoModelProtocolBindings[id]];
  });
  assert.equal(profiles[0].fieldMapping.aspectRatio,"ratio");
  assert.deepEqual(profiles[0].parameterOptions.durations,["5","10"]);
  assert.equal(profiles[1].parameterMode,"exact-resolution");
  assert.equal(profiles[1].fieldMapping.resolution,"size");
  assert.deepEqual(profiles.map(p=>p.requestType),["json-video","multipart-video"]);
});

test("opaque IDs use known task / schema hints, conflicts never supply fields or targets", async()=>{
  const s=setup();
  const r=await s.run(page([
    {id:"writer",pipeline_tag:"text-generation"}, {id:"read",task:"text-to-speech"},
    {id:"listen",task:"speech-to-text"}, {id:"music",request_type:"suno-music"},
    {id:"photo",task:"text-to-image",supported_parameters:["image_size","ratio","num_images"]},
    {id:"clip",category:"video",supported_endpoint_types:["openai"]},
    {id:"vendor/seedance-2",endpoints:["seedance-json"]},
    {id:"muse-video",endpoints:["json-video"],supported_parameters:["ratio","aspect_ratio","seconds","resolution"]},
    {id:"dubious",endpoints:["json-video","multipart-video"]},
    {id:"dup",endpoints:["json-video"]},{id:"dup",endpoints:["multipart-video"]},
    {id:"invalid",endpoints:["json-video"],parameters:{resolution:["https://bad.invalid/"],duration:[4],ratio:["9:16"]}},
    {id:"unknown",endpoints:["https://bad.invalid/"]}]));
  assert.deepEqual(r.groups,{text:["writer"],image:["photo"],audio:["read","listen"],music:["music"],video:["clip"],jimeng:["vendor/seedance-2"]});
  assert.deepEqual(r.pending,["muse-video","dubious","dup","invalid","unknown"]);
  const cfg=s.settings,photo=cfg.modelProtocolRegistry[cfg.imageModelProtocolBindings.photo];
  assert.equal(photo.fieldMapping.size,"image_size");assert.equal(photo.fieldMapping.aspectRatio,"ratio");
  assert.equal(photo.fieldMapping.count,"num_images");
  assert.equal(cfg.modelProtocolRegistry[cfg.videoModelProtocolBindings["vendor/seedance-2"]].requestType,"seedance-json");
  assert.doesNotMatch(JSON.stringify(cfg),/bad.invalid/);
  assert.deepEqual(modelsForAudioTask(cfg.audioModel,cfg,"speech"),["read"]);
  assert.deepEqual(modelsForAudioTask(cfg.audioModel,cfg,"transcription"),["listen"]);
});

test("a second channel keeps its own media protocol without replacing the first or duplicating picker entries",async()=>{
  const s=setup(), video="vendor/muse-video",image="gpt-image-1";
  await s.run(page([{id:video,endpoints:["multipart-video"]},image]));
  const first=s.settings.apiConfigs[0], firstLabel=s.settings.videoModelProtocolBindings[video];
  const secondURL="https://second.example.invalid";
  const second=page([{id:video,supported_endpoint_types:["openai-video"],request_type:"json-video",
      supported_parameters:["duration","resolution","ratio"]},
    {id:image,endpoints:["image-generation"],supported_parameters:["image_size","aspect_ratio"]}]);
  assert.equal((await s.run(second,secondURL)).added,2);
  assert.equal((await s.run(second,secondURL)).added,0);
  const cfg=s.settings;
  assert.equal(cfg.apiConfigs.length,2);
  assert.equal(cfg.videoModel,video);
  assert.equal(cfg.drawingModel,image);
  assert.equal(cfg.videoModelApiBindings[video],first.id);
  assert.equal(cfg.videoModelProtocolBindings[video],firstLabel);
  for(const category of ["video","image"]){
    const model=category==="video"?video:image;
    const route=selectedApiConfigId=>resolveMediaModelContract({category,model,apiConfigs:cfg.apiConfigs,
      apiBindings:cfg[category+"ModelApiBindings"],protocolBindings:cfg[category+"ModelProtocolBindings"],registry:cfg.modelProtocolRegistry,selectedApiConfigId});
    assert.equal(route().apiConfig.id,first.id);
    const secondRoute=route(cfg.apiConfigs[1].id);
    assert.equal(secondRoute.apiConfig.url,secondURL);
    assert.equal(secondRoute.protocol.fieldMapping.aspectRatio,category==="video"?"ratio":"aspect_ratio");
    assert.equal(route().protocol.fieldMapping.aspectRatio,"");
  }
});

test("node categories follow explicit outputs and native declarations even with opaque model names",async()=>{
  const s=setup(),r=await s.run(page([
    {id:"describer",input_modalities:["image"],architecture:{output_modalities:["text"]}},
    {id:"native-photo",endpoints:["/v1beta/models/{model}:generateContent"],output_modalities:["image"]},
    {id:"native-chat",request_type:"gemini-generate-content",category:"text"},
    {id:"channel/SD2.5",endpoints:["/api/v3/contents/generations/tasks"],content_type:"application/json"},
    {id:"multimodal",request_type:"gemini-generate-content",output_modalities:["text","image"]},
    {id:"unresolved",input_modalities:["video"]},
  ]));
  assert.deepEqual(r.groups,{text:["describer","native-chat"],image:["native-photo"],jimeng:["channel/SD2.5"]});
  assert.deepEqual(r.pending,["multimodal","unresolved"]);
  for (const [type,name] of [["text","native-chat"],["image","native-photo"]]) {
    const profile=s.settings.modelProtocolRegistry[s.settings[type+"ModelProtocolBindings"][name]];
    assert.equal(profile.requestType,"gemini-generate-content");
    assert.equal(profile.category,type);
  }
});

test("literal catalog IDs stay in their output category, including queued pictures and skipped aliases", async()=>{
  const s=setup();
  const r=await s.run(page(["jx-az-gpt-5.2","claude-haiku-5-5[1m]","claude-haiku-5.5[1m]",
    {id:"zyg-gemini-nano-banana-3",supported_endpoint_types:["openai","openai-video"]},
    {id:"gemini-3-pro-image-preview",supported_endpoint_types:["gemini"]},
    "zyg-muse-image-2.0","zyg-muse-video","cc-sd2.6-720"]),"https://jixing.guancn.uk/v1");
  assert.deepEqual(r.groups,{text:["jx-az-gpt-5.2","claude-haiku-5-5[1m]"],image:["zyg-gemini-nano-banana-3","gemini-3-pro-image-preview","zyg-muse-image-2.0"],video:["zyg-muse-video"],jimeng:["cc-sd2.6-720"]});
  assert.deepEqual(r.skippedGroups,{text:["claude-haiku-5.5[1m]"]});
  const id="zyg-gemini-nano-banana-3";
  assert.equal(s.settings.modelProtocolRegistry[s.settings.imageModelProtocolBindings[id]].queuedImage,true);
  const other=await setup().run(page([{id,supported_endpoint_types:["openai-video"]}]));
  assert.deepEqual(other.pending,[id]);
});
test("queued image queries reject foreign task paths and stop on cancellation or video output",async()=>{
  const {pollQueuedImage}=require("../src/renderer/lib/queued-image.ts");
  const c=new AbortController(); let reads=0;
  const opts={base:"https://fixture.invalid",signal:c.signal,seconds:5,read:async()=>{reads++;return Response.json({status:"completed",url:"https://fixture.invalid/movie.mp4"})}};
  await assert.rejects(pollQueuedImage({...opts,id:"../other"}),/编号/);
  assert.equal(reads,0);
  await assert.rejects(pollQueuedImage({...opts,id:"t1"}),/图片/);
  c.abort();
  await assert.rejects(pollQueuedImage({...opts,id:"t2"}),{name:"AbortError"});
  assert.equal(reads,1);
});

test("empty installation discovers unseen IDs on an unrelated host, with no user choices",async()=>{
  const ids=Array.from({length:9},()=>crypto.randomUUID());
  const rows=[
    {id:ids[0],input_modalities:["image"],output_modalities:["text"]},
    {id:ids[1],supported_endpoint_types:["openai"],capabilities:{"text-to-image":true}},
    {id:ids[2],pipeline_tag:"text-to-video"},
    {id:ids[3],task:"automatic-speech-recognition",input_modalities:["audio"],output_modalities:["text"]},
    {id:ids[4],capabilities:["text-to-speech"],output_modalities:["audio"]},
    {id:ids[5],task:"text-to-music",output_modalities:["audio"]},
    {id:ids[6],input_modalities:["audio"],output_modalities:["text"]},
    {id:ids[7],output_modalities:["image"],endpoints:["video"]},
    {id:ids[8]}, "vendor/seedance-2.5","vendor/muse-video","claude-haiku-5.5","claude-haiku-5-5"
  ];
  for(const data of [rows,rows.slice().reverse()]){
    const s=setup(),r=await s.run(page(data),"https://fresh.invalid/v1");
    assert.deepEqual(Object.fromEntries(Object.entries(r.groups).map(([k,v])=>[k,v.sort()])),{
      text:[ids[0],"claude-haiku-5-5"].sort(),image:[ids[1]],video:[ids[2],"vendor/muse-video"].sort(),
      jimeng:["vendor/seedance-2.5"],audio:ids.slice(3,5).sort(), music:[ids[5]]});
    assert.deepEqual(r.pending.sort(),ids.slice(6).sort());
    assert.deepEqual(r.skippedGroups,{text:["claude-haiku-5.5"]});
    assert.equal(s.count,1);
  }
});
