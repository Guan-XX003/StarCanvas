import { WanJuanNormalizeModelId, WanJuanParseModelList } from "./model-id";

// Match the family token, not the channel prefix. Plain SD / SDXL and
// Stable Diffusion image IDs are not evidence of a video capability.
export function isSeedanceVideo(value: unknown): boolean {
  const id = WanJuanNormalizeModelId(value);
  return /(?:^|[\s/:@._-])(?:(?:seedance|seed[-_ ]?dance)(?=$|[\s/:@._-]|\d)|sd[-_ ]?2(?=$|[\s/:@._-]))/i.test(id);
}

export function splitVideoModels(video: unknown, jimeng: unknown) {
  const normal = WanJuanParseModelList(video), special = WanJuanParseModelList(jimeng);
  const combine = (a: string[], b: string[], sd: boolean) =>
    WanJuanParseModelList([...a, ...b].filter(id => isSeedanceVideo(id) === sd).join("\n")).join("\n");
  return { videoModel: combine(normal, special, false), seedanceModel: combine(special, normal, true) };
}

export function videoNodeMismatch(type: string, model: unknown) {
  if (!model) return "";
  if (type === "videoNode" && isSeedanceVideo(model)) return "SD / Seedance 模型请使用即梦节点";
  if (type === "seedanceNode" && !isSeedanceVideo(model)) return "即梦节点仅支持 SD / Seedance，其他视频模型请使用视频节点";
  return "";
}

// Only change future canvas submissions. Existing result URLs, execute IDs,
// task history, timing and prompt stay attached to the original node.
export function normalizeCanvasSeedance(type: string | undefined, data: Record<string, any>) {
  if (type !== 'seedanceNode' || data?.seedanceMode !== 'tianji') return data;
  const models = WanJuanParseModelList(data.seedanceModel || '').filter(isSeedanceVideo);
  const restored = models.find(id => id === data.seedanceSelectedModel);
  const manual = !!restored && data.seedanceModelManual === true;
  return {
    ...data, seedanceMode: 'official', seedanceNode: true,
    videoModel: models.join('\n'), seedanceModel: models.join('\n'),
    selectedModel: restored || models[0] || '', seedanceSelectedModel: restored || models[0] || '',
    wanjuanModelManual: manual, seedanceModelManual: manual, wanjuanModelAuto: !manual,
    selectedApiConfigId: undefined, apiConfigId: undefined, relaySelection: undefined,
    tianjiSeedanceGenerationMode: undefined,
  };
}
