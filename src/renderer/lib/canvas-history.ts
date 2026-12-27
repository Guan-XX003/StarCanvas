import type { WjNode, WjEdge } from './app-types';

import { WANJUAN_RUNTIME_NODE_DATA_KEYS } from './node-runtime-contract';

export type Snapshot = { nodes: WjNode[]; edges: WjEdge[] };
export type CanvasHistory = { projectId: string; entries: Snapshot[]; index: number };

export function emptyCanvasHistory(projectId: string): CanvasHistory {
  return { projectId, entries: [], index: -1 };
}

export function sameConnections(a: Snapshot, b: Snapshot) {
  return a.nodes.length === b.nodes.length && a.edges.length === b.edges.length &&
    (a.nodes === b.nodes || a.nodes.every((n,i) => n.id === b.nodes[i].id && n.type === b.nodes[i].type)) &&
    (a.edges === b.edges || a.edges.every((e,i) => {
      const next = b.edges[i];
      return e.id === next.id && e.source === next.source && e.target === next.target &&
        e.sourceHandle === next.sourceHandle && e.targetHandle === next.targetHandle;
    }));
}

// Selection, measurement and injected runtime handlers are not edits. A
// reconciliation after undo must not create a duplicate and erase redo.
const transientNode = new Set(['selected','measured','dragging','resizing','position','data']);
const transientEdge = new Set(['selected','animated']);
function sameFields(a: Record<string, any>, b: Record<string, any>, ignored: Set<string>) {
  if (a === b) return true;
  const equal = (key: string) => ignored.has(key) || a[key] === b[key] ||
    (typeof a[key] === 'function' && typeof b[key] === 'function');
  return Object.keys(a).every(equal) && Object.keys(b).every(equal);
}
function sameEdit(a: Snapshot, b: Snapshot) {
  return sameConnections(a, b) && a.nodes.every((n,i) => {
    const next = b.nodes[i];
    return n === next || (n.position?.x === next.position?.x && n.position?.y === next.position?.y &&
      sameFields(n, next, transientNode) && sameFields(n.data || {}, next.data || {}, WANJUAN_RUNTIME_NODE_DATA_KEYS));
  }) && a.edges.every((e,i) => sameFields(e, b.edges[i], transientEdge));
}

// Keep the cursor and snapshots in one React update. An autosave of the
// restored snapshot must leave both the cursor and the redo branch intact.
export function recordCanvasSnapshot(state: CanvasHistory, projectId: string, snapshot: Snapshot): CanvasHistory {
  if (state.projectId !== projectId) return state;
  const current = state.entries[state.index];
  if (snapshot.nodes.some(n => n.id === 'ghost-target') || snapshot.edges.some(e => e.id === 'ghost-edge')) return state;
  if (current && sameEdit(current, snapshot)) return state;
  const entries = state.entries.slice(0, state.index + 1);
  entries.push(snapshot);
  if (entries.length > 15) entries.shift();
  return { projectId, entries, index: entries.length - 1 };
}
