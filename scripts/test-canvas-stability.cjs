const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
const Module = require('node:module');
const load = Module._load;
let hookState, lastGraph;
require.extensions['.ts'] = (mod, filename) => mod._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText, filename);
Module._load = function (id, ...args) {
  if (id === 'react') return { useCallback: fn => fn, useEffect: effect => { if (args[0]?.filename.endsWith('useCanvasHistory.ts')) effect(); },
    useState: init => [hookState ??= init(), update => { hookState = typeof update === 'function' ? update(hookState) : update; }],
    useRef: current => args[0]?.filename.endsWith('useCanvasHistory.ts') ? (lastGraph ??= { current }) : { current } };
  return load.call(this, id, ...args);
};
const { useStopGeneration } = require('../src/renderer/hooks/useStopGeneration.ts');
const { useSaveCanvasState } = require('../src/renderer/hooks/useSaveCanvasState.ts');
const { supersedeActiveNodeTasks, updateTaskRunningProgress } = require('../src/renderer/lib/global-tasks.ts');
const { wanjuanCloneNodeDataForClipboard } = require('../src/renderer/lib/video-task.ts');
const { useCanvasHistory } = require('../src/renderer/hooks/useCanvasHistory.ts');
const { useAutoLayout } = require('../src/renderer/hooks/useAutoLayout.ts');
Module._load = load;

const active = { id: 'active', projectId: 'one', nodeId: 'shared', status: 'running' };
const other = { ...active, id: 'other', projectId: 'two' };
function stop(tasks, taskId) {
  let apply;
  const projectIdRef = { current: 'one' };
  const { stopGeneration } = useStopGeneration({
    projectIdRef, nodesRef: { current: [{ id: 'shared', data: { taskId } }] },
    abortControllersRef: { current: new Map() }, setNodes() {}, setEdges() {},
    updateTaskList: update => { apply = update; },
  });
  stopGeneration('shared', { silent: true });
  projectIdRef.current = 'two'; // React may run the updater after a project switch.
  return apply(tasks);
}
test('deleting a node preserves completed output and actual failure reasons', () => {
  for (const status of ['completed', 'failed']) {
    const record = { ...active, status, errorMsg: 'original' };
    assert.equal(stop([record], record.id)[0], record);
  }
});
test('stop is limited to active records for this project and node', () => {
  const unrelated = { ...active, id: 'old', nodeId: 'elsewhere' };
  const legacy = { ...active, id: 'legacy', projectId: undefined };
  const [a, b, c, d] = stop([active, other, unrelated, legacy], 'old');
  assert.equal(a.stoppedByUser, true);
  assert.equal(b, other);
  assert.equal(c, unrelated);
  assert.equal(d, legacy);
  assert.equal(stop([{ ...active, nodeId: undefined, status: 'pending' }], active.id)[0].stoppedByUser, true);
});
test('new video attempt supersedes only its own project', () => {
  const [a, b] = supersedeActiveNodeTasks([active, other], 'shared', 42, 'one');
  assert.equal(a.supersededByNewRun, true);
  assert.equal(b, other);
});
test('late progress cannot revive a stopped or replaced attempt', () => {
  for (const flag of ['stoppedByUser', 'supersededByNewRun']) {
    const record = { ...active, status: 'failed', [flag]: true };
    assert.equal(updateTaskRunningProgress(record, 75), record);
  }
});
test('pasting a node does not inherit the original run or stop flag', () => {
  const data = { prompt: 'keep', taskId: 'a', seedanceTaskId: 'b', assistantFailedTaskId: 'c',
    tianjiExecuteId: 'd', remoteTaskId: 'e', manuallyStopped: true, statusText: 'old' };
  assert.deepEqual(wanjuanCloneNodeDataForClipboard(data), { prompt: 'keep' });
  assert.equal(data.taskId, 'a');
});

// Supply the actual save and navigation hooks with in-memory storage. Each
// render observes the previous setter results, as in a committed React render.
function canvas(t) {
  hookState = lastGraph = undefined;
  global.window = { wanjuanDesktop: {} };
  global.prepareProjectMediaStateForPersistence = async value => value;
  t.after(() => { delete global.window; delete global.prepareProjectMediaStateForPersistence; });
  const nodesRef = { current: [] }, edgesRef = { current: [] }, projectIdRef = { current: 'p' };
  const setNodes = value => { nodesRef.current = value; };
  const setEdges = value => { edgesRef.current = value; };
  const render = (live = false) => useCanvasHistory(projectIdRef.current, true, setNodes, setEdges, live ? nodesRef.current : undefined, live ? edgesRef.current : undefined);
  const storage = { setItem: async () => {} };
  const { saveCanvasState: save } = useSaveCanvasState({
    WanJuanStripRuntimeNodeData: data => data, canvasStateKeyPrefix: 'c-', desktopCanvasMirrorPrefix: 'm-',
    shouldFitViewRef: { current: true }, nodesRef, edgesRef, projectIdRef,
    externalizeProjectCanvasState: async value => value, localforageModule: { default: storage },
    setHistory: render().setHistory, showToast: assert.fail,
  });
  const write = id => { setNodes([{ id, data: {} }]); setEdges([{ id: 'edge-' + id }]); return save(); };
  return { write, render, save, storage, nodesRef, edgesRef, projectIdRef };
}

test('duplicate autosaves after undo keep redo and restore both nodes and edges', async t => {
  const c = canvas(t);
  await c.write('A'); await c.write('B');
  c.render().undo();
  await c.save(); await c.save();
  assert.equal(c.render().historyIndex, 0);
  assert.equal(c.render().history.length, 2);
  c.render().redo();
  assert.equal(c.nodesRef.current[0].id, 'B');
  assert.equal(c.edgesRef.current[0].id, 'edge-B');
  await c.save();
  assert.equal(c.render().historyIndex, 1);
});

test('new edit immediately after undo discards redo, cursor stays within 15 entries', async t => {
  const c = canvas(t);
  for (let i = 0; i < 18; ++i) await c.write(String(i));
  assert.equal(c.render().history.length, 15);
  assert.equal(c.render().historyIndex, 14);
  c.render().undo(); await c.write('replacement');
  c.render().redo();
  assert.equal(c.nodesRef.current[0].id, 'replacement');
  c.render().undo();
  assert.equal(c.nodesRef.current[0].id, '16');
  for (let i = 0; i < 20; ++i) c.render().undo();
  assert.equal(c.nodesRef.current[0].id, '3');
});

test('late save completion cannot undo a navigation or import another project history', async t => {
  const c = canvas(t);
  await c.write('A'); await c.write('B');
  let release;
  c.storage.setItem = () => new Promise(resolve => { release = resolve; });
  const pending = c.write('C');
  await new Promise(resolve => setImmediate(resolve));
  c.render().undo(); release(); await pending;
  assert.equal(c.render().historyIndex, 0);
  assert.equal(c.render().history.length, 2);
  const next = c.write('D');
  await new Promise(resolve => setImmediate(resolve));
  c.projectIdRef.current = 'new';
  c.render(); release(); await next;
  assert.equal(c.render().historyIndex, -1);
  assert.deepEqual(c.render().history, []);
});

test('superseded in-flight save never adds a phantom undo step', async t => {
  const c = canvas(t);
  let release;
  c.storage.setItem = () => new Promise(resolve => { release = resolve; });
  const first = c.write('first');
  await new Promise(resolve => setImmediate(resolve));
  c.storage.setItem = async () => {};
  const second = c.write('second');
  release();
  assert.equal((await first).ok, false);
  assert.equal((await second).ok, true);
  assert.deepEqual(c.render().history.map(item => item.nodes[0].id), ['second']);
});

test('quick wiring is undoable before autosave and survives measurement on redo', async t => {
  const c = canvas(t);
  const graph = () => c.render(true);
  graph();
  c.nodesRef.current = [{id:'text', data:{text:'hello'}}];
  graph();
  c.nodesRef.current = [...c.nodesRef.current, {id:'image',data:{}}];
  graph();
  c.edgesRef.current = [{id:'ghost-edge',source:'text',target:'ghost-target'}];
  graph();
  c.edgesRef.current = [{id:'wire',source:'text',target:'image'}];
  graph();
  assert.equal(graph().history.length,4);
  graph().undo();
  graph();
  assert.equal(c.nodesRef.current.length,2);
  assert.equal(c.edgesRef.current.length,0);
  c.nodesRef.current = c.nodesRef.current.map(n=>({...n,selected:true,measured:{width:320}}));
  graph();
  await c.save();
  graph().redo();
  assert.equal(c.edgesRef.current[0].id,'wire');
  graph();
  graph().undo(); graph(); graph().undo();
  assert.equal(c.nodesRef.current.length,1);
  c.projectIdRef.current='other';
  graph(); graph();
  assert.equal(graph().historyIndex,-1);
});

test('disabled backup runtime cannot show a working switch or promise a new snapshot', () => {
  const constants = require('../electron/preload/constants.cjs');
  const enabled = constants.PROJECT_SAFETY_RUNTIME_ENABLED;
  const modulePath = require.resolve('../electron/preload/safety-center.cjs');
  try {
    constants.PROJECT_SAFETY_RUNTIME_ENABLED = false;
    delete require.cache[modulePath];
    const {renderProjectSafetyCenter} = require(modulePath);
    const panel = {};
    renderProjectSafetyCenter(panel,{config:{enabled:true},snapshots:[{id:'existing',projectId:'fixture'}]});
    assert.match(panel.innerHTML,/自动备份已停用/);
    assert.match(panel.innerHTML,/导出当前勾选项/);
    assert.match(panel.innerHTML,/data-snapshot-id="existing"/);
    assert.doesNotMatch(panel.innerHTML,/data-toggle-auto|data-run-backup|保存一次项目后会自动生成/);
  } finally {
    constants.PROJECT_SAFETY_RUNTIME_ENABLED = enabled;
    delete require.cache[modulePath];
  }
});


test('layout fits expanded controls and keeps sibling video branches apart even from overview zoom', async () => {
  const nodes = ['textNode', 'promptNode', 'videoNode', 'seedanceNode'].map((type, i) => ({
    id: String(i), type, data: { expanded: true },
    measured: { width: [420, 224, 320, 320][i], height: [287, 224, 320, 320][i] },
  }));
  const edges = [['0','1'], ['1','2'], ['1','3']].map(([source, target]) => ({ source, target }));
  const views = [];
  for (const overview of [false, true]) {
    const panels = nodes.map((n, i) => ({
      offsetWidth: i ? 500 : 420, offsetHeight: [182, 213, overview ? 165 : 276, 205][i],
    }));
    const el = { clientWidth: 1440, clientHeight: 790, isConnected: true,
      querySelectorAll: () => nodes.map((n, i) => ({
        dataset: { id: n.id },
        querySelector: s => s === '.wanjuan-node-config-panel' ? (overview ? null : panels[i]) : overview,
      })),
    };
    let arranged;
    useAutoLayout({
      dagreModule: { default: require('dagre') }, nodesRef: { current: nodes }, edgesRef: { current: edges },
      wrapperRef: { current: el }, setNodes: update => { arranged = update(nodes); },
      showToast() {}, setViewport: view => views.push(view), fitView: assert.fail,
    }).autoLayout();
    const boxes = arranged.map(({ position: p, measured: m }, i) => ({
      left: p.x + (m.width - panels[i].offsetWidth) / 2,
      right: p.x + (m.width + panels[i].offsetWidth) / 2,
      top: p.y, bottom: p.y + m.height + 8 + panels[i].offsetHeight,
    }));
    const [a, b] = boxes.slice(2).sort((u, v) => u.top - v.top);
    assert.ok(a.bottom < b.top);
    assert.ok(boxes[0].right < boxes[1].left && boxes[1].right < a.left);
    await new Promise(resolve => setTimeout(resolve, 120));
    const { x, y, zoom } = views.pop();
    for (const box of boxes) {
      assert.ok(x + box.left * zoom >= 0 && x + box.right * zoom <= el.clientWidth);
      assert.ok(y + box.top * zoom > 0 && y + box.bottom * zoom <= el.clientHeight - 80);
    }
  }
});

const { normalizeCanvasSeedance } = require('../src/renderer/lib/video-model-routing.ts');
const { use_resolveVideoRunModel } = require('../src/renderer/hooks/use_resolveVideoRunModel.ts');

test('legacy Jimeng nodes keep their output and return to the previously selected SD model', () => {
  const old = Object.freeze({
    seedanceMode: 'tianji', prompt: 'tea', videoUrl: 'result.mp4', selectedSeconds: 5,
    seedanceTaskId: 'existing', tianjiExecuteId: 'poll-only', selectedModel: 'legacy-only',
    seedanceModel: 'muse2,sd2.0,cc-sd2.6-720', seedanceSelectedModel: 'cc-sd2.6-720',
    seedanceModelManual: true, selectedApiConfigId: 'legacy', relaySelection: { model: 'legacy-only' },
  });
  const next = normalizeCanvasSeedance('seedanceNode', old);
  for (const k of ['prompt','videoUrl','selectedSeconds','seedanceTaskId','tianjiExecuteId']) assert.equal(next[k], old[k]);
  assert.equal(next.seedanceMode, 'official');
  assert.equal(next.videoModel, 'sd2.0\ncc-sd2.6-720');
  assert.equal(next.selectedModel, 'cc-sd2.6-720');
  assert.equal(next.wanjuanModelManual, true);
  assert.equal(next.selectedApiConfigId, undefined);
  assert.equal(next.relaySelection, undefined);
  assert.equal(use_resolveVideoRunModel({}).resolveVideoRunModel(old, 'seedanceNode'), 'cc-sd2.6-720');
  assert.equal(normalizeCanvasSeedance('seedanceNode', next), next);
  assert.equal(normalizeCanvasSeedance('videoNode', old), old);
});

test('a legacy template without a regular SD model cannot reuse its retired route', () => {
  const template = { seedanceMode:'tianji', selectedModel:'legacy-only', tianjiSelectedModel:'legacy-only',
    seedanceModel:'muse,sdxl', seedanceSelectedModel:'legacy-only', seedanceModelManual:true };
  const data = normalizeCanvasSeedance('seedanceNode', template);
  assert.equal(data.selectedModel, '');
  assert.equal(data.wanjuanModelAuto, true);
  assert.equal(use_resolveVideoRunModel({}).resolveVideoRunModel(template, 'seedanceNode'), undefined);
});
