import { useCallback, useEffect, useRef, useState } from 'react';
import type { SetState, WjEdge, WjNode } from '../lib/app-types';
import { emptyCanvasHistory, recordCanvasSnapshot, sameConnections, type Snapshot } from '../lib/canvas-history';

export function useCanvasHistory(projectId: string, ready: boolean,
  setNodes: SetState<WjNode[]>, setEdges: SetState<WjEdge[]>, nodes?: WjNode[], edges?: WjEdge[]) {
  const [state, setHistory] = useState(() => emptyCanvasHistory(projectId));
  useEffect(() => {
    setHistory(previous => previous.projectId === projectId ? previous : emptyCanvasHistory(projectId));
  }, [projectId]);

  const enabled = ready && state.projectId === projectId;
  // A user can add several nodes and connect them within one autosave
  // interval. Keep those steps separate without increasing disk writes.
  const last = useRef<Snapshot | null>(null);
  useEffect(() => {
    if (!enabled || !nodes || !edges) {
      last.current = null;
      return;
    }
    if (nodes.some(n => n.id === 'ghost-target') || edges.some(e => e.id === 'ghost-edge')) return;
    const before = last.current;
    const after = { nodes, edges };
    last.current = after;
    if (!before || sameConnections(before, after)) return;
    setHistory(previous => {
      const current = previous.entries[previous.index];
      if (previous.projectId !== projectId || (current && sameConnections(current, after))) return previous;
      const base = recordCanvasSnapshot(previous, projectId, before);
      return recordCanvasSnapshot(base, projectId, after);
    });
  }, [enabled, projectId, nodes, edges]);

  const move = useCallback((delta: number) => {
    if (!enabled) return;
    const index = state.index + delta;
    const target = state.entries[index];
    if (!target) return;
    setNodes(target.nodes);
    setEdges(target.edges);
    setHistory({ ...state, index });
  }, [enabled, state, setNodes, setEdges]);

  const undo = useCallback(() => move(-1), [move]);
  const redo = useCallback(() => move(1), [move]);
  return { history: enabled ? state.entries : [], historyIndex: enabled ? state.index : -1, setHistory, undo, redo };
}
