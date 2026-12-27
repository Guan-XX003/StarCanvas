/** Arrange node bodies and their expanded controls as one footprint. */
import { useCallback } from "react";
import type { Ref, SetState, Toast, WjEdge, WjNode } from "../lib/app-types";

// At overview zoom React Flow only mounts miniatures. Reserve full sizes
// for the controls that reappear as soon as the user zooms back in.
const panelEstimates = new Map([
  ["textNode", { width: 420, height: 287, panelWidth: 420, panelHeight: 192 }],
  ["promptNode", { width: 224, height: 224, panelWidth: 500, panelHeight: 180 }],
  ["videoNode", { width: 320, height: 320, panelWidth: 500, panelHeight: 170 }],
  ["seedanceNode", { width: 320, height: 320, panelWidth: 500, panelHeight: 180 }],
]);

interface UseAutoLayoutDeps {
  dagreModule: any;
  edgesRef: Ref<WjEdge[]>;
  fitView: any;
  wrapperRef: Ref<HTMLElement | null>;
  setViewport: (view: { x: number; y: number; zoom: number }, options: { duration: number }) => unknown;
  nodesRef: Ref<WjNode[]>;
  setNodes: SetState<WjNode[]>;
  showToast: Toast;
}

export function useAutoLayout(deps: UseAutoLayoutDeps) {
  const {
    dagreModule,
    edgesRef,
    fitView, wrapperRef, setViewport,
    nodesRef,
    setNodes,
    showToast,
  } = deps;
  const autoLayout = useCallback(() => {
      const canvas = wrapperRef.current;
      const mounted = new Map<string, HTMLElement>();
      canvas?.querySelectorAll<HTMLElement>(".react-flow__node[data-id]").forEach(el => {
        mounted.set(el.dataset.id!, el);
      });
      let hasPanels = false;
      let dagreGraph = new dagreModule.default.graphlib.Graph({
        compound: true
      });
      (dagreGraph.setDefaultEdgeLabel(() => ({})),
        dagreGraph.setGraph({
          rankdir: `LR`,
          nodesep: 100,
          ranksep: 200
        }));
      let nodes2 = nodesRef.current,
        edges2 = edgesRef.current;
      (nodes2.forEach((node) => {
          const el = mounted.get(node.id);
          const panel = el?.querySelector<HTMLElement>(".wanjuan-node-config-panel");
          // CSS absolute panels do not affect React Flow measurements.
          // offset* gives canvas units even when the viewport is scaled.
          const compact = !el || el.querySelector(".wanjuan-render-mode-lite, .wanjuan-render-shell-frame");
          const fallback = compact && node.data?.expanded !== false
            ? panelEstimates.get(node.type ?? "") : undefined;
          const width = Number(node.width || node.style?.width) || fallback?.width || node.measured?.width || 300;
          const height = Number(node.height || node.style?.height) || fallback?.height || node.measured?.height || 200;
          const panelWidth = panel?.offsetWidth || fallback?.panelWidth || 0;
          const panelHeight = panel?.offsetHeight || fallback?.panelHeight || 0;
          hasPanels ||= panelHeight > 0;
          dagreGraph.setNode(node.id, {
            width: Math.max(width, panelWidth),
            height: height + (panelHeight ? panelHeight + 8 : 0),
            inset: Math.max(0, (panelWidth - width) / 2),
          });
          if (node.parentId) dagreGraph.setParent(node.id, node.parentId);
        }),
        edges2.forEach((edge) => {
          dagreGraph.setEdge(edge.source, edge.target);
        }),
        dagreModule.default.layout(dagreGraph),
        setNodes((nodes3) =>
          nodes3.map((node) => {
            let layoutNode = dagreGraph.node(node.id);
            if (!layoutNode) return node;
            let posX = layoutNode.x - layoutNode.width / 2 + layoutNode.inset,
              posY = layoutNode.y - layoutNode.height / 2;
            if (node.parentId) {
              let parentNode = dagreGraph.node(node.parentId);
              parentNode && ((posX -= parentNode.x - parentNode.width / 2), (posY -= parentNode.y - parentNode.height / 2));
            }
            return {
              ...node,
              position: {
                x: posX,
                y: posY
              },
              style: node.type === `group` ?
                {
                  ...node.style,
                  width: layoutNode.width,
                  height: layoutNode.height
                } :
                node.style,
            };
          }),
        ),
        showToast(`已自动排版`),
        setTimeout(() => {
          const duration = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches ? 0 : 400;
          const { width, height } = dagreGraph.graph();
          if (!hasPanels || !canvas?.isConnected || !width || !height || canvas.clientHeight < 200) {
            return fitView({ padding: 0.2, duration });
          }
          // Leave room for the floating toolbar and bottom dock.
          const top = 60, bottom = 96;
          const available = canvas.clientHeight - top - bottom;
          const zoom = Math.max(0.05, Math.min(2, canvas.clientWidth * 0.9 / width, available / height));
          setViewport({
            x: (canvas.clientWidth - width * zoom) / 2,
            y: top + (available - height * zoom) / 2,
            zoom,
          }, { duration });
        }, 100));
    }, [setNodes, fitView, wrapperRef, setViewport, showToast, dagreModule, nodesRef, edgesRef]);
  return { autoLayout };
}
