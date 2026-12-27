// @ts-nocheck
/**
 * 视频生成（generateVideo）。自 bundle(WanJuanAppCanvas) 抽出的自定义 hook，逻辑逐字搬运、行为不变。
 */
import { useCallback, useRef } from "react";
import { ccReferenceLimits } from "../lib/video-family-presets";
import { videoNodeMismatch } from "../lib/video-model-routing";
import { validateJixinH3Input } from "../lib/jixin-h3";
import type { ApiBindings, ApiConfig, ProtocolBindings, ProtocolRegistry, Ref, SetAny, SetState, Toast, WjEdge, WjNode } from "../lib/app-types";
import { buildMediaApiUrl, extractVideoTaskErrorHelper } from "../lib/model-binding";
import { wanjuanBoundConnectionKey } from "../lib/managed-relay";
import { resolveMediaModelContract } from "../lib/media-model-contract";
import { resolveVideoRequestProfile } from "../lib/video-request-profile";
import {normalizeVideoRequestProfile,createVideoParameterContext} from "../lib/video-request-parameters";
import {createVideoBaseRequest,finalizeVideoJsonRequest,VIDEO_FIELD_DEFAULTS} from "../lib/video-request-body";
import { mediaUrlToDataUrl, wanjuanCollectNodeReferenceMedia, wanjuanNormalizeReferenceMediaUrl } from "../lib/reference-media";
import { WANJUAN_TIANJI_PORTRAIT_SYNC_ERROR, wanjuanHasTianjiPortraitClaim, wanjuanRecoverTianjiPortraitNodeData, wanjuanResolveTianjiGenerationCanvasSnapshot } from "../lib/tianji-portrait";
import { wanjuanCollectTianjiManualPortraitInputs, wanjuanFilterTianjiPortraitPreviews } from "../lib/tianji-manual-reference";
import { wanjuanAppendConnectedImageReferences } from "../lib/generation-reference";
import { normalizeVideoAspectRatioValue, normalizeVideoSizeValue } from "../lib/video-aspect-ratio";
import { safeStringifyRequestForLog, serializeErrorPreview } from "../lib/log-utils";
import { wanjuanClearProjectAssetBindingsFromData, wanjuanResourceKind } from "../lib/resource";
import { wanjuanFormatMentionToken, wanjuanLegacyMentionToken, wanjuanNormalizeMentionTokensForApi } from "../lib/mention";
import { WanJuanGetPreferredModel } from "../lib/model-favorites";
import { wanjuanNormalizeSeedanceAssetId, wanjuanSeedanceAssetUrl } from "../lib/seedance";
import { wanjuanRunTianjiSeedanceVideo, wanjuanTianjiStorageGet } from "../lib/tianji-api";
import { wanjuanTianjiResolvePortraitAssetForNodeData } from "../lib/tianji-assets";
import { wanjuanBuildReferenceMediaEntries } from "../lib/video-task";
import { applyRunScopedStateUpdate, supersedeActiveNodeTasks, updateTaskRunningProgress } from "../lib/global-tasks";
import { wanjuanResolveArkTrustedAssetReference } from "../lib/ark-trusted-assets";
import { safeGenerationError } from "../lib/custom-task-error";
import { recordedFailureRoute,recordLocalGenerationFailure } from "../lib/assistant-node-diagnosis";
import { captureAssistantRetry } from "../lib/assistant-node-retry";
import {relayFetchFor} from '../lib/relay-network';
import {readRelayField} from '../lib/relay-catalog';
import {relayRunReceipt} from '../lib/relay-verification';

const isProviderVideoCancellation = (status) => [`cancelled`, `canceled`].includes(String(status || ``).trim().toLowerCase());
class ProviderVideoCancelled extends Error {
  constructor() { super(`服务商报告视频任务已取消`); this.name = `ProviderVideoCancelled`; }
}

interface UseVideoGenerationDeps {
  videoApiKey: any;
  videoApiUrl: any;
  videoModel: any;
  videoDurations: any;
  apiConfigs: ApiConfig[];
  videoModelApiBindings: ApiBindings;
  videoModelProtocolBindings: ProtocolBindings;
  modelProtocolRegistry: ProtocolRegistry;
  videoModelRequestProfiles: any;
  seedanceUploadMode: any;
  tosConfig: any;
  customPublicUploadConfig: any;
  arkTrustedAssetConfig: any;
  handleArkTrustedAssetReview: any;
  planLimits: any;
  showToast: Toast;
  getNodes: () => WjNode[];
  getEdges: () => WjEdge[];
  setNodes: SetState<WjNode[]>;
  addGeneratedAsset: any;
  membership: any;
  abortControllersRef: Ref;
  canvasStateKeyPrefix: any;
  localforageModule: any;
  nodesRef: Ref<WjNode[]>;
  pollIntervalMs: any;
  projectIdRef: Ref;
  qiniuConfig: any;
  setDailyGenerationCount: SetAny;
  setEdges: SetState<WjEdge[]>;
  timeoutSeconds: any;
  updateTaskList: any;
}

export function useVideoGeneration(deps: UseVideoGenerationDeps) {
  const {
    videoApiKey,
    videoApiUrl,
    videoModel,
    videoDurations,
    apiConfigs,
    videoModelApiBindings,
    videoModelProtocolBindings,
    modelProtocolRegistry,
    videoModelRequestProfiles,
    seedanceUploadMode,
    tosConfig,
    customPublicUploadConfig,
    arkTrustedAssetConfig,
    handleArkTrustedAssetReview,
    planLimits,
    showToast,
    getNodes,
    getEdges,
    setNodes: setNodesRaw,
    addGeneratedAsset,
    membership,
    abortControllersRef,
    canvasStateKeyPrefix,
    localforageModule,
    nodesRef,
    pollIntervalMs,
    projectIdRef,
    qiniuConfig,
    setDailyGenerationCount,
    setEdges: setEdgesRaw,
    timeoutSeconds,
    updateTaskList: updateTaskListRaw,
  } = deps;
  const latestVideoRuns=useRef(new Map());
  const generateVideo = useCallback(
      async (nodeId, prompt, resolution = `1280x720`, modelName2, duration, apiBindingId, aspectRatioOverride, execution) => {
          const submit = execution?.submit || ((send) => send());
          const upload = execution?.upload || ((send) => send());
          const runProject=projectIdRef.current,videoRunTokens=latestVideoRuns.current,videoRunToken={};
          const isCurrentVideoRun=()=>projectIdRef.current===runProject&&videoRunTokens.get(nodeId)===videoRunToken;
          const runScopedSetState = (setter, update) =>
              setter?.((current) => applyRunScopedStateUpdate(current, update, isCurrentVideoRun())),
            setNodes = (update) => runScopedSetState(setNodesRaw, update),
            setEdges = (update) => runScopedSetState(setEdgesRaw, update),
            updateTaskList = (update) => runScopedSetState(updateTaskListRaw, update);
          let dailyLimitKey = `daily-limit-${new Date().toISOString().split(`T`)[0]}`,
            dailyCount = parseInt(localStorage.getItem(dailyLimitKey) || `0`);
          let normalizeApiBase = (rawBaseUrl) =>
            String(rawBaseUrl || ``)
            .replace(/\s+/g, ``)
            .replace(/\/$/, ``),
            normalizeVideoModelName = (modelName3) =>
	            String(modelName3 || `grok-video-4.2`)
	            .split(/[\n,，、]+/)
	            .map((item) => item.trim())
	            .filter(Boolean)[0] || `grok-video-4.2`,
		            modelName = normalizeVideoModelName(modelName2 || WanJuanGetPreferredModel(videoModel) || videoModel),
		            flowNodesSnapshot = [...(getNodes() || [])],
		            flowEdgesSnapshot = [...(getEdges() || [])],
		            renderedNodesSnapshot = Array.from(globalThis.__wanjuanRenderRuntime?.renderedNodes?.values?.() || []),
		            generationCanvasSnapshot = wanjuanResolveTianjiGenerationCanvasSnapshot({
		              nodes: flowNodesSnapshot,
		              renderedNodes: renderedNodesSnapshot,
		              refNodes: [...(nodesRef.current || [])],
		            }),
		            seedanceSourceNode = generationCanvasSnapshot.nodes.find((node) => node.id === nodeId);
	          if (!modelName2 && seedanceSourceNode?.type === `seedanceNode` && seedanceSourceNode?.data?.seedanceMode !== `tianji`) {
	            let seedanceOfficialModelText = seedanceSourceNode?.data?.seedanceModel || seedanceSourceNode?.data?.videoModel || ``,
	              seedanceOfficialModel = WanJuanGetPreferredModel(
	                seedanceOfficialModelText || modelName,
	                seedanceSourceNode?.data?.seedanceSelectedModel || modelName || ``,
	                undefined,
	                {
	                  manual: seedanceSourceNode?.data?.seedanceModelManual === true,
	                  auto: seedanceSourceNode?.data?.wanjuanModelAuto === true,
	                },
	              );
	            seedanceOfficialModel && (modelName = normalizeVideoModelName(seedanceOfficialModel));
	          }
	          let
            videoModelContract = resolveMediaModelContract({
              category: `video`, model: modelName, apiConfigs,
              apiBindings: videoModelApiBindings,
              protocolBindings: seedanceSourceNode?.data?.videoModelProtocolBindings,
              fallbackProtocolBindings: videoModelProtocolBindings,
              registry: modelProtocolRegistry, apiBindingId,
              selectedApiConfigId: seedanceSourceNode?.data?.selectedApiConfigId || seedanceSourceNode?.data?.apiConfigId,
              relaySelection: seedanceSourceNode?.data?.relaySelection,
            }),
            imported=videoModelContract.relay,
            fetch=relayFetchFor(imported?.config,imported?.protocol),
            explicitVideoConfig = videoModelContract.apiConfig,
            videoConfig = explicitVideoConfig,
            videoBaseUrl = normalizeApiBase(videoConfig ? (videoConfig.url || ``) : (videoApiUrl || ``)),
            apiOrigin = (() => {
              try {
                return new URL(videoBaseUrl).origin;
              } catch {
                return videoBaseUrl;
              }
            })(),
            isDirectArk = (() => {
              try { return new URL(videoBaseUrl).hostname.toLowerCase() === `ark.cn-beijing.volces.com`; }
              catch { return false; }
            })(),
            isSeedance25 = /^doubao-seedance-2-5(?:-|$)/i.test(modelName),
            isXpclawMiniMax23 =
            /^MiniMax-Hailuo-2\.3$/i.test(modelName) &&
            /xpclaw\.ai/i.test(videoBaseUrl),
            isXpclawSoraCompatTask =
            /^grok-video/i.test(modelName) && /xpclaw\.ai/i.test(videoBaseUrl),
            videoKey = videoConfig ? wanjuanBoundConnectionKey(videoConfig) : videoApiKey,
            projectIdAtStart = projectIdRef.current,
            persistVideoNodeState = async (styleUpdates = {}, dataUpdates = {}, options = {}) => {
              try {
                if (!isCurrentVideoRun()) return;
                let storageKey = `${canvasStateKeyPrefix}${projectIdAtStart}`,
                  projectData = await localforageModule.default.getItem(storageKey);
                if (!isCurrentVideoRun()) return;
                projectData?.nodes &&
                  ((projectData = {
                      ...projectData,
                      nodes: projectData.nodes.map((node) => {
                        if (node.id !== nodeId) return node;
                        if (options.onlyIfActiveTaskId && (node.data?.loading !== true || node.data?.manuallyStopped || ![node.data?.taskId, node.data?.seedanceTaskId, node.data?.tianjiExecuteId].includes(options.onlyIfActiveTaskId))) return node;
                        let baseData = wanjuanClearProjectAssetBindingsFromData(
                          node.data,
                          options.clearProjectAssetBindings || [],
                        );
                        return {
                          ...node,
                          style: Object.keys(styleUpdates).length > 0 ?
                            {
                              ...node.style,
                              ...styleUpdates
                            } :
                            node.style,
                          data: {
                            ...baseData,
                            ...dataUpdates
                          },
                        };
                      }),
                    }),
                    await localforageModule.default.setItem(storageKey, projectData));
              } catch (error) {
                console.warn(`Failed to persist background video node.`);
              }
            };
          if(imported)modelName=imported.route.model;
		          // A Jimeng canvas node can submit a standard relay task. Only native
              // Seedance requests should ever look up the Ark channel or its credentials.
              const jimeng = seedanceSourceNode?.type === "seedanceNode";
              const tianji = jimeng && seedanceSourceNode?.data?.seedanceMode === "tianji";
              const relayVideo = jimeng && !tianji && (imported || (!isDirectArk &&
                ["json-video", "multipart-video", "openai-video"].includes(videoModelContract.protocol?.requestType)));
              let isSeedanceNode = !imported && !relayVideo && (
		            seedanceSourceNode?.type === `seedanceNode` ||
		            /^(?:doubao-)?seedance(?:-2(?:\.|-)?0|-2-0)/i.test(modelName) ||
                    (isSeedance25 && isDirectArk && !videoModelContract.protocol)),
		            selectedVideoProtocolName =
		            videoModelContract.protocolName,
		            modelProtocolDefinition =
		            videoModelContract.protocol,
            videoModelRequestProfile = imported?{...imported.protocol,__wanjuanPreferExplicitProtocol:true,requiresReferenceImage:imported.route.capability==='image-video'}:resolveVideoRequestProfile({
              modelName,baseUrl:videoBaseUrl,protocol:modelProtocolDefinition,
              profiles:seedanceSourceNode?.data?.videoModelRequestProfiles,
              onInvalid:()=>console.warn(`Invalid video model request profiles JSON.`),
            }),
            videoBuildApiUrl = buildMediaApiUrl,
            replaceTaskPath = (pathTemplate, taskId) => {
              let template = String(pathTemplate || `/v1/videos/{taskId}`);
              return /\{(?:taskId|task_id|video_id|id)\}/.test(template) ?
                template.replace(/\{(?:taskId|task_id|video_id|id)\}/g, taskId) :
                `${template.replace(/\/$/, ``)}/${taskId}`;
            },
            createdVideoTaskId = ``,
            arkConfig = isSeedanceNode ?
            apiConfigs.find(
              (apiConfig) =>
              apiConfig.id === `volcengine-ark` ||
              /ark\.cn-beijing\.volces\.com/.test(apiConfig.url || ``),
            ) :
            null;
          if (
            isSeedanceNode &&
            !videoConfig
          ) {
            videoBaseUrl = normalizeApiBase(arkConfig?.url || videoBaseUrl);
            videoKey = arkConfig ? wanjuanBoundConnectionKey(arkConfig) : videoKey;
            try { isDirectArk = new URL(videoBaseUrl).hostname.toLowerCase() === `ark.cn-beijing.volces.com`; }
            catch { isDirectArk = false; }
          }
          const isTianjiRoute=isSeedanceNode&&seedanceSourceNode?.data?.seedanceMode===`tianji`;
          const videoRoute={category:'video',modelName,apiConfigId:isTianjiRoute?undefined:(videoConfig||arkConfig)?.id,
            apiBaseUrl:isTianjiRoute?undefined:videoBaseUrl,bindingId:videoModelContract.apiConfigId,...relayRunReceipt(imported),
            scope:isTianjiRoute||(!videoConfig&&arkConfig)?'special':(imported||apiBindingId||seedanceSourceNode?.data?.selectedApiConfigId||seedanceSourceNode?.data?.apiConfigId)?'node':videoModelContract.apiConfigId?'model':'default'};
          const retryContract=JSON.stringify([videoRoute,videoModelRequestProfile,modelProtocolDefinition]);
          if(execution?.assistantRetryContract&&execution.assistantRetryContract!==retryContract)return;
          const previousController=abortControllersRef.current.get(nodeId);
          videoRoute.publicAttemptId=`video-run-${crypto.randomUUID()}`;
          const ownRetry=isSeedanceNode||(execution&&!execution.assistantRetryContract)?()=>{}:captureAssistantRetry({kind:'video',nodeId,projectId:projectIdAtStart,getProjectId:()=>projectIdRef.current,getNodes,getEdges,args:[prompt,resolution,modelName2,duration,apiBindingId,aspectRatioOverride],contract:retryContract});
          const rejectRoute=(localProblem,reason)=>{
            // A rejected re-submit must leave a running attempt attached.
            if (seedanceSourceNode?.data?.loading || (previousController && !previousController.signal?.aborted)) {
              showToast(reason);
              return;
            }
            ownRetry(recordLocalGenerationFailure({nodeId,projectId:projectIdAtStart,route:{...videoRoute,localProblem},reason,setNodes:setNodesRaw,updateTasks:updateTaskListRaw}));
            showToast(reason);
          };
          // Only a separately approved automation run may use the legacy provider.
          if (tianji && typeof execution?.tianjiParameters !== "function") {
            rejectRoute("missing_channel", "旧版真人模式已停用，请重新打开项目后选择即梦模型");
            return;
          }
          if (jimeng && !tianji) {
            const sources = new Set(flowEdgesSnapshot.filter(edge => edge.target === nodeId).map(edge => edge.source));
            if (generationCanvasSnapshot.nodes.some(node => sources.has(node.id) && wanjuanHasTianjiPortraitClaim(node.data)) ||
                seedanceSourceNode?.data?.selectedContextResources?.some?.(wanjuanHasTianjiPortraitClaim)) {
              rejectRoute("missing_protocol", "旧版人像素材不能直接用于即梦，请断开该参考并重新选择素材");
              return;
            }
          }
          const wrongNode = videoNodeMismatch(seedanceSourceNode?.type, modelName);
          if (wrongNode && !tianji) {
            rejectRoute("missing_protocol", wrongNode);
            return;
          }
          if (jimeng && !tianji && !relayVideo && !/^(?:doubao-)?seedance/i.test(modelName) &&
              videoModelRequestProfile.requestType !== "seedance-json") {
            rejectRoute("missing_protocol", "这个 SD 模型缺少对应渠道的请求配置，请重新检测模型");
            return;
          }
          if (tianji && seedanceSourceNode?.data?.relaySelection) {
            rejectRoute("missing_channel", "该任务不能混用其他渠道");
            return;
          }
          // Chain and layered runs pass the legacy size, while the button passes the tier.
          if (!aspectRatioOverride && seedanceSourceNode?.type === "videoNode" &&
              videoModelRequestProfile?.parameterModeLocked && videoModelRequestProfile.parameterMode === "ratio-quality") {
            const node = seedanceSourceNode.data;
            aspectRatioOverride = node.selectedAspectRatio || "16:9";
            resolution = node.selectedVideoQuality || node.selectedQuality || node.selectedResolution ||
              videoModelRequestProfile.parameterOptions?.qualities?.[0] || resolution;
          }
          const dimensions = videoModelRequestProfile?.parameterAdapter?.resolutionValueMode === "dimension";
          if (relayVideo && !dimensions) {
            const node = seedanceSourceNode.data;
            aspectRatioOverride ||= String(resolution).includes(":") ? resolution : node.size;
            if (String(resolution).includes(":")) resolution = node.selectedResolution || videoModelRequestProfile.parameterOptions?.qualities?.[0] || "720p";
          }
          if(seedanceSourceNode?.data?.relaySelection&&(!imported||execution?.submissionId)){
            rejectRoute('missing_channel','视频模型渠道不可用，请重新选择');
            return;
          }
          if (!isTianjiRoute&&videoModelContract.apiConfigId&&!videoConfig) {
            rejectRoute('missing_channel','视频模型绑定的渠道不存在');
            return;
          }
          if (!videoKey && !isTianjiRoute) {
            rejectRoute('missing_key','未配置视频模型 API Key');
            return;
          }
          const familyVideo = !imported && !isSeedanceNode && videoModelRequestProfile?.familyVideoControls === true;
          const ccLimits = familyVideo ? ccReferenceLimits(modelName) : undefined;
          if (dimensions && (relayVideo || videoModelRequestProfile?.catalogVideoControls) &&
              !/^[1-9]\d{2,3}x[1-9]\d{2,3}$/i.test(String(resolution))) {
            rejectRoute("missing_protocol", "当前接口要求精确分辨率，请选择宽度和高度");
            return;
          }
          if (familyVideo || videoModelRequestProfile?.catalogVideoControls) {
            const opts = videoModelRequestProfile.parameterOptions;
            const outside = (list, value) => Array.isArray(list) && list.length && !list.some(item =>
              String(item).toLowerCase() === String(value).trim().toLowerCase());
            if (outside(opts?.sizes, resolution) || outside(opts?.qualities, resolution) || outside(opts?.durations, duration) ||
                outside(opts?.aspectRatios, aspectRatioOverride || seedanceSourceNode?.data?.selectedAspectRatio || "16:9")) {
              rejectRoute("missing_protocol", "当前模型不支持这组比例、清晰度或时长，请重新选择");
              return;
            }
          }
          let videoTaskPromptForDiagnostics = prompt;
          if (videoModelContract.protocolConfigMissing || videoModelContract.protocolCategoryMismatch) {
            rejectRoute('missing_protocol','视频请求协议缺失或不匹配');
            return;
          }
          if (videoModelRequestProfile?.blockedReason) {
            showToast(videoModelRequestProfile.blockedReason);
            return;
          }
          if (!isSeedanceNode && seedanceSourceNode?.type !== `tongyiWanxiangNode` &&
              !videoModelRequestProfile?.requestType &&
              !(videoConfig?.protocolFormat && videoConfig.protocolFormat !== `auto`)) {
            rejectRoute('missing_protocol','视频请求协议缺失或不匹配');
            return;
          }
          if (isSeedanceNode && isSeedance25 && isDirectArk) {
            let seconds = Number(duration || seedanceSourceNode?.data?.selectedSeconds ||
              seedanceSourceNode?.data?.videoDurations?.split(/[\s,，、]+/)[0]?.trim() || 10);
            if (!Number.isInteger(seconds) || (seconds !== -1 && (seconds < 4 || seconds > 30))) {
              showToast(`Seedance 2.5 视频时长须为 4–30 秒，或选择自动时长`);
              return;
            }
          }
          // Only a locally valid replacement takes ownership of the node.
          const startedAt = Date.now();
          if(previousController&&!previousController.signal?.aborted)previousController.abort();
          abortControllersRef.current.delete(nodeId);
          videoRunTokens.set(nodeId,videoRunToken);
          updateTaskListRaw?.(tasks=>supersedeActiveNodeTasks(tasks,nodeId,startedAt,projectIdAtStart));
          (setNodes((nodes2) =>
              nodes2.map((node) =>
                node.id === nodeId ?
	                {
	                  ...node,
	                  data: {
	                    ...wanjuanClearProjectAssetBindingsFromData(node.data, [`videoUrl`, `thumbnailUrl`, `resultData`]),
	                    loading: true,
	                    manuallyStopped: false,
                    progress: 0,
                    taskId: undefined,
                    assistantFailedTaskId: undefined,
                    seedanceTaskId: undefined,
                    errorMessage: undefined,
                    videoUrl: undefined,
                    thumbnailUrl: undefined,
                    videoAspectRatio: undefined,
                    resultData: undefined,
                  },
                } :
                node,
              ),
            ),
            setEdges((edges2) =>
              edges2.map((edge) => (edge.target === nodeId ? {
                ...edge,
                animated: true
              } : edge)),
            ));
          try {
	          if (seedanceSourceNode?.data?.seedanceMode === `tianji` && generationCanvasSnapshot.portraitConflictCount > 0) {
	            console.warn(`Tianji portrait generation snapshot blocked`, {
	              portraitConflictCount: generationCanvasSnapshot.portraitConflictCount,
	              stalePortraitSnapshotCount: generationCanvasSnapshot.stalePortraitSnapshotCount,
	            });
	            throw Error(WANJUAN_TIANJI_PORTRAIT_SYNC_ERROR);
	          }
            showToast(`正在提交视频生成任务...`);
	            let edgesList = flowEdgesSnapshot,
	              nodes2 = generationCanvasSnapshot.nodes,
              incomingEdges = edgesList.filter((edge) => edge.target === nodeId),
              imageReferences = [],
              promptParts = [],
              videoReferences = [],
              seedanceAudioRefs = [],
              tongyiReferenceEntries = [],
              tongyiReferenceSeen = new Set(),
              wanjuanVideoReferenceSeen = new Set(),
              addVideoReferenceImage = (url, meta = {}) => {
                let seedanceMeta =
                    url && typeof url == `object` ?
                    {
                      ...url,
                      ...meta
                    } :
                    meta || {},
                  value = String(
                    url && typeof url == `object` ?
                    url.url || url.localPath || url.path || url.imageUrl || url.thumbnailUrl || `` :
                    url || ``,
                  ).trim(),
                  assetId = wanjuanNormalizeSeedanceAssetId(
                    seedanceMeta.seedanceAssetId || seedanceMeta.assetId,
                  ),
                  tianjiPortraitAssetId = String(seedanceMeta.tianjiPortraitAssetId || ``).trim(),
                  arkTrustedAssetId = String(seedanceMeta.arkTrustedAssetId || ``).replace(/^asset:\/\//i, ``).trim(),
                  entry = assetId ?
                  {
                    ...seedanceMeta,
                    url: value,
                    kind: `image`,
                    seedanceAssetId: assetId,
                  } :
                  tianjiPortraitAssetId ?
                  {
                    ...seedanceMeta,
                    url: value,
                    kind: `image`,
                    tianjiPortraitAssetId,
                  } :
                  arkTrustedAssetId || Object.keys(seedanceMeta).length > 0 ?
                  {
                    ...seedanceMeta,
                    url: value,
                    kind: `image`,
                    arkTrustedAssetId: arkTrustedAssetId || undefined,
                  } :
                  value;
                if (!value && !assetId && !tianjiPortraitAssetId && !arkTrustedAssetId) return;
                let existingIndex = imageReferences.findIndex((reference) => {
                  if (typeof reference == `string`) return !tianjiPortraitAssetId && !assetId && !arkTrustedAssetId && value && reference === value;
                  if (tianjiPortraitAssetId) return String(reference?.tianjiPortraitAssetId || ``).trim() === tianjiPortraitAssetId;
                  if (assetId) return wanjuanNormalizeSeedanceAssetId(reference?.seedanceAssetId || reference?.assetId) === assetId;
                  if (arkTrustedAssetId) return String(reference?.arkTrustedAssetId || ``).replace(/^asset:\/\//i, ``).trim() === arkTrustedAssetId;
                  return Boolean(value) && String(reference?.url || ``).trim() === value;
                });
                if (existingIndex >= 0) {
                  (assetId || tianjiPortraitAssetId || arkTrustedAssetId || Object.keys(seedanceMeta).length > 0) && (imageReferences[existingIndex] = entry);
                  return;
                }
                let seenKey = assetId ? `image:asset:${assetId}` : tianjiPortraitAssetId ? `image:tianji-asset:${tianjiPortraitAssetId}` : arkTrustedAssetId ? `image:ark-asset:${arkTrustedAssetId}` : `image:${value}`;
                if (wanjuanVideoReferenceSeen.has(seenKey)) return;
                wanjuanVideoReferenceSeen.add(seenKey);
                imageReferences.push(entry);
                tongyiAddReference(value, `image`);
              },
              addVideoReferenceVideo = (url) => {
                let value = String(url || ``).trim();
                if (!value || wanjuanVideoReferenceSeen.has(`video:${value}`)) return;
                wanjuanVideoReferenceSeen.add(`video:${value}`);
                videoReferences.push(value);
                tongyiAddReference(value, `video`);
              },
              tongyiAddReference = (url, kind = `image`) => {
                let trimmedUrl = String(url || ``).trim();
                if (!trimmedUrl || tongyiReferenceSeen.has(trimmedUrl)) return;
                tongyiReferenceSeen.add(trimmedUrl);
                tongyiReferenceEntries.push({
                  url: trimmedUrl,
                  kind,
                });
              };
            if (seedanceSourceNode?.data?.seedanceMode === `tianji`) {
              let stored = await wanjuanTianjiStorageGet([`tianjiSeedanceAssets`]),
                cachedAssets = stored?.tianjiSeedanceAssets || {},
                recoveredNodes = new Map();
              incomingEdges.forEach((edge) => {
                let sourceNode = nodes2.find((node) => node.id === edge.source);
                if (!sourceNode || !wanjuanHasTianjiPortraitClaim(sourceNode.data) || String(sourceNode.data?.tianjiPortraitAssetId || ``).trim()) return;
                let resolved = wanjuanTianjiResolvePortraitAssetForNodeData(sourceNode.data, cachedAssets);
                let recoveredData = wanjuanRecoverTianjiPortraitNodeData(sourceNode.data, resolved);
                if (!recoveredData) return;
                recoveredNodes.set(sourceNode.id, {
                  ...sourceNode,
                  data: recoveredData,
                });
              });
              if (recoveredNodes.size) {
                nodes2 = nodes2.map((node) => recoveredNodes.get(node.id) || node);
                setNodes((current) => current.map((node) => recoveredNodes.get(node.id) || node));
              }
            }
            incomingEdges.forEach((edge) => {
              let sourceNode = nodes2.find((node) => node.id === edge.source);
	              let sourceReferenceMedia = sourceNode ?
	                wanjuanCollectNodeReferenceMedia(sourceNode, edge.sourceHandle) :
	                { images: [], videos: [] };
              let sourceTianjiBindingStatus = String(sourceNode?.data?.tianjiPortraitBindingStatus || ``).trim().toLowerCase(),
                sourceTianjiPortraitAssetId = String(sourceNode?.data?.tianjiPortraitAssetId || ``).trim(),
                sourceHasTianjiPortraitClaim = Boolean(sourceNode?.data?.tianjiPortraitAssetId || sourceNode?.data?.isTianjiPortrait),
                sourceIsTianjiPortrait = Boolean(sourceNode?.data?.sourceOrigin === `tianji-portrait` || sourceNode?.data?.source === `tianji-portrait` || sourceNode?.data?.type === `image/tianji-portrait`);
              if (seedanceSourceNode?.data?.seedanceMode === `tianji` && sourceHasTianjiPortraitClaim && !sourceIsTianjiPortrait)
                throw Error(`这张图片没有可验证的天玑 Active 素材来源，请从天玑人像库重新选择`);
              if (seedanceSourceNode?.data?.seedanceMode === `tianji` && sourceIsTianjiPortrait && (sourceTianjiBindingStatus !== `ready` || !sourceTianjiPortraitAssetId)) {
                let fallbackMessage =
                  sourceTianjiBindingStatus === `reviewing` ?
                  `天玑人像正在审核中，请等待审核完成后再生成` :
                  sourceTianjiBindingStatus === `failed` ?
                  `天玑人像绑定失败，请手动从天玑人像库选择后再生成` :
                  sourceTianjiBindingStatus === `pending` ?
                  `天玑人像还没有绑定素材库最终 ID，请稍后刷新天玑人像库后再生成` :
                  sourceTianjiBindingStatus !== `ready` ?
                  `天玑人像缺少 Active 状态证明，请刷新人像库后重新选择` :
                  `天玑人像缺少最终素材 ID，请刷新人像库后重新选择`;
                throw Error(sourceNode.data.tianjiPortraitBindingMessage || fallbackMessage);
              }
              if (seedanceSourceNode?.data?.seedanceMode === `tianji` && sourceNode && wanjuanHasTianjiPortraitClaim(sourceNode.data)) {
                return;
              }
              if (sourceNode?.data?.seedanceAssetId) {
                addVideoReferenceImage(wanjuanSeedanceAssetUrl(sourceNode.data.seedanceAssetId), {
                  seedanceAssetId: sourceNode.data.seedanceAssetId,
                  virtualPortraitId: sourceNode.data.virtualPortraitId,
                  isSeedanceVirtualPortrait: true,
                  sourceOrigin: sourceNode.data.sourceOrigin || `seedance-virtual-portrait`,
                });
                return;
              }
	              if (sourceNode) {
	                let {
	                  images: images,
	                  videos: videos
	                } = sourceReferenceMedia;
                ![`imageNode`, `promptNode`, `gridMergeNode`].includes(sourceNode.type) &&
                  (images || []).forEach((image) => addVideoReferenceImage(image, { sourceNodeId: sourceNode.id }));
                (videos || []).forEach(addVideoReferenceVideo);
              }
              if (
                sourceNode &&
                (sourceNode.type === `imageNode` ||
                  sourceNode.type === `promptNode` ||
                  sourceNode.type === `gridMergeNode`) &&
                (sourceReferenceMedia.images.length > 0 || sourceNode.data.seedanceAssetId)
              ) {
	                let imageUrl = sourceNode.data.imageUrl || ``,
	                  sourceReferenceImages = sourceReferenceMedia.images || [],
                  arkReferenceMeta = {
                    arkTrustedAssetId: sourceNode.data.arkTrustedAssetId,
                    arkTrustedAssetGroupId: sourceNode.data.arkTrustedAssetGroupId,
                    arkTrustedAssetContentHash: sourceNode.data.arkTrustedAssetContentHash,
                    arkTrustedAssetSourceUrl: sourceNode.data.arkTrustedAssetSourceUrl,
                    arkTrustedAssetStatus: sourceNode.data.arkTrustedAssetStatus,
                    nodeId: sourceNode.id,
                    sourceNodeId: sourceNode.id,
                    label: sourceNode.data.label,
                    localPath: sourceNode.data.localPath || sourceNode.data.filePath,
                    filename: sourceNode.data.originalName,
                  };
                sourceNode.data.seedanceAssetId ?
                  addVideoReferenceImage(wanjuanSeedanceAssetUrl(sourceNode.data.seedanceAssetId), {
                    seedanceAssetId: sourceNode.data.seedanceAssetId,
                    virtualPortraitId: sourceNode.data.virtualPortraitId,
                    isSeedanceVirtualPortrait: sourceNode.data.isSeedanceVirtualPortrait,
                    sourceOrigin: sourceNode.data.sourceOrigin,
                  }) :
                  sourceNode.data.tianjiPortraitAssetId ?
                  addVideoReferenceImage(imageUrl, {
                    ...arkReferenceMeta,
                    tianjiPortraitAssetId: sourceNode.data.tianjiPortraitAssetId,
                    tianjiPortraitGroupType: sourceNode.data.tianjiPortraitGroupType,
                    tianjiPortraitPreviewUrl: sourceNode.data.tianjiPortraitPreviewUrl,
                    tianjiPortraitBindingStatus: sourceNode.data.tianjiPortraitBindingStatus,
                    tianjiPortraitBindingMessage: sourceNode.data.tianjiPortraitBindingMessage,
                    isTianjiPortrait: true,
                    sourceOrigin: sourceNode.data.sourceOrigin || `tianji-portrait`,
                  }) :
	                  wanjuanAppendConnectedImageReferences(sourceReferenceImages, addVideoReferenceImage, {
	                    ...arkReferenceMeta,
	                    seedanceAssetId: sourceNode.data.seedanceAssetId,
	                    virtualPortraitId: sourceNode.data.virtualPortraitId,
	                    isSeedanceVirtualPortrait: sourceNode.data.isSeedanceVirtualPortrait,
	                  });
              } else if (
                sourceNode &&
	                (sourceNode.type === `videoNode` || sourceNode.type === `videoExtractNode` || sourceNode.type === `videoFaceBlurNode`) &&
                sourceNode.data.videoUrl
              ) {
                let videoUrl = sourceNode.data.videoUrl;
                addVideoReferenceVideo(videoUrl);
              } else if (sourceNode && sourceNode.type === `audioNode` && sourceNode.data.audioUrl) {
                let audioUrl = sourceNode.data.audioUrl;
                seedanceAudioRefs.push(audioUrl);
              } else if (
                sourceNode &&
                sourceNode.type === `videoExtractNode` &&
                sourceNode.data.allExtractedImages
              )
                if (edge.sourceHandle && edge.sourceHandle.startsWith(`frame-`)) {
                  let frameIndex = parseInt(edge.sourceHandle.replace(`frame-`, ``), 10);
                  if (!(sourceNode.data.hiddenIndices || []).includes(frameIndex)) {
                    let extractedImages = sourceNode.data.allExtractedImages;
                    extractedImages && extractedImages[frameIndex] && addVideoReferenceImage(extractedImages[frameIndex]);
                  }
                } else
                  sourceNode.data.extractedImages.forEach((image) => {
                    addVideoReferenceImage(image);
                  });
              if (sourceNode && sourceNode.type === `customNode` && sourceNode.data.resultData) {
                let resultData = sourceNode.data.resultData;
                sourceNode.data.config?.outputType === `image` ?
                  Array.isArray(resultData) ?
                  resultData.forEach((item) => {
                    typeof item == `string` && addVideoReferenceImage(item);
                  }) :
                  typeof resultData == `string` && addVideoReferenceImage(resultData) :
                  sourceNode.data.config?.outputType === `text` &&
	                  promptParts.push(
	                    typeof resultData == `object` ?
	                    JSON.stringify(resultData, null, 2) :
	                    String(resultData),
	                  );
	              } else
	                sourceNode && sourceNode.type === `textNode` && sourceNode.data.text && promptParts.push(sourceNode.data.text);
	            });
	            let matchedNodeForUpdate = nodes2.find((node) => node.id === nodeId);
	            const tianjiManualPortraitInputs = seedanceSourceNode?.data?.seedanceMode === `tianji`
	              ? wanjuanCollectTianjiManualPortraitInputs({
	                  nodes: nodes2,
	                  incomingEdges,
	                  contextResources: matchedNodeForUpdate?.data?.selectedContextResources,
	                })
	              : null;
	            matchedNodeForUpdate &&
	              matchedNodeForUpdate.data.selectedContextResources &&
	              matchedNodeForUpdate.data.selectedContextResources.forEach((resource, resourceIndex) => {
	                if (tianjiManualPortraitInputs?.claimedContextIndexes.has(resourceIndex)) return;
	                wanjuanResourceKind(resource) === `image` ?
	                  addVideoReferenceImage(resource) :
	                  wanjuanResourceKind(resource) === `video` ?
	                  addVideoReferenceVideo(resource.url || resource.localPath || resource.path) :
	                  wanjuanResourceKind(resource) === `audio` &&
	                  seedanceAudioRefs.push(resource.url || resource.localPath || resource.path);
              });
              if (ccLimits && (imageReferences.length > ccLimits[0] || videoReferences.length > ccLimits[1] ||
                  seedanceAudioRefs.length > ccLimits[2])) {
                throw Error("该模型不支持这组参考素材，请减少素材数量或切换模型");
              }
              if (videoModelRequestProfile?.mediaConditioningSupported === false &&
                  (imageReferences.length || videoReferences.length || seedanceAudioRefs.length)) {
                throw Error(videoModelRequestProfile.mediaBlockedReason || `当前协议不支持参考素材`);
              }
	            // Take the snapshots only after connected/context resources have all been collected.
	            // Otherwise resources added from the context picker are omitted from Tianji payloads.
	            let filteredTianjiImageReferences = wanjuanFilterTianjiPortraitPreviews(
	                imageReferences,
	                tianjiManualPortraitInputs?.portraitPreviewUrls,
	                tianjiManualPortraitInputs?.claimedSourceNodeIds,
	              ),
	              seedanceConnectedImageRefs = filteredTianjiImageReferences.references,
	              seedanceConnectedVideoRefs = [...videoReferences],
	              seedanceConnectedAudioRefs = [...seedanceAudioRefs],
	              seedanceConnectedPortraitAssetIds = [...(tianjiManualPortraitInputs?.portraitAssetIds || [])],
	              seedanceReviewedPortraitResidualCount =
	                Number(tianjiManualPortraitInputs?.reviewedPortraitResidualCount || 0) +
	                Number(filteredTianjiImageReferences.reviewedPortraitResidualCount || 0);
            if (seedanceSourceNode?.type === `tongyiWanxiangNode`) {
              let tongyiMode =
                  seedanceSourceNode?.data?.tongyiWanxiangMode || `text-to-video`,
                tongyiPrompt =
                promptParts.length > 0 ?
                `${promptParts.join(`
`)}\n${prompt}` :
                prompt,
                tongyiSize = normalizeVideoAspectRatioValue(
                  resolution || seedanceSourceNode?.data?.size || `16:9`,
                  seedanceSourceNode?.data?.selectedResolution || `1280x720`,
                ),
                tongyiDuration =
                parseInt(
                  String(
                    duration ||
                    seedanceSourceNode?.data?.selectedSeconds ||
                    seedanceSourceNode?.data?.videoDurations
                    ?.split(/[\s,，、]+/)[0]
                    ?.trim() ||
                    2,
                  ),
                  10,
                ) || 2,
                tongyiUploadMode =
                seedanceSourceNode?.data?.seedanceUploadMode ||
                seedanceUploadMode ||
                `public`,
                tongyiTosConfig =
                seedanceSourceNode?.data?.tosConfig || tosConfig || {},
                tongyiCustomUploadConfig =
                seedanceSourceNode?.data?.customPublicUploadConfig ||
                customPublicUploadConfig ||
                {},
                tongyiQiniuConfig =
                seedanceSourceNode?.data?.qiniuConfig ||
                qiniuConfig ||
                {},
                tongyiNormalizePublicMediaUrl = async (url, mediaKind = `image`) => {
                  if (typeof url != `string`) return ``;
                  let trimmedUrl = url.trim();
                  if (!trimmedUrl) return ``;
                  if (/^https?:\/\//i.test(trimmedUrl)) return trimmedUrl;
                  if (
                    !window.wanjuanDesktop ||
                    (typeof window.wanjuanDesktop.uploadPublicMedia != `function` &&
                      typeof window.wanjuanDesktop.uploadTosMedia != `function` &&
                      typeof window.wanjuanDesktop.uploadCustomPublicMedia != `function`)
                  )
                    throw Error(`通义万相参考${mediaKind === `video` ? `视频` : mediaKind === `audio` ? `音频` : `图片`}必须是公网 URL`);
                  let fileName = `${String(modelName || `wanxiang`).replace(/[^a-z0-9_-]+/gi, `-`)}-${mediaKind}-${Date.now()}`,
                    uploadStrategies = [];
                  tongyiUploadMode === `custom` &&
                    /^https?:\/\//i.test(String(tongyiCustomUploadConfig?.endpoint || ``)) &&
                    typeof window.wanjuanDesktop.uploadCustomPublicMedia == `function` &&
                    uploadStrategies.push({
                      label: `自定义公网直链`,
                      run: () =>
                        window.wanjuanDesktop.uploadCustomPublicMedia({
                          url: trimmedUrl,
                          kind: mediaKind,
                          filename: fileName,
                          customUpload: tongyiCustomUploadConfig,
                        }),
                    });
                  tongyiUploadMode === `qiniu` &&
                    String(tongyiQiniuConfig?.accessKey || tongyiQiniuConfig?.accessKeyId || ``).trim() &&
                    String(tongyiQiniuConfig?.secretKey || tongyiQiniuConfig?.secretAccessKey || ``).trim() &&
                    String(tongyiQiniuConfig?.bucket || ``).trim() &&
                    String(tongyiQiniuConfig?.endpoint || ``).trim() &&
                    typeof window.wanjuanDesktop.uploadQiniuMedia == `function` &&
                    uploadStrategies.push({
                      label: `七牛云`,
                      run: () =>
                        window.wanjuanDesktop.uploadQiniuMedia({
                          url: trimmedUrl,
                          kind: mediaKind,
                          filename: fileName,
                          qiniu: tongyiQiniuConfig,
                        }),
                    });
                  String(tongyiTosConfig?.accessKeyId || tongyiTosConfig?.accessKey || ``).trim() &&
                    String(tongyiTosConfig?.secretAccessKey || tongyiTosConfig?.secretKey || ``).trim() &&
                    String(tongyiTosConfig?.bucket || ``).trim() &&
                    typeof window.wanjuanDesktop.uploadTosMedia == `function` &&
                    uploadStrategies.push({
                      label: `火山 TOS`,
                      run: () =>
                        window.wanjuanDesktop.uploadTosMedia({
                          url: trimmedUrl,
                          kind: mediaKind,
                          filename: fileName,
                          tos: tongyiTosConfig,
                        }),
                    });
                  typeof window.wanjuanDesktop.uploadPublicMedia == `function` &&
                    uploadStrategies.push({
                      label: `公网临时链接`,
                      run: () =>
                        window.wanjuanDesktop.uploadPublicMedia({
                          url: trimmedUrl,
                          kind: mediaKind,
                          filename: fileName,
                        }),
                    });
                  let errors = [];
                  for (let strategy of uploadStrategies)
                    try {
                      showToast(`正在上传通义万相参考${mediaKind === `video` ? `视频` : mediaKind === `audio` ? `音频` : `图片`}到${strategy.label}...`);
                      let uploadResult = await upload(() => strategy.run());
                      if (uploadResult?.ok && uploadResult.url) return uploadResult.url;
                      errors.push(`${strategy.label}: ${uploadResult?.error || `上传失败`}`);
                    } catch (error) {
                      errors.push(`${strategy.label}: ${error?.message || error}`);
                    }
                  throw Error(
                    errors.length > 0 ?
                    `通义万相参考${mediaKind === `video` ? `视频` : mediaKind === `audio` ? `音频` : `图片`}上传失败：${errors.join(`；`)}` :
                    `通义万相参考${mediaKind === `video` ? `视频` : mediaKind === `audio` ? `音频` : `图片`}上传失败`,
                  );
                };
              if (!tongyiPrompt.trim())
                throw Error(`请输入通义万相提示词`);
              // 通义万相用节点按当前模式选择的模型，而不是全局视频模型（否则会回退成 grok 默认，导致中转站收到 grok-* 模型）
              let tongyiModelListText =
                  tongyiMode === `reference-image-to-video` ? seedanceSourceNode?.data?.tongyiWanxiangReferenceImageModels :
                  tongyiMode === `image-to-video` ? seedanceSourceNode?.data?.tongyiWanxiangImageModels :
                  tongyiMode === `video-edit` ? seedanceSourceNode?.data?.tongyiWanxiangEditModels :
                  seedanceSourceNode?.data?.tongyiWanxiangTextModels,
                tongyiModelList = String(tongyiModelListText || ``).split(/[\n,，、]+/).map((item) => item.trim()).filter(Boolean),
                tongyiSelectedModel = String(seedanceSourceNode?.data?.selectedModel || ``).trim(),
                tongyiModelName = tongyiSelectedModel && tongyiModelList.includes(tongyiSelectedModel) ? tongyiSelectedModel : tongyiModelList[0] || tongyiSelectedModel;
              if (!tongyiModelName)
                throw Error(`请先在「设置 → 通义万相」里为当前模式配置模型（该模式的模型列表为空）`);
              modelName = tongyiModelName;
              let formData = new FormData();
              formData.append(`model`, modelName);
              formData.append(`prompt`, tongyiPrompt);
              if (
                tongyiMode === `reference-image-to-video` ||
                tongyiMode === `image-to-video` ||
                tongyiMode === `video-edit`
              ) {
                // input_reference 图片和视频都可以：统一转公网直链后,用英文逗号分隔的数组传
                // 参考项可能是字符串URL,也可能是对象(如已绑定天玑素材),统一取出 url 字符串
                let refUrlOf = (r) => (typeof r === `string` ? r : r?.url || ``);
                if (tongyiMode === `video-edit` && !videoReferences.length && !imageReferences.length)
                  throw Error(`视频编辑需要连接参考图片或视频节点`);
                let reference =
                  tongyiMode === `video-edit` ?
                  videoReferences[0] || imageReferences[0] :
                  tongyiMode === `image-to-video` ?
                  imageReferences[0] || videoReferences[0] :
                  tongyiReferenceEntries[0]?.url || imageReferences[0] || videoReferences[0];
                if (!reference && tongyiMode !== `video-edit`)
                  throw Error(`当前通义万相模式需要连接至少一张参考图`);
                if (tongyiMode === `reference-image-to-video` || tongyiMode === `video-edit`) {
                  let referenceEntries =
                    tongyiMode === `video-edit` ?
                    [
                      ...videoReferences.map((r) => ({ url: refUrlOf(r), kind: `video` })),
                      ...imageReferences.map((r) => ({ url: refUrlOf(r), kind: `image` })),
                    ] :
                    tongyiReferenceEntries.length > 0 ? tongyiReferenceEntries : [{
                      url: refUrlOf(reference),
                      kind: videoReferences.includes(reference) ? `video` : `image`,
                    }],
                    referenceUrls = [];
                  for (let entry of referenceEntries) {
                    let normalizedUrl = await tongyiNormalizePublicMediaUrl(refUrlOf(entry.url), entry.kind || `image`);
                    normalizedUrl && referenceUrls.push(normalizedUrl);
                  }
                  if (referenceUrls.length === 0)
                    throw Error(`当前通义万相模式需要连接至少一张参考图或视频`);
                  formData.append(`input_reference`, referenceUrls.join(`,`));
                } else
                  formData.append(
                    `input_reference`,
                    await tongyiNormalizePublicMediaUrl(
                      refUrlOf(reference),
                      videoReferences.includes(reference) ? `video` : `image`,
                    ),
                  );
              }
              if (seedanceAudioRefs[0]) {
                let audioUrl = await tongyiNormalizePublicMediaUrl(
                  seedanceAudioRefs[0],
                  `audio`,
                );
                formData.append(
                  tongyiMode === `text-to-video` ? `audio_url` : `input_audio`,
                  audioUrl,
                );
              }
              (tongyiMode === `text-to-video` ||
                tongyiMode === `reference-image-to-video`) &&
                formData.append(`size`, tongyiSize);
              formData.append(`seconds`, String(tongyiDuration));
              tongyiMode !== `reference-image-to-video` &&
                formData.append(`prompt_extend`, `true`);
              tongyiMode === `video-edit` && formData.append(`watermark`, `false`);
              let apiUrl = videoBuildApiUrl(videoBaseUrl, `/v1/videos`),
                abortController = new AbortController();
              abortControllersRef.current.set(nodeId, abortController);
              console.info(
                `Sending Tongyi Wanxiang request: ${safeStringifyRequestForLog({
                  modelName: modelName,
                  mode: tongyiMode,
                  submitUrl: apiUrl,
                  size: tongyiSize,
                  seconds: tongyiDuration,
                })}`,
              );
              let response = await submit(() => fetch(apiUrl, {
                method: `POST`,
                headers: {
                  Authorization: `Bearer ${videoKey}`
                },
                body: formData,
                signal: abortController.signal,
              }));
              if (!response.ok) {
                let errorMessage = `API 请求失败: ${response.status} ${response.statusText}`;
                try {
                  let errorData = await response.json();
                  errorMessage =
                    errorData.error && errorData.error.message ?
                    `API 请求失败: ${response.status} - ${errorData.error.message}` :
                    errorData.message ?
                    `API 请求失败: ${response.status} - ${errorData.message}` :
                    `API 请求失败: ${response.status} - ${serializeErrorPreview(errorData)}`;
                } catch {
                  try {
                    let errorText = await response.text();
                    errorMessage = `API 请求失败: ${response.status} - ${serializeErrorPreview(errorText)}`;
                  } catch {}
                }
                throw Error(errorMessage);
              }
              let responseData = await response.json();
              if (responseData.error) throw Error(responseData.error.message || `提交任务失败`);
              let taskId =
                responseData.id ||
                responseData.task_id ||
                responseData.taskId ||
                responseData.data?.id ||
                responseData.data?.task_id ||
                responseData.data?.taskId;
              if (!taskId) throw Error(`通义万相提交成功但未返回任务 ID`);
              createdVideoTaskId = taskId;
              (updateTaskList &&
                updateTaskList((tasks) => [
                  ...tasks,
                  {
                    id: taskId,
                    type: `video`,
                    provider: `tongyi-wanxiang`,
                    apiBaseUrl: videoBaseUrl,
                    apiConfigId: videoConfig?.id,
                    ...recordedFailureRoute(videoRoute),
                    modelName: modelName,
                    projectId: projectIdAtStart,
                    nodeId: nodeId,
                    clientSubmissionId: execution?.submissionId,
                    status: `pending`,
                    progress: 0,
                    createdAt: Date.now(),
                    prompt: prompt,
                  },
                ]),
                setNodes((nodes3) =>
                  nodes3.map((node) =>
                    node.id === nodeId ?
	                    {
	                      ...node,
	                      data: {
	                        ...wanjuanClearProjectAssetBindingsFromData(node.data, [`videoUrl`, `thumbnailUrl`, `resultData`]),
	                        taskId: taskId,
	                        videoUrl: undefined,
	                        thumbnailUrl: undefined,
	                        resultData: undefined
	                      }
	                    } :
                    node,
                  ),
	                ),
	                await persistVideoNodeState({}, {
	                  taskId: taskId,
	                  videoUrl: undefined,
	                  thumbnailUrl: undefined,
	                  resultData: undefined
	                }, {
	                  clearProjectAssetBindings: [`videoUrl`, `thumbnailUrl`, `resultData`]
	                }),
                localStorage.setItem(dailyLimitKey, (edgesList + 1).toString()),
                setDailyGenerationCount(edgesList + 1),
                showToast(`通义万相任务提交成功，正在生成中...`));
              let isDone = false,
                pollCount = 0,
                errorCount = 0,
                timeoutMs = Math.max(5e3, (Number(timeoutSeconds) || 600) * 1e3),
                startTime = Date.now(),
                maxPolls = Math.max(1, Math.ceil(timeoutMs / Math.max(Number(pollIntervalMs) || 3e3, 500)));
              for (; !isDone;) {
                if (abortController.signal.aborted) throw Error(`生成已取消`);
                if (Date.now() - startTime >= timeoutMs)
                  throw Error(`通义万相视频生成超时，请在设置中增大全局异步轮询最大时长后重试`);
                (await new Promise((resolve) => setTimeout(resolve, pollIntervalMs)),
                  pollCount++,
                  pollCount % 120 == 0 &&
                  pollCount < maxPolls &&
                  showToast(`通义万相视频生成仍在进行中，请耐心等待...`));
                try {
                  let pollResponse = await fetch(videoBuildApiUrl(videoBaseUrl, `/v1/videos/${taskId}`), {
                    headers: {
                      Authorization: `Bearer ${videoKey}`
                    },
                  });
                  if (!pollResponse.ok) throw Error(`Polling failed: ${pollResponse.status}`);
                  let pollData = await pollResponse.json(),
                    status = String(pollData.status || pollData.data?.status || ``)
                    .trim()
                    .toLowerCase(),
                    tongyiVideoUrl =
                    pollData.video_url ||
                    pollData.videoUrl ||
                    pollData.data?.video_url ||
                    pollData.data?.videoUrl ||
                    pollData.output?.video_url ||
                    pollData.output?.videoUrl ||
                    pollData.result?.video_url ||
                    pollData.result?.videoUrl ||
                    pollData.url,
                    tongyiProgress =
                    pollData.progress !== undefined && pollData.progress !== null ?
                    parseInt(pollData.progress) :
                    pollData.data?.progress !== undefined && pollData.data?.progress !== null ?
                    parseInt(pollData.data.progress) :
                    Math.min(99, pollCount * 2);
                  if (isProviderVideoCancellation(status)) throw new ProviderVideoCancelled();
                  if ([`failed`, `failure`, `error`, `fail`, `rejected`].includes(status)) throw Error(`[TONGYI_TASK_FAILED]${extractVideoTaskErrorHelper(pollData)}`);
                  if (
                    ((errorCount = 0),
                      [`completed`, `success`, `succeeded`, `done`].includes(
                        status,
                      ) || tongyiVideoUrl)
                  ) {
                    isDone = true;
                    let videoUrl =
                      typeof tongyiVideoUrl == `string` ?
                      tongyiVideoUrl.replace(/[`\s]/g, ``) :
                      ``;
                    if (!videoUrl) throw Error(`通义万相任务已完成，但未返回视频地址`);
                    updateTaskList &&
                      updateTaskList((nodes3) =>
                        nodes3.map((node) =>
                          node.id === taskId ?
                          {
                            ...node,
                            status: `completed`,
                            progress: 100,
                            resultUrl: videoUrl,
                          } :
                          node,
                        ),
                      );
                    let width = 320,
                      height = 320,
                      tongyiNodeRatio = null,
                      sizeMatch = String(tongyiSize || `16:9`)
                      .trim()
                      .match(/^(\d+(?:\.\d+)?)\s*[:xX\/]\s*(\d+(?:\.\d+)?)$/);
                    if (sizeMatch) {
                      let ratioWidth = Number(sizeMatch[1]),
                        ratioHeight = Number(sizeMatch[2]);
                      if (!isNaN(ratioWidth) && !isNaN(ratioHeight) && ratioHeight > 0) {
                        let ratio = ratioWidth / ratioHeight;
                        (tongyiNodeRatio = `${ratioWidth} / ${ratioHeight}`),
                        ratio > 1 ?
                          ((width = Math.min(600, Math.max(320, 360 * ratio))),
                            (height = width / ratio)) :
                          ratio < 1 ?
                          ((height = 420), (width = height * ratio)) :
                          ((height = 320), (width = height));
                      }
                    }
                    (setNodes((nodes3) =>
                        nodes3.map((node) =>
                          node.id === nodeId ?
                          {
                            ...node,
                            style: {
                              ...node.style,
                              width: width,
                              height: height + 24
	                            },
	                            data: {
	                              ...wanjuanClearProjectAssetBindingsFromData(node.data, [`videoUrl`, `thumbnailUrl`, `resultData`]),
	                              videoUrl: videoUrl,
                              videoAspectRatio: tongyiNodeRatio,
                              loading: false,
                              progress: 100,
                              errorMessage: undefined,
                            },
                          } :
                          node,
                        ),
                      ),
                      await persistVideoNodeState({
                        width: width,
                        height: height + 24
                      }, {
                        videoUrl: videoUrl,
                        videoAspectRatio: tongyiNodeRatio,
                        loading: false,
	                        progress: 100,
	                        errorMessage: undefined,
	                      }, {
	                        clearProjectAssetBindings: [`videoUrl`, `thumbnailUrl`, `resultData`]
	                      }),
                      setEdges((edges2) =>
                        edges2.map((edge) => (edge.target === nodeId ? {
                          ...edge,
                          animated: false
                        } : edge)),
                      ),
                      addGeneratedAsset && videoUrl && addGeneratedAsset(videoUrl, `video`, `generated`),
                      showToast(`通义万相视频生成成功！`));
                    break;
                  }
                  tongyiProgress = Math.min(
                    99,
                    Math.max(0, isNaN(tongyiProgress) ? pollCount * 2 : tongyiProgress),
                  );
                  (updateTaskList &&
                    updateTaskList((nodes3) =>
                      nodes3.map((node) =>
                        node.id === taskId ?
                        updateTaskRunningProgress(node, tongyiProgress) :
                        node,
                      ),
                    ),
                    setNodes((nodes3) =>
                      nodes3.map((node) =>
                        node.id === nodeId ?
                        {
                          ...node,
                          data: {
                            ...node.data,
                            progress: tongyiProgress
                          }
                        } :
                        node,
                      ),
                    ));
                } catch (error) {
                  if (error instanceof ProviderVideoCancelled) throw error;
                  if (
                    (console.warn(`Tongyi Wanxiang polling error.`),
                      error?.message &&
                      error.message.startsWith(`[TONGYI_TASK_FAILED]`))
                  )
                    throw Error(error.message.replace(`[TONGYI_TASK_FAILED]`, ``));
                  (errorCount++,
                    errorCount === 5 &&
                    showToast(`通义万相状态查询暂时失败，仍会继续重试...`));
                }
              }
              return;
            }
            if (isSeedanceNode) {
              if (seedanceSourceNode?.data?.seedanceMode === `tianji`) {
                await wanjuanRunTianjiSeedanceVideo({
                  execution,
                  nodeId: nodeId,
                  prompt: prompt,
                  extraPrompts: promptParts,
                  selectedSize: resolution,
                  selectedDuration: duration,
                  sourceNode: seedanceSourceNode,
	                  imageRefs: seedanceConnectedImageRefs,
	                  portraitAssetIds: seedanceConnectedPortraitAssetIds,
	                  reviewedPortraitClaimCount: tianjiManualPortraitInputs?.reviewedPortraitClaimCount || 0,
	                  reviewedPortraitResidualCount: seedanceReviewedPortraitResidualCount,
	                  portraitConflictCount: generationCanvasSnapshot.portraitConflictCount,
	                  reviewedPortraitPreviewUrls: [...(tianjiManualPortraitInputs?.portraitPreviewUrls || [])],
                  videoRefs: seedanceConnectedVideoRefs,
                  audioRefs: seedanceConnectedAudioRefs,
                  updateNodes: setNodes,
                  updateEdges: setEdges,
                  updateGlobalTasks: updateTaskList,
                  addTransitResource: addGeneratedAsset,
                  showToast: showToast,
                  abortControllers: abortControllersRef,
                  pollingInterval: pollIntervalMs,
                  maxPollingDuration: timeoutSeconds,
                  projectIdAtStart: projectIdAtStart,
                  persistVideoNodeState: persistVideoNodeState,
                  dailyKey: dailyLimitKey,
                  dailyCount: edgesList,
                  setDailyCount: setDailyGenerationCount,
                });
                return;
              }
              let seedancePrompt =
	                promptParts.length > 0 ?
	                `${promptParts.join(`
	`)}\n${prompt}` :
	                prompt,
	                seedanceApiPrompt = wanjuanNormalizeMentionTokensForApi(seedancePrompt),
	                seedanceRatio = /^\d+(?:\.\d+)?:\d+(?:\.\d+)?$/.test(String(aspectRatioOverride || "")) ?
                String(aspectRatioOverride) : String(resolution || ``).includes(`:`) ?
                String(resolution) :
                ((size) => {
                  let [width, height] = String(size || ``)
                    .split(`x`)
                    .map((size2) => parseInt(size2, 10));
                  if (isNaN(width) || isNaN(height) || width <= 0 || height <= 0) return `16:9`;
                  let gcd = (gcdNumA, gcdNumB) => (gcdNumB === 0 ? gcdNumA : gcd(gcdNumB, gcdNumA % gcdNumB)),
                    gcd2 = gcd(width, height);
                  return `${width / gcd2}:${height / gcd2}`;
                })(resolution),
                seedanceResolution =
                seedanceSourceNode?.data?.selectedResolution ||
                seedanceSourceNode?.data?.seedanceResolutions
                ?.split(/[\s,，、]+/)[0]
                ?.trim() ||
                ((resolution2) => {
                  let [width, height] = String(resolution2 || ``)
                    .split(`x`)
                    .map((resolution3) => parseInt(resolution3, 10));
                  return !isNaN(width) && !isNaN(height) && Math.max(width, height) >= 1920 ?
                    `1080p` :
                    `720p`;
                })(resolution),
                seedanceDurationInput =
                  duration ||
                  seedanceSourceNode?.data?.selectedSeconds ||
                  seedanceSourceNode?.data?.videoDurations
                  ?.split(/[\s,，、]+/)[0]?.trim() || 10,
                seedanceDuration = isSeedance25 && isDirectArk ?
                  Number(seedanceDurationInput) : parseInt(String(seedanceDurationInput), 10) || 10,
                seedanceContent = [];
		              let seedanceMentionMap = new Map(),
		                seedanceUsedUrls = new Set(),
		                seedanceSkippedMedia = {
		                  image: 0,
		                  video: 0,
		                  audio: 0
                },
                seedanceAttemptedMedia = {
                  image: 0,
                  video: 0,
                  audio: 0
                },
                seedanceAcceptedMedia = {
                  image: 0,
                  video: 0,
                  audio: 0
                },
                seedanceBuildMediaEntry = (input, defaultKind = `image`) => {
                  let entry =
                      input && typeof input == `object` ?
                      {
                        ...input
                      } :
                      {
                        url: input
                      },
                    assetId = wanjuanNormalizeSeedanceAssetId(entry.seedanceAssetId || entry.assetId),
                    url = String(entry.url || entry.localPath || entry.path || entry.imageUrl || entry.thumbnailUrl || ``).trim();
                  return {
                    ...entry,
                    kind: entry.kind || defaultKind,
                    url: url,
                    seedanceAssetId: assetId || undefined,
                  };
                },
                seedanceMediaKey = (source, kind) => {
                  let entry = seedanceBuildMediaEntry(source, kind),
                    assetId = wanjuanNormalizeSeedanceAssetId(entry.seedanceAssetId);
                  return assetId ? `${entry.kind || kind}:asset:${assetId}` : `${entry.kind || kind}:${entry.url || ``}`;
                },
			                seedanceAddMention = (mention, kind, source) => {
		                  let entry = seedanceBuildMediaEntry(source, kind);
		                  mention && kind && (entry.url || entry.seedanceAssetId) && !seedanceMentionMap.has(mention) && seedanceMentionMap.set(mention, entry);
		                },
		                seedanceAddNumberedMention = (kind, index, entry) => {
		                  let typeLabel =
		                    kind === `video` ? `视频` : kind === `audio` ? `音频` : `图片`,
		                    mentionLabel = `${typeLabel}${index + 1}`,
		                    mentionToken = wanjuanFormatMentionToken(mentionLabel);
		                  (seedanceAddMention(mentionToken, kind, entry),
		                    seedanceAddMention(wanjuanLegacyMentionToken(mentionToken), kind, entry));
		                },
                seedanceIsPublicUrl = (url) => {
                  try {
                    let urlObj = new URL(url),
                      hostname = urlObj.hostname.toLowerCase();
                    if (urlObj.protocol !== `http:` && urlObj.protocol !== `https:`) return false;
                    if (hostname === `localhost` || hostname.endsWith(`.localhost`)) return false;
                    if (hostname === `::1` || hostname === `[::1]`) return false;
                    let ipMatch = hostname.match(/^\d+\.\d+\.\d+\.\d+$/);
                    if (ipMatch) {
                      let [firstOctet, secondOctet] = hostname.split(`.`).map(Number);
                      return !(
                        firstOctet === 10 ||
                        (firstOctet === 127 && secondOctet >= 0) ||
                        (firstOctet === 192 && secondOctet === 168) ||
                        (firstOctet === 169 && secondOctet === 254) ||
                        (firstOctet === 172 && secondOctet >= 16 && secondOctet <= 31)
                      );
                    }
                    return true;
                  } catch {
                    return false;
                  }
                },
                seedanceIsArkMediaRef = (url) =>
                /^asset:\/\//i.test(String(url || ``)) || seedanceIsPublicUrl(url),
                seedanceLooksLikeDirectMediaUrl = (url, kind) => {
                  try {
                    let urlObj = new URL(url),
                      pathname = decodeURIComponent(urlObj.pathname || ``).toLowerCase(),
                      queryString = decodeURIComponent(urlObj.search || ``).toLowerCase(),
                      pathAndQuery = `${pathname}${queryString}`;
                    return kind === `video` ?
                      /\.(mp4|webm|mov|m4v|mpeg|mpg|avi|mkv)(?:$|[?#])/i.test(pathAndQuery) ||
                      /(?:^|[?&])(?:mime|content[-_]?type|response-content-type)=video(?:\/|%2f)/i.test(queryString) ||
                      /(?:^|[?&])filename=[^&]+\.(mp4|webm|mov|m4v|mpeg|mpg|avi|mkv)(?:$|&)/i.test(queryString) :
                      kind === `audio` ?
                      /\.(mp3|wav|m4a|aac|ogg|flac|mpeg)(?:$|[?#])/i.test(pathAndQuery) ||
                      /(?:^|[?&])(?:mime|content[-_]?type|response-content-type)=audio(?:\/|%2f)/i.test(queryString) ||
                      /(?:^|[?&])filename=[^&]+\.(mp3|wav|m4a|aac|ogg|flac|mpeg)(?:$|&)/i.test(queryString) :
                      true;
                  } catch {
                    return false;
                  }
                },
                seedanceUploadPublicMedia = async (url, kind = `video`) => {
                    let uploadMode =
                      seedanceSourceNode?.data?.seedanceUploadMode ||
                      `public`,
                      tosConfig2 = seedanceSourceNode?.data?.tosConfig || {},
                      qiniuUploadConfig = seedanceSourceNode?.data?.qiniuConfig || {},
                      hasQiniuConfig = !!(
                        String(
                          qiniuUploadConfig.accessKey || qiniuUploadConfig.accessKeyId || ``
                        ).trim() &&
                        String(
                          qiniuUploadConfig.secretKey || qiniuUploadConfig.secretAccessKey || ``
                        ).trim() &&
                        String(qiniuUploadConfig.bucket || ``).trim() &&
                        String(qiniuUploadConfig.endpoint || ``).trim()
                      ),
                      hasTosConfig = !!(
                        String(
                          tosConfig2.accessKeyId || tosConfig2.accessKey || ``
                        ).trim() &&
                        String(
                          tosConfig2.secretAccessKey || tosConfig2.secretKey || ``
                        ).trim() &&
                        String(tosConfig2.bucket || ``).trim()
                      );
                    if (
                      uploadMode === `tos` &&
                      window.wanjuanDesktop &&
                      typeof window.wanjuanDesktop.uploadTosMedia == `function`
                    )
                      try {
                        showToast(`正在上传 Seedance 参考${kind === `audio` ? `音频` : kind === `image` ? `图片` : `视频`}到火山 TOS...`);
                        let uploadResult = await upload(() => window.wanjuanDesktop.uploadTosMedia({
                          url: url,
                          kind: kind,
                          filename: `seedance-reference-${Date.now()}`,
                          tos: tosConfig2,
                        }));
                        if (uploadResult?.ok && uploadResult.url) return uploadResult.url;
                        throw Error(uploadResult?.error || `上传失败`);
                      } catch (error) {
                        console.error(`Seedance TOS media upload failed.`);
                        showToast(`火山 TOS 上传失败，正在改用公网临时链接...`);
                      }
                    if (
                      uploadMode === `qiniu` &&
                      hasQiniuConfig &&
                      window.wanjuanDesktop &&
                      typeof window.wanjuanDesktop.uploadQiniuMedia == `function`
                    )
                      try {
                        showToast(`正在上传 Seedance 参考${kind === `audio` ? `音频` : kind === `image` ? `图片` : `视频`}到七牛云...`);
                        let uploadResult = await upload(() => window.wanjuanDesktop.uploadQiniuMedia({
                          url: url,
                          kind: kind,
                          filename: `seedance-reference-${Date.now()}`,
                          qiniu: qiniuUploadConfig,
                        }));
                        if (uploadResult?.ok && uploadResult.url) return uploadResult.url;
                        throw Error(uploadResult?.error || `上传失败`);
                      } catch (error) {
                        console.error(`Seedance Qiniu media upload failed.`);
                        showToast(`七牛云上传失败，正在改用公网临时链接...`);
                      }
                    if (
                      uploadMode === `custom` &&
                      window.wanjuanDesktop &&
                      typeof window.wanjuanDesktop.uploadCustomPublicMedia == `function`
                    )
                      try {
                        showToast(`正在上传 Seedance 参考${kind === `audio` ? `音频` : kind === `image` ? `图片` : `视频`}到自定义公网直链...`);
                        let uploadResult = await upload(() => window.wanjuanDesktop.uploadCustomPublicMedia({
                          url: url,
                          kind: kind,
                          filename: `seedance-reference-${Date.now()}`,
                          customUpload: seedanceSourceNode?.data?.customPublicUploadConfig || {},
                        }));
                        if (uploadResult?.ok && uploadResult.url) return uploadResult.url;
                        throw Error(uploadResult?.error || `上传失败`);
                      } catch (error) {
                        console.error(`Seedance custom media upload failed.`);
                        if (
                          hasTosConfig &&
                          window.wanjuanDesktop &&
                          typeof window.wanjuanDesktop.uploadTosMedia == `function`
                        )
                          try {
                            showToast(`自定义公网直链失败，正在改用火山 TOS 上传 Seedance 参考${kind === `audio` ? `音频` : kind === `image` ? `图片` : `视频`}...`);
                            let uploadResult = await upload(() => window.wanjuanDesktop.uploadTosMedia({
                              url: url,
                              kind: kind,
                              filename: `seedance-reference-${Date.now()}`,
                              tos: tosConfig2,
                            }));
                            if (uploadResult?.ok && uploadResult.url) return uploadResult.url;
                            throw Error(uploadResult?.error || `上传失败`);
                          } catch (error2) {
                            console.error(`Seedance custom->TOS fallback failed.`);
                            throw Error(
                              `Seedance 参考${kind === `audio` ? `音频` : kind === `image` ? `图片` : `视频`}上传失败：自定义公网直链失败（${serializeErrorPreview(error?.message || error, 180)}）；火山 TOS 兜底失败（${serializeErrorPreview(error2?.message || error2, 180)}）`,
                            );
                          }
                        throw Error(`Seedance 参考${kind === `audio` ? `音频` : kind === `image` ? `图片` : `视频`}上传自定义公网直链失败：${serializeErrorPreview(error?.message || error, 320)}`);
                      }
                    if (
                      uploadMode !== `tos` &&
                      hasTosConfig &&
                      window.wanjuanDesktop &&
                      typeof window.wanjuanDesktop.uploadTosMedia == `function`
                    )
                      try {
                        showToast(`正在上传 Seedance 参考${kind === `audio` ? `音频` : kind === `image` ? `图片` : `视频`}到火山 TOS...`);
                        let uploadResult = await upload(() => window.wanjuanDesktop.uploadTosMedia({
                          url: url,
                          kind: kind,
                          filename: `seedance-reference-${Date.now()}`,
                          tos: tosConfig2,
                        }));
                        if (uploadResult?.ok && uploadResult.url) return uploadResult.url;
                        throw Error(uploadResult?.error || `上传失败`);
                      } catch (error) {
                        console.error(`Seedance default->TOS upload failed.`);
                      }
                    if (
                      !window.wanjuanDesktop ||
                      typeof window.wanjuanDesktop.uploadPublicMedia != `function`
                    )
                      return ``;
                    try {
                      showToast(`正在上传 Seedance 参考${kind === `audio` ? `音频` : kind === `image` ? `图片` : `视频`}到公网临时链接...`);
                      let uploadResult = await upload(() => window.wanjuanDesktop.uploadPublicMedia({
                        url: url,
                        kind: kind,
                        filename: `seedance-reference-${Date.now()}`,
                      }));
                      if (uploadResult?.ok && uploadResult.url) return uploadResult.url;
                      throw Error(uploadResult?.error || `上传失败`);
                    } catch (error) {
                      console.error(`Seedance public media upload failed.`);
                      throw Error(`Seedance 参考${kind === `audio` ? `音频` : kind === `image` ? `图片` : `视频`}上传公网链接失败：${error?.message || error}`);
                    }
                  },
                  seedanceNormalizeMediaUrl = async (source, kind = `image`) => {
                      let entry = seedanceBuildMediaEntry(source, kind),
                        assetId = wanjuanNormalizeSeedanceAssetId(entry.seedanceAssetId);
                      if (assetId) return wanjuanSeedanceAssetUrl(assetId);
                      if (typeof entry.url != `string`) return ``;
                      let url = entry.url.trim();
                      if (!url) return ``;
                      if (/^asset:\/\//i.test(url)) return url;
                      if (kind === `image`) {
                        let arkReference = await wanjuanResolveArkTrustedAssetReference({
                          config: arkTrustedAssetConfig,
                          entry,
                          reviewAsset: (reviewUrl, reviewEntry) => handleArkTrustedAssetReview(reviewUrl, {
                            nodeId: reviewEntry.nodeId,
                            label: reviewEntry.label || `即梦参考图`,
                            localPath: reviewEntry.localPath || reviewEntry.filePath,
                            filename: reviewEntry.filename || reviewEntry.originalName,
                            silent: true,
                          }),
                        });
                        if (/^asset:\/\//i.test(arkReference.url || ``)) return arkReference.url;
                        url = String(arkReference.url || url).trim();
                      }
                      if (!/^https?:\/\//i.test(url)) url = await seedanceUploadPublicMedia(url, kind);
                      if (!seedanceIsArkMediaRef(url)) url = await seedanceUploadPublicMedia(url, kind);
                      if (!url || !seedanceIsArkMediaRef(url))
                        return (
                          seedanceSkippedMedia[kind] = (seedanceSkippedMedia[kind] || 0) + 1,
                          console.warn(`Seedance skipped a non-public media URL.`),
                          ``
                        );
                      return url;
                    },
                    seedancePushMedia = async (media) => {
                      let mediaEntry = seedanceBuildMediaEntry(media, media?.kind || `image`);
                      if (
                        (mediaEntry.isSeedanceVirtualPortrait ||
                          mediaEntry.source === `seedance-virtual-portrait` ||
                          mediaEntry.sourceOrigin === `seedance-virtual-portrait`) &&
                        !mediaEntry.seedanceAssetId
                      )
                        throw Error(`虚拟人像缺少 Asset ID，请在设置中补全后再生成`);
                      if (!mediaEntry.url && !mediaEntry.seedanceAssetId) return;
                      let kind = mediaEntry.kind || `image`,
                        mediaKey = seedanceMediaKey(mediaEntry, kind);
                      seedanceAttemptedMedia[kind] = (seedanceAttemptedMedia[kind] || 0) + 1;
                      if (seedanceUsedUrls.has(mediaKey)) return;
                      let normalizedUrl = await seedanceNormalizeMediaUrl(mediaEntry, kind);
                      if (!normalizedUrl || seedanceUsedUrls.has(normalizedUrl)) return;
                      seedanceAcceptedMedia[kind] = (seedanceAcceptedMedia[kind] || 0) + 1;
                      (seedanceUsedUrls.add(mediaKey),
                        mediaEntry.url && seedanceUsedUrls.add(mediaEntry.url),
                        seedanceUsedUrls.add(normalizedUrl),
                        kind === `video` ?
                        seedanceContent.push({
                          type: `video_url`,
                          video_url: {
                            url: normalizedUrl
                          },
                          role: `reference_video`,
                        }) :
                        kind === `audio` ?
                        seedanceContent.push({
                          type: `audio_url`,
                          audio_url: {
                            url: normalizedUrl
                          },
                          role: `reference_audio`,
                        }) :
                        seedanceContent.push({
                          type: `image_url`,
                          image_url: {
                            url: normalizedUrl
                          },
                          role: `reference_image`,
                        }));
                    };
	              seedanceConnectedImageRefs.forEach((media, index) =>
	                seedanceAddNumberedMention(`image`, index, media),
	              );
	              seedanceConnectedVideoRefs.forEach((media, index) =>
	                seedanceAddNumberedMention(`video`, index, media),
	              );
	              seedanceConnectedAudioRefs.forEach((media, index) =>
	                seedanceAddNumberedMention(`audio`, index, media),
	              );
	              (seedanceSourceNode?.data?.selectedContextResources || []).forEach(
	                (media) => {
	                  let kind =
	                    media.type === `video` || media.type?.startsWith(`video/`) ?
	                    `video` :
	                    media.type === `audio` || media.type?.startsWith(`audio/`) ?
	                    `audio` :
	                    `image`;
	                  (seedanceAddMention(media.mention, kind, media),
	                    seedanceAddMention(wanjuanLegacyMentionToken(media.mention), kind, media));
	                },
	              );
	              let seedanceMentionPattern = /@(?:「)?(图片|视频|音频)\d+(?:」)?/g;
		              seedancePrompt.trim() &&
		                seedanceContent.push({
		                  type: `text`,
		                  text: seedanceApiPrompt,
		                });
	              if (
	                seedanceMentionMap.size > 0 &&
	                seedanceMentionPattern.test(seedancePrompt)
	              ) {
	                seedanceMentionPattern.lastIndex = 0;
	                let match;
	                for (;
	                  (match = seedanceMentionPattern.exec(seedancePrompt));) {
	                  let entry = seedanceMentionMap.get(match[0]);
	                  entry && (await seedancePushMedia(entry));
	                }
	              }
              for (let source of seedanceConnectedImageRefs.slice(0, 9))
                await seedancePushMedia({
                  ...seedanceBuildMediaEntry(source, `image`),
                  kind: `image`,
                });
              for (let url of seedanceConnectedVideoRefs.slice(0, 3))
                await seedancePushMedia({
                  url: url,
                  kind: `video`,
                });
              for (let url of seedanceConnectedAudioRefs
                  .filter((url2) => !seedanceUsedUrls.has(url2))
                  .slice(0, 3)) {
                let normalizedUrl = await seedanceNormalizeMediaUrl(url, `audio`);
                normalizedUrl &&
                  (seedanceUsedUrls.add(url),
                    seedanceUsedUrls.add(normalizedUrl),
                    seedanceContent.push({
                      type: `audio_url`,
                      audio_url: {
                        url: normalizedUrl
                      },
                      role: `reference_audio`,
                    }));
              }
              if (seedanceConnectedVideoRefs.length > 0 && seedanceSkippedMedia.video >= seedanceConnectedVideoRefs.length) {
                throw Error(`Seedance 参考视频必须是公网可访问的视频直链 URL；本地文件、blob、data、页面地址或私网地址不支持`);
              }
              if (seedanceConnectedAudioRefs.length > 0 && seedanceSkippedMedia.audio >= seedanceConnectedAudioRefs.length) {
                throw Error(`Seedance 参考音频必须是公网可访问的直链 URL；本地文件、blob、data、页面地址或私网地址不支持`);
              }
              let seedanceHasAudioReference = seedanceContent.some(
                  (part) => part?.type === `audio_url`,
                ),
                seedanceHasVisualReference = seedanceContent.some(
                  (part) =>
                  part?.type === `image_url` ||
                  part?.type === `video_url`,
                );
              if (seedanceHasAudioReference && !seedanceHasVisualReference && !(isSeedance25 && isDirectArk))
                throw Error(`Seedance 音频参考不能单独使用；请同时连接至少一张参考图片或一个参考视频`);
              let seedanceInvalidReference = seedanceContent.find(
                (part) =>
                part?.type === `video_url` &&
                !seedanceIsArkMediaRef(part.video_url?.url || ``),
              );
              if (seedanceInvalidReference)
                throw Error(`Seedance 参考视频必须是公网可访问的 Web URL；请先把视频上传到可外网访问的对象存储/CDN，再填入该视频链接`);
              if (seedanceContent.length === 0)
                throw Error(`请输入提示词，或连接图片、视频、音频参考节点`);
	              let requestBody = {
	                model: modelName,
	                prompt: seedanceApiPrompt,
                content: seedanceContent,
                ratio: seedanceRatio,
                resolution: seedanceResolution,
                duration: seedanceDuration,
                generate_audio: seedanceSourceNode?.data?.generateAudio !== false,
                watermark: seedanceSourceNode?.data?.watermark === true,
                return_last_frame: true,
	              };
              const useArkPath = isDirectArk || videoModelRequestProfile?.submitPath === "/api/v3/contents/generations/tasks";
              if (useArkPath) delete requestBody.prompt;
              if (isSeedance25 && isDirectArk) {
                if (seedanceContent.some((part) => part?.role === `first_frame` || part?.role === `last_frame`))
                  requestBody.ratio = `adaptive`;
                delete requestBody.return_last_frame;
              }
	              seedanceSourceNode?.data?.enableWebSearch &&
	                seedanceConnectedImageRefs.length === 0 &&
	                seedanceConnectedVideoRefs.length === 0 &&
	                seedanceConnectedAudioRefs.length === 0 &&
	                (requestBody.tools = [{
	                  type: `web_search`
	                }]);
              let apiUrl = buildMediaApiUrl(videoBaseUrl, useArkPath ? `/api/v3/contents/generations/tasks` : `/contents/generations/tasks`),
                abortController = new AbortController();
              abortControllersRef.current.set(nodeId, abortController);
              let response = await submit(() => fetch(apiUrl, {
                method: `POST`,
                headers: {
                  Authorization: `Bearer ${videoKey}`,
                  "Content-Type": `application/json`,
                },
                body: JSON.stringify(requestBody),
                signal: abortController.signal,
              }));
              if (!response.ok) {
                let errorMessage = `API 请求失败: ${response.status} ${response.statusText}`;
                try {
                  let errorData = await response.json();
                  errorMessage =
                    errorData.error && errorData.error.message ?
                    `API 请求失败: ${response.status} - ${errorData.error.message}` :
                    errorData.message ?
                    `API 请求失败: ${response.status} - ${errorData.message}` :
                    `API 请求失败: ${response.status} - ${serializeErrorPreview(errorData)}`;
                } catch {
                  try {
                    let errorText = await response.text();
                    errorMessage = `API 请求失败: ${response.status} - ${serializeErrorPreview(errorText)}`;
                  } catch {}
                }
                throw Error(errorMessage);
              }
              let submitResult = await response.json();
              if (submitResult.error) throw Error(submitResult.error.message || `提交任务失败`);
              let taskId =
                submitResult.id ||
                submitResult.task_id ||
                submitResult.taskId ||
                submitResult.data?.id ||
                submitResult.data?.task_id ||
                submitResult.data?.taskId;
              if (!taskId) throw Error(`无法获取 Seedance 任务 ID`);
              createdVideoTaskId = taskId;
              (updateTaskList &&
                updateTaskList((tasks) => [
                  ...tasks,
                  {
                    id: taskId,
                    type: `video`,
                    provider: `seedance`,
                    ...(useArkPath && {requestProfile:{requestType:"seedance-json",pollPath:"/api/v3/contents/generations/tasks/{taskId}"}}),
                    apiBaseUrl: videoBaseUrl,
                    apiConfigId: videoConfig?.id,
                    ...recordedFailureRoute(videoRoute),
                    modelName: modelName,
                    projectId: projectIdAtStart,
                    nodeId: nodeId,
                    clientSubmissionId: execution?.submissionId,
                    status: `pending`,
                    progress: 0,
                    createdAt: Date.now(),
                    prompt: prompt,
                  },
                ]),
                setNodes((nodes3) =>
                  nodes3.map((node) =>
                    node.id === nodeId ?
	                    {
	                      ...node,
	                      data: {
	                        ...wanjuanClearProjectAssetBindingsFromData(node.data, [`videoUrl`, `thumbnailUrl`, `resultData`]),
	                        seedanceTaskId: taskId,
	                        videoUrl: undefined,
	                        thumbnailUrl: undefined,
	                        resultData: undefined
	                      }
	                    } :
                    node,
                  ),
	                ),
	                await persistVideoNodeState({}, {
	                  seedanceTaskId: taskId,
	                  videoUrl: undefined,
	                  thumbnailUrl: undefined,
	                  resultData: undefined
	                }, {
	                  clearProjectAssetBindings: [`videoUrl`, `thumbnailUrl`, `resultData`]
	                }),
	                localStorage.setItem(dailyLimitKey, (edgesList + 1).toString()),
                setDailyGenerationCount(edgesList + 1),
                showToast(`Seedance 任务提交成功，正在生成中...`));
              let done = false,
                pollCount = 0,
                errorCount = 0,
                seedancePollingTimeoutMs = Math.max(5e3, (Number(timeoutSeconds) || 600) * 1e3),
                seedancePollingStartedAt = Date.now(),
                maxPolls = Math.max(1, Math.ceil(seedancePollingTimeoutMs / Math.max(Number(pollIntervalMs) || 3e3, 500)));
              for (; !done;) {
                if (abortController.signal.aborted) throw Error(`生成已取消`);
                if (Date.now() - seedancePollingStartedAt >= seedancePollingTimeoutMs)
                  throw Error(`Seedance 视频生成超时，请在设置中增大全局异步轮询最大时长后重试`);
                (await new Promise((resolve) => setTimeout(resolve, pollIntervalMs)),
                  pollCount++,
                  pollCount % 120 == 0 &&
                  pollCount < maxPolls &&
                  showToast(`Seedance 视频生成仍在进行中，请耐心等待...`));
                try {
                  let response2 = await fetch(buildMediaApiUrl(videoBaseUrl, `${useArkPath ? `/api/v3` : ``}/contents/generations/tasks/${encodeURIComponent(taskId)}`), {
                    headers: {
                      Authorization: `Bearer ${videoKey}`
                    },
                  });
	                  if (response2.ok) {
		                    let responseData = await response2.json(),
		                      seedanceItems = Array.isArray(responseData.items) ?
		                      responseData.items :
		                      Array.isArray(responseData.data?.items) ?
		                      responseData.data.items :
		                      Array.isArray(responseData.output?.items) ?
		                      responseData.output.items :
		                      Array.isArray(responseData.result?.items) ?
		                      responseData.result.items :
		                      null,
		                      seedanceItem = Array.isArray(seedanceItems) ?
		                      seedanceItems.find(
		                        (item) =>
		                        item &&
		                        typeof item == `object` &&
		                        (item.status || item.content || item.video_url || item.videoUrl || item.error || item.progress !== undefined),
		                      ) || seedanceItems[0] :
		                      null,
	                      seedanceItemError = seedanceItem?.error,
	                      seedanceItemErrorMessage =
	                      typeof seedanceItemError == `string` ?
	                      seedanceItemError :
	                      seedanceItemError?.message ||
	                      seedanceItemError?.detail ||
	                      seedanceItemError?.code ||
	                      ``,
	                      seedanceStatus = String(
	                        seedanceItem?.status ||
	                        (seedanceItem?.error ? `failed` : ``) ||
	                        responseData.status ||
	                        responseData.data?.status ||
	                        responseData.task?.status ||
	                        responseData.content?.status ||
	                        ``,
	                      ).toLowerCase(),
                      cleanSeedanceUrl = (value) =>
                      typeof value == `string` ? value.replace(/[`\s]/g, ``) : ``,
	                      seedanceVideoUrl = cleanSeedanceUrl(
		                        seedanceItem?.content?.video_url ||
		                        seedanceItem?.content?.videoUrl ||
		                        seedanceItem?.content?.[0]?.video_url ||
		                        seedanceItem?.content?.[0]?.videoUrl ||
		                        seedanceItem?.content?.[0]?.url ||
		                        seedanceItem?.video_url ||
	                        seedanceItem?.videoUrl ||
	                        seedanceItem?.url ||
	                        responseData.content?.video_url ||
	                        responseData.content?.videoUrl ||
	                        responseData.output?.video_url ||
                        responseData.output?.videoUrl ||
                        responseData.data?.video_url ||
                        responseData.data?.videoUrl ||
                        responseData.data?.content?.video_url ||
                        responseData.data?.output?.video_url ||
                        responseData.result?.video_url ||
                        responseData.result?.videoUrl ||
                        responseData.video_url ||
                        responseData.videoUrl ||
                        responseData.url,
                      ),
	                      seedanceThumbUrl = cleanSeedanceUrl(
		                        seedanceItem?.content?.last_frame_url ||
		                        seedanceItem?.content?.lastFrameUrl ||
		                        seedanceItem?.content?.thumbnail_url ||
		                        seedanceItem?.content?.[0]?.last_frame_url ||
		                        seedanceItem?.content?.[0]?.lastFrameUrl ||
		                        seedanceItem?.content?.[0]?.thumbnail_url ||
		                        seedanceItem?.last_frame_url ||
	                        seedanceItem?.thumbnail_url ||
	                        seedanceItem?.cover_url ||
	                        responseData.content?.last_frame_url ||
	                        responseData.content?.lastFrameUrl ||
                        responseData.content?.thumbnail_url ||
                        responseData.output?.last_frame_url ||
                        responseData.output?.thumbnail_url ||
                        responseData.data?.last_frame_url ||
                        responseData.data?.thumbnail_url ||
                        responseData.data?.content?.last_frame_url ||
                        responseData.data?.output?.last_frame_url ||
                        responseData.result?.last_frame_url ||
                        responseData.result?.thumbnail_url ||
                        responseData.thumbnail_url ||
                        responseData.cover_url,
                      );
                    if (isProviderVideoCancellation(seedanceStatus)) throw new ProviderVideoCancelled();
                    if ([`failed`, `failure`, `fail`, `error`, `expired`, `rejected`].includes(seedanceStatus)) throw Error(`[SEEDANCE_TASK_FAILED]${seedanceItemErrorMessage || seedanceItem?.message || responseData.error?.message || responseData.data?.error?.message || responseData.message || responseData.error?.code || `视频生成失败`}`);
                    if (
                      !seedanceVideoUrl &&
                      [
                        `succeeded`,
                        `completed`,
                        `complete`,
                        `success`,
                        `done`,
                      ].includes(seedanceStatus)
                    )
                      try {
                        let baseUrl = new URL(videoBaseUrl),
                          candidateUrls = [`${baseUrl.origin}/v1/videos/${taskId}`];
                        if (baseUrl.hostname.startsWith(`api.`)) {
                          let altUrl = new URL(baseUrl.origin);
                          ((altUrl.hostname = altUrl.hostname.replace(/^api\./, ``)),
                            candidateUrls.push(`${altUrl.origin}/v1/videos/${taskId}`));
                        }
                        for (let url of [...new Set(candidateUrls)]) {
                          let response3 = await fetch(url, {
                            headers: {
                              Authorization: `Bearer ${videoKey}`
                            },
                          });
                          if (response3.ok) {
                            let result = await response3.json().catch(() => null);
                            seedanceVideoUrl =
                              cleanSeedanceUrl(
                                result?.video_url ||
                                result?.videoUrl ||
                                result?.url ||
                                result?.content?.video_url ||
                                result?.content?.videoUrl ||
                                result?.data?.video_url ||
                                result?.data?.videoUrl ||
                                result?.result?.video_url ||
                                result?.result?.videoUrl,
                              ) || seedanceVideoUrl;
                            seedanceThumbUrl =
                              cleanSeedanceUrl(
                                result?.thumbnail_url ||
                                result?.cover_url ||
                                result?.content?.last_frame_url ||
                                result?.content?.thumbnail_url ||
                                result?.data?.thumbnail_url ||
                                result?.result?.thumbnail_url,
                              ) || seedanceThumbUrl;
                            if (seedanceVideoUrl) break;
                          }
                        }
                      } catch (error) {
                        console.warn(`Failed to query Sora-compatible Seedance status.`);
                      }
                    if (
                      !seedanceVideoUrl &&
                      [
                        `succeeded`,
                        `completed`,
                        `complete`,
                        `success`,
                        `done`,
                      ].includes(seedanceStatus)
                    )
                      try {
                        let baseUrl = new URL(videoBaseUrl),
                          candidateUrls = [`${baseUrl.origin}/v1/videos/${taskId}/content`];
                        if (baseUrl.hostname.startsWith(`api.`)) {
                          let altUrl = new URL(baseUrl.origin);
                          ((altUrl.hostname = altUrl.hostname.replace(/^api\./, ``)),
                            candidateUrls.push(`${altUrl.origin}/v1/videos/${taskId}/content`));
                        }
                        for (let url of [...new Set(candidateUrls)]) {
                          let response3 = await fetch(url, {
                            headers: {
                              Authorization: `Bearer ${videoKey}`
                            },
                          });
                          if (response3.ok) {
                            let contentType = response3.headers.get(`content-type`) || ``,
                              blob = await response3.blob();
                            if (blob.size > 0 && !/json|text\/html/i.test(contentType)) {
                              seedanceVideoUrl = URL.createObjectURL(blob);
                              break;
                            }
                          }
                        }
                      } catch (error) {
                        console.warn(`Failed to fetch Seedance video content.`);
                      }
                    if (
                      ((errorCount = 0),
                        [
                          `succeeded`,
                          `completed`,
                          `complete`,
                          `success`,
                          `done`,
                        ].includes(seedanceStatus) || seedanceVideoUrl)
                    ) {
                      done = true;
                      if (!seedanceVideoUrl)
                        throw Error(`Seedance 任务已完成，但未返回视频地址`);
                      let videoUrl = seedanceVideoUrl,
                        thumbUrl = seedanceThumbUrl,
                        shouldApplySeedanceResult = (nodesRef.current || []).some(
                          (node) =>
                            node.id === nodeId &&
                            (node.data?.seedanceTaskId === taskId || node.data?.taskId === taskId),
                        );
                      updateTaskList &&
                        updateTaskList((nodes3) =>
                          nodes3.map((node) =>
                            node.id === taskId ?
                            {
                              ...node,
                              status: `completed`,
                              progress: 100,
                              resultUrl: videoUrl,
                              thumbnailUrl: thumbUrl,
                            } :
                            node,
                          ),
                        );
                      let width = 320,
                        height = 320,
                        seedanceNodeRatio = null;
                      if (resolution) {
                        let match = String(resolution)
                          .trim()
                          .match(/^(\d+(?:\.\d+)?)\s*[:xX\/]\s*(\d+(?:\.\d+)?)$/);
                        if (match) {
                          let ratioWidth = Number(match[1]),
                            ratioHeight = Number(match[2]);
                          if (!isNaN(ratioWidth) && !isNaN(ratioHeight) && ratioHeight > 0) {
                            let aspectRatio = ratioWidth / ratioHeight;
                            (seedanceNodeRatio = `${ratioWidth} / ${ratioHeight}`),
                            aspectRatio > 1 ?
                              ((width = Math.min(600, Math.max(320, 360 * aspectRatio))),
                                (height = width / aspectRatio)) :
                              aspectRatio < 1 ?
                              ((height = 420), (width = height * aspectRatio)) :
                              ((height = 320), (width = height));
                          }
                        }
                      }
                      shouldApplySeedanceResult &&
                        (setNodes((nodes3) =>
                          nodes3.map((node) =>
                            node.id === nodeId &&
                            (node.data?.seedanceTaskId === taskId || node.data?.taskId === taskId) ?
                            {
                              ...node,
                              style: {
                                ...node.style,
                                width: width,
                                height: height + 24
	                              },
	                              data: {
	                                ...wanjuanClearProjectAssetBindingsFromData(node.data, [`videoUrl`, `thumbnailUrl`, `resultData`]),
	                                videoUrl: videoUrl,
                                thumbnailUrl: thumbUrl,
                                videoAspectRatio: seedanceNodeRatio,
                                loading: false,
                                progress: 100,
                                errorMessage: undefined,
                              },
                            } :
                            node,
                          ),
                        ),
                        await persistVideoNodeState({
                          width: width,
                          height: height + 24
                        }, {
                          videoUrl: videoUrl,
                          thumbnailUrl: thumbUrl,
                          videoAspectRatio: seedanceNodeRatio,
                          loading: false,
	                          progress: 100,
	                          errorMessage: undefined,
	                        }, {
	                          clearProjectAssetBindings: [`videoUrl`, `thumbnailUrl`, `resultData`]
	                        }),
                        setEdges((edges2) =>
                          edges2.map((edge) => (edge.target === nodeId ? {
                            ...edge,
                            animated: false
                          } : edge)),
                        ),
                        addGeneratedAsset && videoUrl && addGeneratedAsset(videoUrl, `video`, `generated`),
                        showToast(`Seedance 视频生成成功！`));
                      break;
                    } else {
	                      let progress =
	                        seedanceItem?.progress !== undefined &&
	                        seedanceItem?.progress !== null ?
	                        parseInt(seedanceItem.progress) :
	                        responseData.progress !== undefined && responseData.progress !== null ?
	                        parseInt(responseData.progress) :
                        responseData.data?.progress !== undefined && responseData.data?.progress !== null ?
                        parseInt(responseData.data.progress) :
                        responseData.content?.progress !== undefined &&
                        responseData.content?.progress !== null ?
                        parseInt(responseData.content.progress) :
                        Math.min(99, pollCount * 2);
                      progress = Math.min(99, Math.max(0, isNaN(progress) ? pollCount * 2 : progress));
                      (setNodes((nodes3) =>
                          nodes3.map((node) =>
                            node.id === nodeId &&
                            (node.data?.seedanceTaskId === taskId || node.data?.taskId === taskId) ?
                            {
                              ...node,
                              data: {
                                ...node.data,
                                progress: progress
                              }
                            } :
                            node,
                          ),
                        ),
                        updateTaskList &&
                        updateTaskList((nodes3) =>
                          nodes3.map((node) =>
                            node.id === taskId ?
                            updateTaskRunningProgress(node, progress) :
                            node,
                          ),
                        ));
                    }
                  } else errorCount++;
                } catch (error) {
                  if (error instanceof ProviderVideoCancelled) throw error;
                  if (
                    error?.message &&
                    error.message.startsWith(`[SEEDANCE_TASK_FAILED]`)
                  )
                    throw Error(error.message.replace(`[SEEDANCE_TASK_FAILED]`, ``));
                  (console.warn(`Seedance polling error.`),
                    errorCount++,
                    errorCount === 11 &&
                    showToast(`Seedance 状态查询暂时失败，仍会继续重试...`));
                }
              }
              return;
            }
	            let selectedVideoSizeValue = String(resolution || `1280x720`).trim() || `1280x720`,
	              normalizedVideoSize = normalizeVideoSizeValue(selectedVideoSizeValue),
	              isLconaiVideoApi =
	              /(^|\.)lconai\.com|\/\/[nsv]\.lconai\.com/i.test(String(videoBaseUrl || ``)),
	              isVectorEngineGrokVideo3 =
	              /^grok-video-3$/i.test(String(modelName || ``)) &&
	              /api\.vectorengine\.ai/i.test(String(videoBaseUrl || ``)),
	              modelUsesDimensionSize =
	              isLconaiVideoApi ||
	              (/\bgrok[-_]?videos\b/i.test(String(modelName || ``)) &&
	                !isVectorEngineGrokVideo3),
              baseUrl = videoBaseUrl,
              multipartFieldMapping = VIDEO_FIELD_DEFAULTS,
              normalizedFieldMapping = {
                ...multipartFieldMapping,
                ...(videoModelRequestProfile?.fieldMapping || {}),
              },
              effectiveVideoRequestProfile = normalizeVideoRequestProfile(videoModelRequestProfile,{modelName,apiUrl:videoBaseUrl,category:"video"}),
	              effectiveFieldMapping = {
                ...multipartFieldMapping,
                ...(effectiveVideoRequestProfile?.fieldMapping || {}),
	              },
	              referenceImagesAsUrls =
	              effectiveVideoRequestProfile?.referenceImageMode === `url`,
	              referenceVideosAsUrls =
	              effectiveVideoRequestProfile?.referenceVideoMode === `url`,
              referenceImagesAsArray =
              effectiveVideoRequestProfile?.referenceImageAsArray === true,
              requiresReferenceImage =
              effectiveVideoRequestProfile?.requiresReferenceImage === true,
              requiresReferenceVideo =
              effectiveVideoRequestProfile?.requiresReferenceVideo === true,
              requiresAnyReference =
              effectiveVideoRequestProfile?.requiresAnyReference === true,
              referenceMediaAggregation = String(effectiveVideoRequestProfile?.referenceMediaAggregation || ``).trim(),
              referenceMediaField = String(effectiveVideoRequestProfile?.referenceMediaField || effectiveFieldMapping.referenceImage || effectiveFieldMapping.referenceVideo || `input_reference`).trim(),
              referenceMediaOrder = String(effectiveVideoRequestProfile?.referenceMediaOrder || `image-first`).trim(),
              referenceMediaKinds = Array.isArray(effectiveVideoRequestProfile?.referenceMediaKinds) ? effectiveVideoRequestProfile.referenceMediaKinds : [`image`, `video`],
              videoGatewayFormatOverride =
              !modelProtocolDefinition &&
              !effectiveVideoRequestProfile?.requestType &&
              videoConfig?.protocolFormat && videoConfig.protocolFormat !== `auto`
                ? videoConfig.protocolFormat
                : null,
              requestType =
              videoGatewayFormatOverride ||
              effectiveVideoRequestProfile?.requestType || ``,
              submitPath =
              effectiveVideoRequestProfile?.submitPath || `/v1/videos`,
              pollPathTemplate =
              effectiveVideoRequestProfile?.pollPath || `/v1/videos/{taskId}`,
              contentPathTemplate =
              effectiveVideoRequestProfile?.contentPath || ``,
              useAspectRatioAsSize =
              effectiveVideoRequestProfile?.useAspectRatioAsSize === true,
              uploadReferenceMediaForUrlOnlyModel = async (url, mediaKind = `image`) => {
                  url = wanjuanNormalizeReferenceMediaUrl(url, mediaKind);
                  if (!url) return ``;
                  if (/^https?:\/\//i.test(String(url))) return String(url);
                  if (
                    !window.wanjuanDesktop ||
                    (typeof window.wanjuanDesktop.uploadPublicMedia != `function` &&
                      typeof window.wanjuanDesktop.uploadTosMedia != `function` &&
                      typeof window.wanjuanDesktop.uploadCustomPublicMedia != `function`)
                  )
                    throw Error(`模型 ${modelName} 的参考${mediaKind === `video` ? `视频` : `图片`}必须是公网 URL`);
                  let fileName = `${String(modelName || `video`).replace(/[^a-z0-9_-]+/gi, `-`)}-reference-${Date.now()}`,
                    hasCustomUpload =
                    /^https?:\/\//i.test(String(customPublicUploadConfig?.endpoint || ``)) &&
                    typeof window.wanjuanDesktop.uploadCustomPublicMedia == `function`,
                    tosAccessKey =
                    String(tosConfig?.accessKeyId || tosConfig?.accessKey || ``).trim() &&
                    String(tosConfig?.secretAccessKey || tosConfig?.secretKey || ``).trim() &&
                    String(tosConfig?.bucket || ``).trim() &&
                    typeof window.wanjuanDesktop.uploadTosMedia == `function`,
                    qiniuReady =
                    String(qiniuConfig?.accessKey || qiniuConfig?.accessKeyId || ``).trim() &&
                    String(qiniuConfig?.secretKey || qiniuConfig?.secretAccessKey || ``).trim() &&
                    String(qiniuConfig?.bucket || ``).trim() &&
                    String(qiniuConfig?.endpoint || ``).trim() &&
                    typeof window.wanjuanDesktop.uploadQiniuMedia == `function`,
                    uploaders = [];
                  hasCustomUpload &&
                    uploaders.push({
                      label: `自定义公网直链`,
                      run: () =>
                        window.wanjuanDesktop.uploadCustomPublicMedia({
                          url: url,
                          kind: mediaKind,
                          filename: fileName,
                          customUpload: customPublicUploadConfig || {},
                        }),
                    });
                  tosAccessKey &&
                    uploaders.push({
                      label: `火山 TOS`,
                      run: () =>
                        window.wanjuanDesktop.uploadTosMedia({
                          url: url,
                          kind: mediaKind,
                          filename: fileName,
                          tos: tosConfig || {},
                        }),
                    });
                  qiniuReady &&
                    uploaders.push({
                      label: `七牛云`,
                      run: () =>
                        window.wanjuanDesktop.uploadQiniuMedia({
                          url: url,
                          kind: mediaKind,
                          filename: fileName,
                          qiniu: qiniuConfig || {},
                        }),
                    });
                  typeof window.wanjuanDesktop.uploadPublicMedia == `function` &&
                    uploaders.push({
                      label: `公网临时链接`,
                      run: () =>
                        window.wanjuanDesktop.uploadPublicMedia({
                          url: url,
                          kind: mediaKind,
                          filename: fileName,
                        }),
                    });
                  let errors = [];
                  for (let uploader of uploaders)
                    try {
                      showToast(`正在上传 ${modelName} 参考${mediaKind === `video` ? `视频` : `图片`}到${uploader.label}...`);
                      let uploadResult = await upload(() => uploader.run());
                      if (uploadResult?.ok && uploadResult.url) return uploadResult.url;
                      errors.push(`${uploader.label}: ${uploadResult?.error || `上传失败`}`);
                    } catch (error) {
                      errors.push(`${uploader.label}: ${error?.message || error}`);
                    }
                  throw Error(
                    errors.length > 0 ?
                    `参考${mediaKind === `video` ? `视频` : `图片`}上传失败：${errors.join(`；`)}` :
                    `参考${mediaKind === `video` ? `视频` : `图片`}上传失败`,
                  );
                },
                submitUrl = videoBuildApiUrl(baseUrl, submitPath),
                abortController = new AbortController();
            if (!requestType)
              throw Error(`模型 ${modelName} 尚未选择视频请求协议，请在模型设置中为此 API 渠道绑定协议`);
            if (
              requestType !== `multipart-video` &&
              requestType !== `multipart` &&
              requestType !== `seedance-json` &&
              requestType !== `json-video` &&
              requestType !== `openai-video`
            )
              throw Error(
                `模型 ${modelName} 的请求协议 ${requestType} 暂未适配，请在设置中检查视频模型请求协议配置`,
              );
            if (requiresReferenceImage && imageReferences.length === 0)
              throw Error(`模型 ${modelName} 需要至少一张参考图片，请先连接图片节点后再生成`);
            if (requiresReferenceVideo && videoReferences.length === 0)
              throw Error(`模型 ${modelName} 需要至少一个参考视频，请先连接视频节点后再生成`);
            if (requiresAnyReference && imageReferences.length === 0 && videoReferences.length === 0)
              throw Error(`模型 ${modelName} 需要至少一张参考图片或一个参考视频，请先连接素材节点后再生成`);
            abortControllersRef.current.set(nodeId, abortController);
            let prompt2 =
              promptParts.length > 0 ?
              `${promptParts.join(`
		`)}\n${prompt}` :
              prompt,
              parameterContext=createVideoParameterContext({profile:effectiveVideoRequestProfile,modelName,baseUrl:videoBaseUrl,resolution,duration,videoDurations,aspectRatio:aspectRatioOverride,nodeAspectRatio:seedanceSourceNode?.data?.selectedAspectRatio}),
              {getFieldValue,videoSizeValue,aspectRatio,requestAspectRatioValue,getVideoResolutionAdapterValue,getVideoAspectRatioAdapterValue,durationValue}=parameterContext;
            validateJixinH3Input(selectedVideoProtocolName, {
              prompt: prompt2,
              duration: durationValue,
              resolution: getVideoResolutionAdapterValue(videoSizeValue),
              ratio: getVideoAspectRatioAdapterValue(),
              imageCount: imageReferences.length,
              videoCount: videoReferences.length,
              audioCount: seedanceAudioRefs.length,
            });
	            if (requestType === `json-video` || requestType === `openai-video` || imported&&requestType===`seedance-json`) {
              let jsonBody=createVideoBaseRequest({model:modelName,prompt:prompt2,requestType,profile:effectiveVideoRequestProfile,context:parameterContext}).body;
              if (ccLimits && effectiveVideoRequestProfile.referenceImageAsArray && effectiveVideoRequestProfile.referenceImageMode === "url" &&
                  effectiveFieldMapping.referenceImage === "images") {
                if (videoReferences.length) jsonBody.videos = await Promise.all(videoReferences.map(url => uploadReferenceMediaForUrlOnlyModel(url, "video")));
                if (seedanceAudioRefs.length) jsonBody.audios = await Promise.all(seedanceAudioRefs.map(url => uploadReferenceMediaForUrlOnlyModel(url, "audio")));
              } else if ((relayVideo || familyVideo || videoModelRequestProfile?.catalogVideoControls) && (videoReferences.length || seedanceAudioRefs.length)) {
                throw Error("当前渠道未配置视频或音频参考，请移除对应素材或切换渠道");
              }
              if (imageReferences.length > 0) {
                let referenceImageField = effectiveFieldMapping.referenceImage || `first_frame_image`;
                if (referenceImagesAsArray) {
                  jsonBody[referenceImageField] = await Promise.all(
                    imageReferences.map((reference) =>
                      (async () => {
                        let referenceUrl = typeof reference === `string` ? reference : reference?.url || ``,
                          imageUrl = referenceImagesAsUrls || (referenceUrl && !/^(https?:|data:)/i.test(referenceUrl)) ?
                          await uploadReferenceMediaForUrlOnlyModel(referenceUrl, `image`) :
                          referenceUrl,
                          itemShape =
                          effectiveVideoRequestProfile?.referenceImageItemShape ||
                          ``;
                        return itemShape === `image_url_object` ?
                          {
                            image_url: imageUrl
                          } :
                          imageUrl;
                      })(),
                    ),
                  );
                } else {
                  let itemShape = effectiveVideoRequestProfile?.referenceImageItemShape || ``,
                    firstReferenceUrl = typeof imageReferences[0] === `string` ? imageReferences[0] : imageReferences[0]?.url || ``,
                    imageUrl = referenceImagesAsUrls || (firstReferenceUrl && !/^(https?:|data:)/i.test(firstReferenceUrl)) ?
                    await uploadReferenceMediaForUrlOnlyModel(firstReferenceUrl, `image`) :
                    firstReferenceUrl;
                  jsonBody[referenceImageField] = itemShape === `image_url_object` ? {
                    image_url: imageUrl
                  } : imageUrl;
                }
              }
              jsonBody=finalizeVideoJsonRequest(jsonBody,{model:modelName,profile:effectiveVideoRequestProfile,context:parameterContext});
              !imported&&console.info(
                `Sending Video API request info: ${safeStringifyRequestForLog({
			                modelName: modelName,
			                protocolName: selectedVideoProtocolName,
			                requestType: requestType,
			                submitUrl: submitUrl,
			                pollPath: pollPathTemplate,
			                body: jsonBody,
			              })}`,
              );
              let submitResponse = await submit(() => fetch(submitUrl, {
                method: `POST`,
                headers: {
                  Authorization: `Bearer ${videoKey}`,
                  "Content-Type": `application/json`,
                },
                body: JSON.stringify(jsonBody),
                signal: abortController.signal,
              }));
              if (!submitResponse.ok) {
                let errorMessage = `API 请求失败: ${submitResponse.status} ${submitResponse.statusText}`;
                try {
                  let errorData = await submitResponse.json();
                  errorMessage =
                    errorData.error && errorData.error.message ?
                    `API 请求失败: ${submitResponse.status} - ${errorData.error.message}` :
                    errorData.message ?
                    `API 请求失败: ${submitResponse.status} - ${errorData.message}` :
                    `API 请求失败: ${submitResponse.status} - ${serializeErrorPreview(errorData)}`;
                } catch {
                  try {
                    let errorText = await submitResponse.text();
                    errorMessage = `API 请求失败: ${submitResponse.status} - ${serializeErrorPreview(errorText)}`;
                  } catch {}
                }
                throw Error(errorMessage);
              }
              let rawResponseText = await submitResponse.text(),
                submitResult;
              try {
                submitResult = rawResponseText ? JSON.parse(rawResponseText) : {};
              } catch (error) {
                throw Error(
                  `视频接口返回了非 JSON 响应，请检查模型绑定的 API 地址是否正确${rawResponseText ? `: ${rawResponseText.slice(0, 160)}` : ``}`,
                );
              }
              !imported&&console.info(
                `Video API submit response: ${safeStringifyRequestForLog({
		                modelName: modelName,
		                submitUrl: submitUrl,
		                response: submitResult,
		              })}`,
              );
              if (submitResult.error) throw Error(submitResult.error.message || `提交任务失败`);
	              let taskId = imported?readRelayField(submitResult,imported.protocol.responseMapping?.taskId):submitResult.id || submitResult.task_id || submitResult.taskId || submitResult.data?.id || submitResult.data?.task_id;
	              if (!taskId) throw Error(`提交成功但未返回任务 ID`);
	              createdVideoTaskId = String(taskId);
	              (updateTaskList &&
                updateTaskList((tasks) => [
                  ...tasks,
                  {
                    id: taskId,
                    type: `video`,
                    provider: `video`,
                    apiBaseUrl: videoBaseUrl,
                    apiConfigId: videoConfig?.id,
                    ...recordedFailureRoute(videoRoute),
                    modelName: modelName,
	                    requestProfile: {
	                      protocolName: selectedVideoProtocolName,
	                      requestType: requestType,
	                      submitPath: submitPath,
	                      submitUrl: submitUrl,
	                      pollPath: pollPathTemplate,
	                      pollUrl: videoBuildApiUrl(baseUrl, replaceTaskPath(pollPathTemplate, taskId)),
	                      contentPath: contentPathTemplate,
	                      referenceImageField: effectiveFieldMapping.referenceImage || `input_reference`,
	                      referenceImageCount: imageReferences.length,
	                      referenceVideoCount: videoReferences.length,
                      requiresReferenceImage: requiresReferenceImage,
                    },
                    projectId: projectIdAtStart,
                    nodeId: nodeId,
                    clientSubmissionId: execution?.submissionId,
                    status: `pending`,
                    progress: 0,
                    createdAt: Date.now(),
                    prompt: prompt,
                  },
                ]),
                setNodes((nodes3) =>
                  nodes3.map((node) =>
                    node.id === nodeId ?
	                    {
	                      ...node,
	                      data: {
	                        ...wanjuanClearProjectAssetBindingsFromData(node.data, [`videoUrl`, `thumbnailUrl`, `resultData`]),
	                        taskId: taskId,
	                        videoUrl: undefined,
	                        thumbnailUrl: undefined,
	                        resultData: undefined
	                      }
	                    } :
                    node,
                  ),
	                ),
	                await persistVideoNodeState({}, {
	                  taskId: taskId,
	                  videoUrl: undefined,
	                  thumbnailUrl: undefined,
	                  resultData: undefined
	                }, {
	                  clearProjectAssetBindings: [`videoUrl`, `thumbnailUrl`, `resultData`]
	                }),
                localStorage.setItem(dailyLimitKey, (edgesList + 1).toString()),
                setDailyGenerationCount(edgesList + 1),
                showToast(`任务提交成功，正在生成中...`));
              let done = false,
                pollCount = 0,
                errorCount = 0,
                responseMapping = effectiveVideoRequestProfile?.responseMapping && typeof effectiveVideoRequestProfile.responseMapping == `object` ? effectiveVideoRequestProfile.responseMapping : {},
                completedStatuses = new Set(
                  [...(Array.isArray(responseMapping.completedValues) ? responseMapping.completedValues : []), `success`, `succeeded`, `completed`]
                    .map((value) => String(value || ``).trim().toLowerCase())
                    .filter(Boolean),
                ),
                failedStatuses = new Set(
                  [...(Array.isArray(responseMapping.failedValues) ? responseMapping.failedValues : []), `failed`, `failure`, `error`, `fail`, `cancelled`, `canceled`, `expired`]
                    .map((value) => String(value || ``).trim().toLowerCase())
                    .filter(Boolean),
                ),
                videoPollingTimeoutMs = Math.max(5e3, (Number(timeoutSeconds) || 600) * 1e3),
                videoPollingStartedAt = Date.now(),
                maxPolls = Math.max(1, Math.ceil(videoPollingTimeoutMs / Math.max(Number(pollIntervalMs) || 3e3, 500))),
                fetchVideoByFileId = async (fileId) => {
                  if (!fileId) return {
                    videoUrl: ``,
                    thumbnailUrl: ``
                  };
                  let apiUrl = buildMediaApiUrl(
                      isXpclawMiniMax23 ? apiOrigin : baseUrl,
                      `/v1/files/retrieve`,
                    ),
                    requestUrl = new URL(apiUrl);
                  requestUrl.searchParams.set(`file_id`, fileId);
                  let response = await fetch(requestUrl.toString(), {
                    headers: {
                      Authorization: `Bearer ${videoKey}`
                    },
                  });
                  if (!response.ok)
                    throw Error(`文件地址获取失败: ${response.status} ${response.statusText}`);
                  let result = await response.json(),
                    downloadUrl = result?.file?.download_url || result?.download_url || ``;
                  return {
                    videoUrl: typeof downloadUrl == `string` ? downloadUrl.replace(/[`\s]/g, ``) : ``,
                    thumbnailUrl: ``,
                  };
                };
              for (; !done;) {
                if (abortController.signal.aborted) throw Error(`生成已取消`);
                if (Date.now() - videoPollingStartedAt >= videoPollingTimeoutMs)
                  throw Error(`视频生成超时，请在设置中增大全局异步轮询最大时长后重试`);
                (await new Promise((resolve) => setTimeout(resolve, pollIntervalMs)),
                  pollCount++,
                  pollCount % 120 == 0 && pollCount < maxPolls && showToast(`视频生成仍在进行中，请耐心等待...`));
                try {
                  let pollUrl = buildMediaApiUrl(baseUrl, replaceTaskPath(pollPathTemplate, taskId)),
                    response = await fetch(pollUrl, {
                      headers: {
                        Authorization: `Bearer ${videoKey}`
                      },
                    });
                  if (!response.ok) throw Error(`Polling failed: ${response.status}`);
                  let data = await response.json(),
                    status = String((imported?readRelayField(data,responseMapping.status):data.status || data.data?.status || data.state || data.base_resp?.status_msg) || ``)
                    .trim()
                    .toLowerCase(),
                    fileId =
                    data.file_id ||
                    data.fileId ||
                    data.data?.file_id ||
                    data.output?.file_id ||
                    data.result?.file_id,
                    directVideoUrl = imported?readRelayField(data,responseMapping.video||responseMapping.url):(
                    data.video_url ||
                    data.videoUrl ||
                    data.url ||
                    data.data?.video_url ||
                    data.data?.videoUrl ||
                    data.data?.url ||
                    data.output?.video_url ||
                    data.output?.videoUrl ||
                    data.result?.video_url ||
                    data.result?.videoUrl ||
                    data.video?.url ||
                    data.artifact?.video?.url ||
                    data.artifact?.video_raw?.url);
                  if (failedStatuses.has(status)) {
                    if (isProviderVideoCancellation(status)) throw new ProviderVideoCancelled();
                    throw Error(`[VIDEO_TASK_FAILED]${extractVideoTaskErrorHelper(data)}`);
                  }
                  if (
                    ((errorCount = 0),
                      completedStatuses.has(status) ||
                      fileId ||
                      directVideoUrl)
                  ) {
                    done = true;
                    !imported&&console.info(
                      `Video API poll completed: ${safeStringifyRequestForLog({
			                      modelName: modelName,
			                      taskId: taskId,
			                      pollUrl: pollUrl,
			                      status: status,
			                      hasFileId: Boolean(fileId),
			                      hasDirectVideoUrl: Boolean(directVideoUrl),
			                    })}`,
                    );
                    let {
                      videoUrl: videoUrl,
                      thumbnailUrl: thumbUrl
                    } =
                    directVideoUrl
                      ?
                      {
                        videoUrl: String(directVideoUrl).replace(/[`\s]/g, ``),
                        thumbnailUrl: ``
                      } :
                      await fetchVideoByFileId(fileId);
                    if (!videoUrl) throw Error(`任务已完成，但未返回视频地址`);
                    updateTaskList &&
                      updateTaskList((nodes3) =>
                        nodes3.map((node) =>
                          node.id === taskId ?
                          {
                            ...node,
                            status: `completed`,
                            progress: 100,
                            resultUrl: videoUrl,
                            thumbnailUrl: thumbUrl,
                          } :
                          node,
                        ),
                      );
                    let width = 320,
                      height = 320,
                      aspectRatio2 = null;
                    if (thumbUrl) {
                      let dimensionMatch = String(thumbUrl)
                        .trim()
                        .match(/^(\d+(?:\.\d+)?)\s*[:xX\/]\s*(\d+(?:\.\d+)?)$/);
                      if (dimensionMatch) {
                        let width2 = Number(dimensionMatch[1]),
                          height2 = Number(dimensionMatch[2]);
                        if (!isNaN(width2) && !isNaN(height2) && height2 > 0) {
                          let aspectRatio3 = width2 / height2;
                          (aspectRatio2 = `${width2} / ${height2}`),
                          aspectRatio3 > 1 ?
                            ((width = Math.min(600, Math.max(320, 360 * aspectRatio3))),
                              (height = width / aspectRatio3)) :
                            aspectRatio3 < 1 ?
                            ((height = 420), (width = height * aspectRatio3)) :
                            ((height = 320), (width = height));
                        }
                      }
                    }
                    (setNodes((nodes3) =>
                          nodes3.map((node) =>
                            node.id === nodeId &&
                            (node.data?.seedanceTaskId === taskId || node.data?.taskId === taskId) ?
                            {
                              ...node,
                              style: {
                              ...node.style,
                              width: width,
                              height: height + 24
	                            },
	                            data: {
	                              ...wanjuanClearProjectAssetBindingsFromData(node.data, [`videoUrl`, `thumbnailUrl`, `resultData`]),
	                              videoUrl: videoUrl,
                              thumbnailUrl: thumbUrl,
                              videoAspectRatio: aspectRatio2,
                              loading: false,
                              progress: 100,
                            },
                          } :
                          node,
                        ),
                      ),
                      await persistVideoNodeState({
                        width: width,
                        height: height + 24
                      }, {
                        videoUrl: videoUrl,
                        thumbnailUrl: thumbUrl,
                        videoAspectRatio: aspectRatio2,
	                        loading: false,
	                        progress: 100,
	                      }, {
	                        clearProjectAssetBindings: [`videoUrl`, `thumbnailUrl`, `resultData`]
	                      }),
                      addGeneratedAsset && videoUrl && addGeneratedAsset(videoUrl, `video`, `generated`),
                      showToast(`视频生成成功！`));
                    break;
                  } else {
                    let progress =
                      data.progress !== undefined && data.progress !== null ?
                      parseInt(data.progress) :
                      Math.min(99, pollCount * 2);
                    progress = Math.min(99, Math.max(0, isNaN(progress) ? pollCount * 2 : progress));
                    (updateTaskList &&
                      updateTaskList((nodes3) =>
                        nodes3.map((node) =>
                          node.id === taskId ?
                          updateTaskRunningProgress(node, progress) :
                          node,
                        ),
                      ),
                      setNodes((nodes3) =>
                          nodes3.map((node) =>
                            node.id === nodeId &&
                            (node.data?.seedanceTaskId === taskId || node.data?.taskId === taskId) ?
                            {
                              ...node,
                              data: {
                              ...node.data,
                              progress: progress
                            }
                          } :
                          node,
                        ),
                      ));
                  }
                } catch (error) {
                  if (error instanceof ProviderVideoCancelled) throw error;
                  if (done || abortController.signal.aborted || error?.message?.startsWith(`[VIDEO_TASK_FAILED]`))
                    throw Error(String(error?.message || error).replace(`[VIDEO_TASK_FAILED]`, ``));
                  (console.warn(`Video polling error.`),
                    errorCount++,
                    errorCount === 5 && showToast(`视频状态查询暂时失败，仍会继续重试...`));
                }
              }
              return;
            }
            let fetchVideoContentUrlByTaskId = async (taskId2, contentPathTemplate2 = contentPathTemplate) => {
                if (!taskId2 || !contentPathTemplate2) return ``;
                let apiUrl = videoBuildApiUrl(baseUrl, replaceTaskPath(contentPathTemplate2, taskId2)),
                  response = await fetch(apiUrl, {
                    headers: {
                      Authorization: `Bearer ${videoKey}`
                    },
                    signal: abortController.signal,
                  });
                if (!response.ok)
                  throw Error(`视频内容获取失败: ${response.status} ${response.statusText}`);
                let videoBlob = await response.blob();
                return URL.createObjectURL(videoBlob);
              };
            let formData = new FormData(),baseRequest=createVideoBaseRequest({model:modelName,prompt:prompt2,requestType,profile:effectiveVideoRequestProfile,context:parameterContext});
            for(const [name,value]of baseRequest.multipartFields)formData.append(name,value);
		            let referencesHandledByAggregation = false;
		            if (referenceMediaAggregation === `comma-separated`) {
		              let orderedEntries = wanjuanBuildReferenceMediaEntries(imageReferences, videoReferences, { kinds: referenceMediaKinds, order: referenceMediaOrder }),
		                referenceUrls = [];
		              for (let entry of orderedEntries) {
		                let publicUrl = await uploadReferenceMediaForUrlOnlyModel(entry.value, entry.kind);
		                publicUrl && referenceUrls.push(publicUrl);
		              }
		              referenceUrls.length > 0 && formData.append(referenceMediaField, referenceUrls.join(`,`));
		              referencesHandledByAggregation = true;
		            }
		            if (
		              (baseRequest.multipartDuration && formData.append(...baseRequest.multipartDuration),
		                !referencesHandledByAggregation && imageReferences.length > 0)
	            )
              if (referenceImagesAsUrls) {
                for (let index = 0; index < imageReferences.length; index++) {
                  let referenceImageUrl = await uploadReferenceMediaForUrlOnlyModel(typeof imageReferences[index] === `string` ? imageReferences[index] : imageReferences[index]?.url || ``, `image`);
                  referenceImageUrl &&
                    formData.append(
                      effectiveFieldMapping.referenceImage ||
                      `input_reference`,
                      referenceImageUrl,
                    );
                }
	              } else
	                for (let index = 0; index < imageReferences.length; index++) {
	                  let dataUrl = await mediaUrlToDataUrl(typeof imageReferences[index] === `string` ? imageReferences[index] : imageReferences[index]?.url || ``);
	                  try {
                    let base64Data = dataUrl.split(`,`)[1],
                      mimeType = dataUrl.split(`,`)[0].split(`:`)[1].split(`;`)[0],
                      binaryString = atob(base64Data),
                      arrayBuffer = new ArrayBuffer(binaryString.length),
                      byteArray = new Uint8Array(arrayBuffer);
                    for (let index2 = 0; index2 < binaryString.length; index2++) byteArray[index2] = binaryString.charCodeAt(index2);
                    let imageBlob = new Blob([arrayBuffer], {
                        type: mimeType
                      }),
                      fileExtension = `png`;
                    (mimeType === `image/jpeg` ?
                      (fileExtension = `jpg`) :
                      mimeType === `image/webp` && (fileExtension = `webp`),
                      formData.append(
                        effectiveFieldMapping.referenceImage ||
                        `input_reference`,
                        imageBlob,
                        `reference_${index + 1}.${fileExtension}`,
                      ));
                  } catch (error) {
                    console.error(`Error processing reference image.`);
                    let imageBlob = await (await fetch(dataUrl)).blob();
                    formData.append(
                      effectiveFieldMapping.referenceImage ||
                      `input_reference`,
                      imageBlob,
                      `reference_${index + 1}.png`,
                    );
                  }
                }
            if (!referencesHandledByAggregation && videoReferences.length > 0)
              if (referenceVideosAsUrls) {
                for (let index = 0; index < videoReferences.length; index++) {
                  let referenceVideoUrl = await uploadReferenceMediaForUrlOnlyModel(videoReferences[index], `video`);
                  referenceVideoUrl &&
                    formData.append(
                      effectiveFieldMapping.referenceVideo ||
                      `input_video`,
                      referenceVideoUrl,
                    );
                }
              } else
                for (let index = 0; index < videoReferences.length; index++) {
                  let dataUrl = videoReferences[index];
                  try {
                    let base64Data = dataUrl.split(`,`)[1],
                      mimeType = dataUrl.split(`,`)[0].split(`:`)[1].split(`;`)[0],
                      binaryString = atob(base64Data),
                      arrayBuffer = new ArrayBuffer(binaryString.length),
                      byteArray = new Uint8Array(arrayBuffer);
                    for (let index2 = 0; index2 < binaryString.length; index2++) byteArray[index2] = binaryString.charCodeAt(index2);
                    let videoBlob = new Blob([arrayBuffer], {
                        type: mimeType
                      }),
                      fileExtension = `mp4`;
                    (mimeType === `video/webm` && (fileExtension = `webm`),
                      formData.append(
                        effectiveFieldMapping.referenceVideo || `input_video`,
                        videoBlob,
                        `reference_video_${index + 1}.${fileExtension}`,
                      ));
                  } catch (error) {
                    console.error(`Error processing reference video.`);
                    let videoBlob = await (await fetch(dataUrl)).blob();
                    formData.append(
                      effectiveFieldMapping.referenceVideo || `input_video`,
                      videoBlob,
                      `reference_video_${index + 1}.mp4`,
                    );
                  }
                }
            if (seedanceAudioRefs.length > 0 && effectiveFieldMapping.referenceAudio) {
              let referenceAudioUrl = await uploadReferenceMediaForUrlOnlyModel(seedanceAudioRefs[0], `audio`);
              referenceAudioUrl && formData.append(effectiveFieldMapping.referenceAudio, referenceAudioUrl);
            }
            !imported&&console.info(
              `Sending Multipart Video API request info: ${safeStringifyRequestForLog({
                modelName: modelName,
                protocolName: selectedVideoProtocolName,
                requestType: requestType,
                submitUrl: submitUrl,
                pollPath: pollPathTemplate,
                fields: Array.from(formData.keys()),
                referenceImageField: effectiveFieldMapping.referenceImage || `input_reference`,
                referenceImageCount: imageReferences.length,
                referenceVideoCount: videoReferences.length,
              })}`,
            );
            let response = await submit(() => fetch(submitUrl, {
              method: `POST`,
              headers: {
                Authorization: `Bearer ${videoKey}`
              },
              body: formData,
              signal: abortController.signal,
            }));
            if (!response.ok) {
              let errorMessage = `API 请求失败: ${response.status} ${response.statusText}`;
              try {
                let errorData = await response.json();
                errorMessage =
                  errorData.error && errorData.error.message ?
                  `API 请求失败: ${response.status} - ${errorData.error.message}` :
                  errorData.message ?
                  `API 请求失败: ${response.status} - ${errorData.message}` :
                  `API 请求失败: ${response.status} - ${serializeErrorPreview(errorData)}`;
              } catch {
                try {
                  let errorText = await response.text();
                  errorMessage = `API 请求失败: ${response.status} - ${serializeErrorPreview(errorText)}`;
                } catch {}
              }
              throw Error(errorMessage);
            }
            let submitResult = await response.json();
            if (submitResult.error) throw Error(submitResult.error.message || `提交任务失败`);
            let fetchVideoByFileId = async (fileId) => {
                if (!fileId) return {
                  videoUrl: ``,
                  thumbnailUrl: ``
                };
                let retrieveUrl = buildMediaApiUrl(baseUrl, `/v1/files/retrieve`),
                  requestUrl = new URL(retrieveUrl);
                requestUrl.searchParams.set(`file_id`, fileId);
                let response2 = await fetch(requestUrl.toString(), {
                  headers: {
                    Authorization: `Bearer ${videoKey}`
                  },
                });
                if (!response2.ok) throw Error(`文件地址获取失败: ${response2.status} ${response2.statusText}`);
                let fileData = await response2.json(),
                  downloadUrl = fileData?.file?.download_url || fileData?.download_url || ``;
                return {
                  videoUrl: typeof downloadUrl == `string` ? downloadUrl.replace(/[`\s]/g, ``) : ``,
                  thumbnailUrl: ``,
                };
              },
              normalizeGenericVideoResult = async (taskResult, taskIdForContent = taskId) => {
                  // 数据驱动优先：若协议 responseMapping 配了视频结果路径(videoUrl/video_url/url/resultUrl 任一)，
                  // 先按协议路径取;取不到再回退下面的硬编码字段瀑布(保证未配协议的旧中转站仍可用)。
                  let readRespPath = (source, path) => {
                    let trimmedPath = String(path || ``).trim(); if (!trimmedPath) return undefined;
                    return trimmedPath.split(`.`).reduce((cur, seg) => {
                      if (cur == null) return undefined;
                      let arrayIndexMatch = seg.match(/^(.+)\[(\d+)\]$/);
                      return arrayIndexMatch ? cur?.[arrayIndexMatch[1]]?.[Number(arrayIndexMatch[2])] : /^\d+$/.test(seg) ? cur?.[Number(seg)] : cur?.[seg];
                    }, source);
                  };
                  let videoRespMapping = effectiveVideoRequestProfile?.responseMapping && typeof effectiveVideoRequestProfile.responseMapping == `object` ? effectiveVideoRequestProfile.responseMapping : {};
                  let mappedVideoUrl = (() => {
                    let paths = videoRespMapping.video || videoRespMapping.videoUrl || videoRespMapping.video_url || videoRespMapping.url || videoRespMapping.resultUrl;
                    paths = Array.isArray(paths) ? paths : paths ? [paths] : [];
                    for (let responsePath of paths) { let resolvedValue = readRespPath(taskResult, responsePath); if (typeof resolvedValue == `string` && resolvedValue.trim()) return resolvedValue.replace(/[`\s]/g, ``); }
                    return ``;
                  })();
                  let videoUrl = mappedVideoUrl || (taskResult.video_url || taskResult.videoUrl || taskResult.data?.result_url || taskResult.data?.video_url || taskResult.data?.videoUrl || taskResult.output?.video_url || taskResult.output?.videoUrl || taskResult.result?.video_url || taskResult.result?.videoUrl || taskResult.video?.url || taskResult.artifact?.video?.url || taskResult.artifact?.video_raw?.url || taskResult.video || taskResult.result_url || taskResult.url)?.replace(
                      /[`\s]/g,
                      ``,
                    ) || ``,
                    thumbnailUrl =
                    (taskResult.thumbnail_url || taskResult.cover_url || taskResult.thumbnail)?.replace(
                      /[`\s]/g,
                      ``,
                    ) || ``,
                    fileId =
                    taskResult.file_id ||
                    taskResult.fileId ||
                    taskResult.data?.file_id ||
                    taskResult.output?.file_id ||
                    taskResult.result?.file_id;
                  return !videoUrl && fileId ?
                    await fetchVideoByFileId(fileId) :
                    !videoUrl && contentPathTemplate ?
                    {
                      videoUrl: await fetchVideoContentUrlByTaskId(taskIdForContent, contentPathTemplate),
                      thumbnailUrl: thumbnailUrl,
                    } :
                    {
                      videoUrl: videoUrl,
                      thumbnailUrl: thumbnailUrl
                    };
                },
                normalizeGenericStatus = (value) =>
                String(value || ``)
                .trim()
                .toLowerCase(),
                taskId = imported?readRelayField(submitResult,imported.protocol.responseMapping?.taskId):submitResult.id || submitResult.task_id || submitResult.taskId || submitResult.data?.id || submitResult.data?.task_id;
            if (!taskId) throw Error(`提交成功但未返回任务 ID`);
            createdVideoTaskId = taskId;
            (updateTaskList &&
              updateTaskList((tasks) => [
                ...tasks,
                {
                  id: taskId,
                  type: `video`,
                  provider: `video`,
                  apiBaseUrl: videoBaseUrl,
                  apiConfigId: videoConfig?.id,
                  ...recordedFailureRoute(videoRoute),
                  modelName: modelName,
	                  requestProfile: {
	                    requestType: requestType,
	                    submitPath: submitPath,
	                    submitUrl: submitUrl,
	                    pollPath: pollPathTemplate,
	                    pollUrl: videoBuildApiUrl(baseUrl, replaceTaskPath(pollPathTemplate, taskId)),
	                    contentPath: contentPathTemplate,
	                    referenceImageField: effectiveFieldMapping.referenceImage || `input_reference`,
                    referenceImageCount: imageReferences.length,
                    referenceVideoCount: videoReferences.length,
                    requiresReferenceImage: requiresReferenceImage,
                  },
                  projectId: projectIdAtStart,
                  nodeId: nodeId,
                  clientSubmissionId: execution?.submissionId,
                  status: `pending`,
                  progress: 0,
                  createdAt: Date.now(),
                  prompt: prompt,
                },
              ]),
              setNodes((nodes3) =>
                nodes3.map((node) =>
                  node.id === nodeId ?
	                  {
	                    ...node,
	                    data: {
	                      ...wanjuanClearProjectAssetBindingsFromData(node.data, [`videoUrl`, `thumbnailUrl`, `resultData`]),
	                      taskId: taskId,
	                      videoUrl: undefined,
	                      thumbnailUrl: undefined,
	                      resultData: undefined
	                    }
	                  } :
                  node,
                ),
	              ),
	              await persistVideoNodeState({}, {
	                taskId: taskId,
	                videoUrl: undefined,
	                thumbnailUrl: undefined,
	                resultData: undefined
	              }, {
	                clearProjectAssetBindings: [`videoUrl`, `thumbnailUrl`, `resultData`]
	              }),
              localStorage.setItem(dailyLimitKey, (edgesList + 1).toString()),
              setDailyGenerationCount(edgesList + 1),
              showToast(`任务提交成功，正在生成中...`));
            let isCompleted = false,
              pollCount = 0,
              failureCount = 0,
              multipartPollingTimeoutMs = Math.max(5e3, (Number(timeoutSeconds) || 600) * 1e3),
              multipartPollingStartedAt = Date.now(),
              maxPollCount = Math.max(1, Math.ceil(multipartPollingTimeoutMs / Math.max(Number(pollIntervalMs) || 3e3, 500)));
            for (; !isCompleted;) {
              if (abortController.signal.aborted) throw Error(`生成已取消`);
              if (Date.now() - multipartPollingStartedAt >= multipartPollingTimeoutMs)
                throw Error(`视频生成超时，请在设置中增大全局异步轮询最大时长后重试`);
              (await new Promise((resolve) => setTimeout(resolve, pollIntervalMs)),
                pollCount++,
                pollCount % 120 == 0 && pollCount < maxPollCount && showToast(`视频生成仍在进行中，请耐心等待...`));
              try {
                let pollResponse = await fetch(
                  videoBuildApiUrl(baseUrl, replaceTaskPath(pollPathTemplate, taskId)), {
                    headers: {
                      Authorization: `Bearer ${videoKey}`
                    },
                  },
                );
                if (pollResponse.ok) {
                  let pollResult = await pollResponse.json(),
                    status = normalizeGenericStatus(
                      // 协议 responseMapping.status 配了状态路径就优先用,否则回退硬编码字段瀑布。
                      (() => {
                        let responseMapping = effectiveVideoRequestProfile?.responseMapping;
                        let statusPathSpec = responseMapping && typeof responseMapping == `object` ? (responseMapping.status || responseMapping.statusPath) : null;
                        statusPathSpec = Array.isArray(statusPathSpec) ? statusPathSpec : statusPathSpec ? [statusPathSpec] : [];
                        for (let statusPathEntry of statusPathSpec) { let statusValue = String(statusPathEntry||``).trim().split(`.`).reduce((reduceAccumulator,pathSegment)=>reduceAccumulator==null?undefined:reduceAccumulator[pathSegment], pollResult); if (statusValue != null && statusValue !== ``) return statusValue; }
                        return pollResult.status || pollResult.data?.status || pollResult.output?.status || pollResult.result?.status || pollResult.task?.status;
                      })(),
                    ),
                    genericDirectVideoUrl =
                    pollResult.video_url ||
                    pollResult.videoUrl ||
                    pollResult.data?.video_url ||
                    pollResult.data?.videoUrl ||
                    pollResult.output?.video_url ||
                    pollResult.output?.videoUrl ||
                    pollResult.result?.video_url ||
                    pollResult.result?.videoUrl ||
                    pollResult.data?.result_url ||
                    pollResult.video?.url ||
                    pollResult.artifact?.video?.url ||
                    pollResult.artifact?.video_raw?.url;
                  let completedValueSet = (() => {
                    let videoResponseMapping = effectiveVideoRequestProfile?.responseMapping;
                    let completedValuesSpec = videoResponseMapping && typeof videoResponseMapping == `object` ? (videoResponseMapping.completedValues || videoResponseMapping.completed) : null;
                    completedValuesSpec = Array.isArray(completedValuesSpec) ? completedValuesSpec.map((item) => normalizeGenericStatus(item)).filter(Boolean) : [];
                    return completedValuesSpec.length ? completedValuesSpec : [`completed`, `complete`, `success`, `succeeded`, `done`, `finished`, `ready`, `succeed`];
                  })();
                  const failedValueSet = (() => {
                    const mapping = effectiveVideoRequestProfile?.responseMapping;
                    const configured = mapping && typeof mapping === `object` ? (mapping.failedValues || mapping.failed) : null;
                    return [...(Array.isArray(configured) ? configured : []), `failed`, `failure`, `error`, `fail`, `expired`, `rejected`].map(normalizeGenericStatus);
                  })();
                  if (isProviderVideoCancellation(status)) throw new ProviderVideoCancelled();
                  if (failedValueSet.includes(status)) throw Error(`[TASK_FAILED]${typeof pollResult.error === `string` ? pollResult.error : extractVideoTaskErrorHelper(pollResult)}`);
                  if (((failureCount = 0), completedValueSet.includes(status) || genericDirectVideoUrl)) {
                    isCompleted = true;
                    let {
                      videoUrl: videoUrl,
                      thumbnailUrl: thumbnailUrl
                    } =
                    await normalizeGenericVideoResult(pollResult);
                    if (!videoUrl) throw Error(`任务已完成，但未返回视频地址`);
                    updateTaskList &&
                      updateTaskList((nodes3) =>
                        nodes3.map((node) =>
                          node.id === taskId ?
                          {
                            ...node,
                            status: `completed`,
                            progress: 100,
                            resultUrl: videoUrl,
                            thumbnailUrl: thumbnailUrl,
                          } :
                          node,
                        ),
                      );
                    let width = 320,
                      height = 320,
                      seedanceNodeRatio = null;
                    if (resolution) {
                      let sizeMatch = String(normalizedVideoSize)
                        .trim()
                        .match(/^(\d+(?:\.\d+)?)\s*[:xX\/]\s*(\d+(?:\.\d+)?)$/);
                      if (sizeMatch) {
                        let ratioWidth = Number(sizeMatch[1]),
                          ratioHeight = Number(sizeMatch[2]);
                        if (!isNaN(ratioWidth) && !isNaN(ratioHeight) && ratioHeight > 0) {
                          let aspectRatio2 = ratioWidth / ratioHeight;
                          (seedanceNodeRatio = `${ratioWidth} / ${ratioHeight}`),
                          aspectRatio2 > 1 ?
                            ((width = Math.min(600, Math.max(320, 360 * aspectRatio2))),
                              (height = width / aspectRatio2)) :
                            aspectRatio2 < 1 ?
                            ((height = 420), (width = height * aspectRatio2)) :
                            ((height = 320), (width = height));
                        }
                      }
                    }
                    (setNodes((nodes3) =>
                        nodes3.map((node) =>
                          node.id === nodeId ?
                          {
                            ...node,
                            style: {
                              ...node.style,
                              width: width,
                              height: height + 24
	                            },
	                            data: {
	                              ...wanjuanClearProjectAssetBindingsFromData(node.data, [`videoUrl`, `thumbnailUrl`, `resultData`]),
	                              videoUrl: videoUrl,
                              thumbnailUrl: thumbnailUrl,
                              videoAspectRatio: seedanceNodeRatio,
                              loading: false,
                              progress: 100,
                            },
                          } :
                          node,
                        ),
                      ),
                      await persistVideoNodeState({
                        width: width,
                        height: height + 24
                      }, {
                        videoUrl: videoUrl,
                        thumbnailUrl: thumbnailUrl,
                        videoAspectRatio: seedanceNodeRatio,
	                        loading: false,
	                        progress: 100,
	                      }, {
	                        clearProjectAssetBindings: [`videoUrl`, `thumbnailUrl`, `resultData`]
	                      }),
                      addGeneratedAsset && videoUrl && addGeneratedAsset(videoUrl, `video`, `generated`),
                      showToast(`视频生成成功！`));
                    break;
                  } else {
                    let progress =
                      pollResult.progress !== undefined && pollResult.progress !== null ?
                      parseInt(pollResult.progress) :
                      pollResult.data?.progress !== undefined &&
                      pollResult.data?.progress !== null ?
                      parseInt(pollResult.data.progress) :
                      Math.min(99, pollCount * 2);
                    progress = Math.min(99, Math.max(0, isNaN(progress) ? pollCount * 2 : progress));
                    (updateTaskList &&
                      updateTaskList((nodes3) =>
                          nodes3.map((node) =>
                            node.id === taskId ?
                            updateTaskRunningProgress(node, progress) :
                          node,
                        ),
                      ),
                      setNodes((nodes3) =>
                        nodes3.map((node) =>
                          node.id === nodeId ?
                          {
                            ...node,
                            data: {
                              ...node.data,
                              progress: progress
                            }
                          } :
                          node,
                        ),
                      ));
                  }
                } else throw Error(`Polling failed: ${pollResponse.status}`);
              } catch (error) {
                if (error instanceof ProviderVideoCancelled) throw error;
                if (
                  (console.warn(`Video polling error.`),
                    error.message && error.message.startsWith(`[TASK_FAILED]`))
                )
                  throw Error(error.message.replace(`[TASK_FAILED]`, ``));
                (failureCount++,
                  failureCount === 5 &&
                  showToast(`视频状态查询暂时失败，仍会继续重试...`));
              }
            }
          } catch (error) {
            let shouldApplyVideoError =
              isCurrentVideoRun() && (!createdVideoTaskId ||
              (nodesRef.current || []).some(
                (node) =>
                  node.id === nodeId &&
                  (node.data?.seedanceTaskId === createdVideoTaskId || node.data?.taskId === createdVideoTaskId),
              ));
            let providerCancelled = error instanceof ProviderVideoCancelled;
            let safeError = providerCancelled ? `服务商报告视频任务已取消` : safeGenerationError(error, "media");
            const failedTaskId=createdVideoTaskId||`video-local-${crypto.randomUUID()}`;
            if(shouldApplyVideoError&&!providerCancelled&&error.name!==`AbortError`)ownRetry(failedTaskId);
            (console.error(providerCancelled ? `Video task cancelled by provider.` : `Video generation failed.`),
              error.name !== `AbortError` &&
              (showToast(safeError),
                updateTaskList &&
                updateTaskList((nodes2) =>
                  createdVideoTaskId ?
                  nodes2.map((node) =>
                    node.id === createdVideoTaskId ?
                    {
                      ...node,
                      status: providerCancelled ? `cancelled` : `failed`,
                      progress: 0,
                      errorMsg: safeError,
                    } :
                    node,
                  ) :
                  [
                    ...nodes2,
                    {
                      id: failedTaskId,
                      type: `video`,
                      provider: `video`,
                      apiBaseUrl: videoBaseUrl,
                      apiConfigId: videoConfig?.id,
                      ...recordedFailureRoute(videoRoute),
                      modelName: modelName,
                      requestProfile: {
                        ...(videoModelRequestProfile || {}),
                        referenceImageField: videoModelRequestProfile?.fieldMapping?.referenceImage || `input_reference`,
                        referenceImageCount: 0,
                        referenceVideoCount: 0,
                        requiresReferenceImage: videoModelRequestProfile?.requiresReferenceImage === true,
                      },
                      projectId: projectIdAtStart,
                      nodeId: nodeId,
                      clientSubmissionId: execution?.submissionId,
                      status: providerCancelled ? `cancelled` : `failed`,
                      progress: 0,
                      createdAt: Date.now(),
                      prompt: videoTaskPromptForDiagnostics || `视频生成任务`,
                      errorMsg: safeError,
                    },
                  ],
                ),
                shouldApplyVideoError &&
                (await persistVideoNodeState({}, {
                  loading: false,
                  errorMessage: safeError,
                  assistantFailedTaskId: providerCancelled?undefined:failedTaskId,
                }, ),
                setNodes((nodes2) =>
                  nodes2.map((node) =>
                    node.id === nodeId &&
                    (!createdVideoTaskId ||
                      node.data?.seedanceTaskId === createdVideoTaskId ||
                      node.data?.taskId === createdVideoTaskId) ?
                    {
                      ...node,
                      data: {
                        ...node.data,
                        loading: false,
                        errorMessage: safeError,
                        assistantFailedTaskId: providerCancelled?undefined:failedTaskId,
                      },
                    } :
                    node,
                  ),
                ))));
          } finally {
            let shouldFinalizeVideoGeneration =
              isCurrentVideoRun() && (!createdVideoTaskId ||
              (nodesRef.current || []).some(
                (node) =>
                  node.id === nodeId &&
                  (node.data?.seedanceTaskId === createdVideoTaskId || node.data?.taskId === createdVideoTaskId),
              ));
            // Retire the controller, not the identity. React may evaluate
            // queued terminal updaters after finally has returned.
            (shouldFinalizeVideoGeneration && abortControllersRef.current.delete(nodeId),
              shouldFinalizeVideoGeneration &&
              setEdges((edges2) =>
                edges2.map((edge) => (edge.target === nodeId ? {
                  ...edge,
                  animated: false
                } : edge)),
              ));
          }
        },
        [
          videoApiKey,
          videoApiUrl,
          videoModel,
          videoDurations,
          apiConfigs,
          videoModelApiBindings,
          videoModelProtocolBindings,
          modelProtocolRegistry,
          videoModelRequestProfiles,
          seedanceUploadMode,
          tosConfig,
          customPublicUploadConfig,
          arkTrustedAssetConfig,
          handleArkTrustedAssetReview,
          planLimits,
          showToast,
          getNodes,
          getEdges,
          setNodesRaw,
          setEdgesRaw,
          updateTaskListRaw,
          addGeneratedAsset,
          membership,
        ],
  );
  return { generateVideo };
}
