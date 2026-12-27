/**
 * Stop active generation without rewriting the history of a deleted node.
 */
import { useCallback } from "react";
import type { Ref, SetState, Toast, WjEdge, WjNode } from "../lib/app-types";

interface UseStopGenerationDeps {
  abortControllersRef: Ref;
  nodesRef: Ref<WjNode[]>;
  projectIdRef: Ref;
  setEdges: SetState<WjEdge[]>;
  setNodes: SetState<WjNode[]>;
  showToast: Toast;
  updateTaskList: any;
}

export function useStopGeneration(deps: UseStopGenerationDeps) {
  const {
    abortControllersRef,
    nodesRef,
    projectIdRef,
    setEdges,
    setNodes,
    showToast,
    updateTaskList,
  } = deps;
  const stopGeneration = useCallback(
      (nodeId: string, options: { silent?: boolean } = {}) => {
        let {
          silent: silent = false
        } = options,
        abortController = abortControllersRef.current.get(nodeId);
        // Capture ownership before React schedules the update. Deleting a node
        // also invokes this hook, even if its last task already finished.
        const projectId = projectIdRef.current || 'default';
        const node = nodesRef.current.find(item => item.id === nodeId);
        const taskId = node?.data?.seedanceTaskId || node?.data?.taskId || node?.data?.tianjiExecuteId;
        const stoppedAt = Date.now();
        updateTaskList &&
          updateTaskList((tasks) =>
            tasks.map((taskRecord) => {
              if ((taskRecord?.projectId || 'default') !== projectId ||
                  !['running', 'pending'].includes(taskRecord?.status)) return taskRecord;
              const matches = taskRecord.nodeId ? taskRecord.nodeId === nodeId : taskId && taskRecord.id === taskId;
              return matches ?
                {
                  ...taskRecord,
                  status: `failed`,
                  errorMsg: `已手动停止`,
                  stoppedByUser: true,
                  updatedAt: stoppedAt,
                } :
                taskRecord;
            }),
          );
        (abortController && abortController.abort(),
          abortControllersRef.current.delete(nodeId),
          silent || showToast(abortController ? `已取消生成` : `已停止生成`),
          setNodes((nodes2) =>
            nodes2.map((node) =>
	                        node.id === nodeId ?
              {
                ...node,
                data: {
                  ...node.data,
                  loading: false,
                  progress: 0,
                  manuallyStopped: true,
                  errorMessage: `已手动停止`,
                  videoUrl: undefined,
                  thumbnailUrl: undefined,
                  resultData: undefined,
                },
              } :
              node,
            ),
          ),
          setEdges((edges2) =>
            edges2.map((edge) => (edge.target === nodeId ? {
              ...edge,
              animated: false
            } : edge)),
          ));
      },
      [abortControllersRef, nodesRef, projectIdRef, setNodes, setEdges, showToast, updateTaskList],
    );
  return { stopGeneration };
}
