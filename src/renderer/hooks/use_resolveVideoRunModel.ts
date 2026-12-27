/**
 * 批量运行与节点选择器共用模型标识和分隔符。
 */
import { normalizeCanvasSeedance } from "../lib/video-model-routing";
import { WanJuanParseModelList } from "../lib/model-id";

interface UseResolveVideoRunModelDeps {
  seedanceModel: any;
  tianjiSeedanceModel: any;
  videoModel: any;
}

export function use_resolveVideoRunModel(_deps: UseResolveVideoRunModelDeps) {
  const resolveVideoRunModel = (nodeData: Record<string, any> = {}, nodeType = ``) => {
    const data = normalizeCanvasSeedance(nodeType, nodeData);
    const jimeng = nodeType === "seedanceNode";
    const models = (jimeng && data.seedanceModel) || data.videoModel;
    return data.relaySelection?.model || (jimeng && data.seedanceSelectedModel) ||
      data.selectedModel || WanJuanParseModelList(models)[0];
  };
  return { resolveVideoRunModel };
}
