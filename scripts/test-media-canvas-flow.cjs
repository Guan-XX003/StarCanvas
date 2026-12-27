#!/usr/bin/env node
// Closed-network regression for the existing canvas interaction, not provider certification.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const Module = require('node:module');
const ts = require('typescript');

for (const extension of ['.ts', '.tsx']) {
  require.extensions[extension] = (module, filename) => {
    const result = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
      fileName: filename,
    });
    module._compile(result.outputText, filename);
  };
}
const originalLoad = Module._load;
Module._load = function (name, parent, isMain) {
  if (name === 'react') return { ...originalLoad.apply(this, arguments), useCallback: (fn) => fn };
  return originalLoad.apply(this, arguments);
};

global.localStorage = { getItem: () => null, setItem() {} };
global.window = { addEventListener() {}, dispatchEvent() {}, wanjuanDesktop: {} };
global.Image = class {
  width = 1024;
  height = 1024;
  set src(value) { this.onload?.(); }
};
const { useImageGeneration } = require('../src/renderer/hooks/useImageGeneration.ts');
const { resolveMediaModelContract } = require('../src/renderer/lib/media-model-contract.ts');

const editedImage = 'data:image/png;base64,ZWRpdGVk';
const generatedImage = 'data:image/png;base64,Z2VuZXJhdGVk';
const model = 'fixture.image/v1';
const apiConfigs = [
  { id: 'relay', url: 'https://fixture-relay.invalid', key: 'fixture-relay-key', imageProtocolBindings: { [model]: 'relay-image' } },
  { id: 'official', url: 'https://fixture-official.invalid', key: 'fixture-official-key', imageProtocolBindings: { [model]: 'official-image' } },
];
const registry = {
  'relay-image': {
    category: 'image', requestType: 'openai-images', submitPath: '/relay/generate',
    fieldMapping: { referenceImage: 'reference_images', size: 'size' },
    parameterAdapter: { sizeValueMode: 'dimension' },
  },
  'official-image': {
    category: 'image', requestType: 'openai-images', submitPath: '/official/generate', editPath: '/official/edit',
    fieldMapping: { referenceImage: 'image[]', size: 'size' },
    parameterAdapter: { sizeValueMode: 'dimension' },
  },
};

async function runFlow(channel, invalidProfile = false, upstreamFailure = false) {
  const bindings = { [model]: 'relay' };
  const configs = invalidProfile ? apiConfigs.map((config) => config.id === channel
    ? { ...config, imageProtocolBindings: { [model]: 'removed-profile' } } : config) : apiConfigs;
  const data = { selectedApiConfigId: channel, selectedModel: model, aspectRatio: '1:1', imageSizeMode: 'resolution', imageResolution: '1024x1024' };
  let nodes = [
    { id: 'source', type: 'imageNode', data: {
      imageUrl: editedImage,
      projectAssetBindings: { imageUrl: { localPath: '/fixture/stale-original.png', sourceSignature: 'data:image/png;base64,b3JpZ2luYWw=', ok: true } },
    } },
    { id: 'first', type: 'imageNode', data: { ...data } },
    { id: 'downstream', type: 'imageNode', data: { ...data } },
  ];
  let edges = [
    { id: 'reference', source: 'source', target: 'first' },
    { id: 'reuse', source: 'first', target: 'downstream' },
  ];
  let tasks = [];
  const requests = [];
  const notices = [];
  const persisted = [];
  window.wanjuanDesktop.persistProjectAsset = async (asset) => {
    persisted.push(asset);
    return { ok: true, localPath: `/fixture/${asset.nodeId}.png`, value: generatedImage };
  };
  global.fetch = async (url, init = {}) => {
    const parsed = new URL(String(url));
    assert.ok(['fixture-relay.invalid', 'fixture-official.invalid'].includes(parsed.hostname), `external network forbidden: ${url}`);
    assert.equal(init.method, 'POST');
    requests.push({ url: String(url), init });
    if (upstreamFailure) return Response.json({error:{message:'rate limit SYNTHETIC_PRIVATE_PROMPT https://synthetic.invalid/private'}},{status:429});
    return Response.json({ data: [{ url: 'https://fixture-output.invalid/generated.png' }] });
  };
  const contract = resolveMediaModelContract({ category: 'image', model, apiConfigs: configs, apiBindings: bindings, selectedApiConfigId: channel, registry });
  if (!invalidProfile) assert.equal(contract.protocolName, `${channel}-image`, 'node and request share selected channel contract');
  const { generateImage } = useImageGeneration({
    propImageApiKey: 'fixture-fallback-key', propImageApiUrl: 'https://fixture-fallback.invalid', drawingModel: model,
    apiConfigs: configs, imageModelApiBindings: bindings, imageModelProtocolBindings: {}, modelProtocolRegistry: registry,
    planLimits: {}, membership: {}, showToast: (message) => notices.push(message),
    getNodes: () => nodes, getEdges: () => edges,
    setNodes: (updater) => { nodes = typeof updater === 'function' ? updater(nodes) : updater; },
    setEdges: (updater) => { edges = typeof updater === 'function' ? updater(edges) : updater; },
    updateTaskList: (updater) => { tasks = typeof updater === 'function' ? updater(tasks) : updater; },
    addGeneratedAsset() {}, abortControllersRef: { current: new Map() },
    localforageModule: { default: { setItem: async () => {} } }, projectIdRef: { current: 'fixture-project' },
    setDailyGenerationCount() {}, audioApiKey: 0, timeoutSeconds: 5,
    propTextApiUrl: 'https://fixture-forbidden-text.invalid', propTextApiKey: '', textModel: '',
  });
  await generateImage('first', 'Synthetic canvas prompt', '1024x1024', model);
  if (upstreamFailure) {
    assert.equal(tasks[0].status,'failed');assert.match(tasks[0].errorMsg,/HTTP 429/);
    assert.match(nodes.find(node=>node.id==='first').data.errorMessage,/HTTP 429/);
    for(const value of [tasks[0].errorMsg,nodes.find(node=>node.id==='first').data.errorMessage,...notices])assert.doesNotMatch(value,/SYNTHETIC_PRIVATE_PROMPT|synthetic\.invalid\/private/);
    return;
  }
  if (invalidProfile) {
    assert.equal(requests.length, 0);
    assert.equal(persisted.length, 0);
    // One local diagnostic links the failed node to the repair UI. No provider task.
    assert.equal(tasks.length, 1);
    const [failure] = tasks;
    assert.match(failure.id, /^local-image-/);
    assert.equal(failure.status, 'failed');
    assert.equal(failure.assistantLocalProblem, 'missing_protocol');
    assert.equal(failure.assistantRouteChannelId, channel);
    const node = nodes.find(item => item.id === 'first');
    assert.equal(node.data.assistantFailedTaskId, failure.id);
    assert.equal(node.data.loading, false);
    assert.equal(node.data.errorMessage, failure.errorMsg);
    assert.ok(notices.includes('图片请求协议缺失或不匹配'));
    return;
  }
  assert.equal(nodes.find((node) => node.id === 'first').data.imageUrl, generatedImage);
  await generateImage('downstream', 'Reuse the previous result', '1024x1024', model);
  assert.equal(requests.length, 2, 'one submission per node; no extra form or hidden request');
  for (const [index, request] of requests.entries()) {
    assert.equal(request.init.headers.Authorization, `Bearer fixture-${channel}-key`);
    const reference = index === 0 ? editedImage : generatedImage;
    if (channel === 'relay') {
      assert.equal(request.url, 'https://fixture-relay.invalid/relay/generate');
      const body = JSON.parse(request.init.body);
      assert.equal(body.model, model);
      assert.equal(body.size, '1024x1024');
      assert.equal(body.reference_images, reference, 'edited and generated results travel through existing canvas edges');
    } else {
      assert.equal(request.url, 'https://fixture-official.invalid/official/edit');
      assert.ok(request.init.body instanceof FormData);
      assert.equal(request.init.body.get('model'), model);
      assert.equal(request.init.body.get('size'), '1024x1024');
      assert.equal(await request.init.body.get('image[]').text(), Buffer.from(reference.split(',')[1], 'base64').toString());
    }
  }
  assert.equal(tasks.length, 2);
  assert.ok(tasks.every((task) => task.status === 'completed' && task.apiConfigId === channel));
  assert.equal(persisted.length, 2);
  assert.equal(nodes.find((node) => node.id === 'downstream').data.imageUrl, generatedImage);
  assert.ok(edges.every((edge) => edge.animated === false));
}

async function runDirectCase({ queued, modelName, baseUrl, response, expectedUrl, checkRequest, expectedImage, expectUnbound = false, execution, expectBlocked = false, aspectRatio = '1:1', imageSizeMode = 'resolution', size = '1024x1024', imageSize = '1K' }) {
  let nodes = [{ id: 'case', type: 'imageNode', data: { selectedModel: modelName, imageUrl: 'https://fixture.invalid/previous.png', aspectRatio, imageSizeMode, imageSize, imageResolution: size } }];
  let edges = [];
  const requests = [], notices = [];
  window.wanjuanDesktop.persistProjectAsset = async () => ({ ok: true, localPath: '/fixture/image.png', value: expectedImage });
  global.fetch = async (url, init = {}) => {
    requests.push({ url: String(url), init });
    if (queued && requests.length > 1) {
      assert.equal(init.method, "GET");
      assert.equal(String(url), expectedUrl+"/task1");
      return Response.json({status:"completed",url:expectedImage});
    }
    assert.equal(String(url), expectedUrl);
    if (checkRequest) checkRequest(init);
    return Response.json(response);
  };
  const { generateImage } = useImageGeneration({
    propImageApiKey: 'fixture-key', propImageApiUrl: baseUrl, drawingModel: modelName,
    apiConfigs: [], imageModelApiBindings: {}, imageModelProtocolBindings: queued ? {[modelName]:'queue'} : {}, modelProtocolRegistry: queued ? {queue:queued} : {},
    planLimits: {}, membership: {}, showToast: (text) => notices.push(text),
    getNodes: () => nodes, getEdges: () => edges,
    setNodes: (fn) => { nodes = typeof fn === 'function' ? fn(nodes) : fn; },
    setEdges: (fn) => { edges = typeof fn === 'function' ? fn(edges) : fn; },
    updateTaskList() {}, addGeneratedAsset() {}, abortControllersRef: { current: new Map() },
    localforageModule: { default: { setItem: async () => {} } }, projectIdRef: { current: 'fixture-project' },
    setDailyGenerationCount() {}, audioApiKey: 0, timeoutSeconds: 5, propTextApiUrl: '', propTextApiKey: '', textModel: '',
  });
  await generateImage('case', 'synthetic prompt', size, modelName, undefined, execution);
  if (expectBlocked) {
    assert.equal(requests.length, 0);
    assert(nodes[0].data.errorMessage);
  } else if (expectUnbound) {
    assert.equal(requests.length, 0);
    assert.equal(nodes[0].data.imageUrl, 'https://fixture.invalid/previous.png');
    assert.ok(notices.includes('图片请求协议缺失或不匹配'));
  } else {
    assert.equal(requests.length, queued ? 2 : 1, JSON.stringify(notices));
    assert.equal(nodes[0].data.imageUrl, queued ? 'file:///fixture/image.png' : expectedImage);
  }
  return { requests, nodes, notices };
}

async function main() {
  const {queuedImageProtocol}=require("../src/renderer/lib/queued-image.ts");
  for (const [modelName, fields] of [
    ["zyg-gemini-nano-banana-3",{image_size:"2K"}],
    ["zyg-muse-image-2.0",{resolution:"2K"}],
    ["zyg-nano_banana_2-2K",{aspect_ratio:"9:16"}],
  ]) {
    const result = await runDirectCase({modelName, queued:queuedImageProtocol(modelName), baseUrl:"https://fixture.invalid",
      imageSizeMode:"quality", aspectRatio:"9:16", imageSize:"2K", response:{id:"task1"},
      expectedUrl:"https://fixture.invalid/v1/videos", expectedImage:"https://fixture.invalid/image.png"});
    const {prompt, ...body}=JSON.parse(result.requests[0].init.body);
    assert.deepEqual(body,{model:modelName,...fields});
  }
  for (const channel of ['relay', 'official']) {
    await runFlow(channel);
    await runFlow(channel, true);
    await runFlow(channel, false, true);
  }
  await runDirectCase({ modelName: 'qwen-image-fixture', baseUrl: 'https://fixture.invalid', expectUnbound: true });
  await runDirectCase({
    modelName: 'gpt-image-2.5-sunburst', baseUrl: 'https://api.openai.com/v1',
    expectedUrl: 'https://api.openai.com/v1/images/generations', expectedImage: generatedImage,
    response: { data: [{ b64_json: Buffer.alloc(100, 7).toString('base64') }] },
    checkRequest(init) { const body = JSON.parse(init.body); assert.equal(body.model, 'gpt-image-2.5-sunburst'); assert.equal(Object.hasOwn(body, 'response_format'), false); },
  });
  await runDirectCase({
    modelName: 'gpt-image-2.5-sunburst', baseUrl: 'https://relay.fixture.invalid/v1',
    expectedUrl: 'https://relay.fixture.invalid/v1/images/generations', expectedImage: generatedImage,
    response: { data: [{ b64_json: Buffer.alloc(100, 7).toString('base64') }] },
    checkRequest(init) { assert.equal(JSON.parse(init.body).response_format, 'b64_json'); },
  });
  await runDirectCase({
    modelName: 'gemini-3.1-flash-image', baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    expectedUrl: 'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.1-flash-image:generateContent?key=fixture-key',
    response: { candidates: [{ content: { parts: [{ inline_data: { mime_type: 'image/png', data: 'Z2VuZXJhdGVk' } }] } }] }, expectedImage: generatedImage,
  });
  for (const [aspectRatio, imageSize, expected] of [
    ['9:16', '2K', '1152x2048'], ['16:9', '1K', '1280x720'], ['16:9', '4K', '3840x2160'],
    ['4:5', '2K', '1536x1920'], ['1:1', '2K', '2048x2048'],
  ]) {
    await runDirectCase({
      modelName: 'gpt-image-2', baseUrl: 'https://jixing.guancn.uk/v1',
      aspectRatio, imageSizeMode: 'quality', imageSize, expectedImage: generatedImage,
      expectedUrl: 'https://jixing.guancn.uk/v1/images/generations',
      response: { data: [{ url: 'https://fixture-output.invalid/generated.png' }] },
      checkRequest(init) { assert.equal(JSON.parse(init.body).size, expected); },
    });
  }
  console.log('Media canvas flow: edited reference -> per-channel request -> persisted output -> downstream reference; missing profile makes zero requests PASS');
}
module.exports = { runDirectCase };
if (require.main === module) main().catch((error) => { console.error(error); process.exitCode = 1; });
