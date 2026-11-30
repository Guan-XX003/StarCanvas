// @ts-nocheck
/**
 * sendAgentMessage。自 bundle 抽出，逐字搬运、行为不变。
 */
import { useCallback, useMemo } from "react";
import type { ApiBindings, ApiConfig, ProtocolBindings, ProtocolRegistry, SetAny, Toast } from "../lib/app-types";
import { WANJUAN_DEFAULT_SEEDANCE_UPLOAD_MODE } from "../lib/upload-defaults";
import { mediaUrlToDataUrl } from "../lib/reference-media";
import { readAgentAttachmentFileAsDataUrl, releaseAgentAttachment, sanitizeAgentConversationText, selectKnowledgeChunksForQuery } from "../lib/agent";
import { resolveModelApiBindingIdHelper, resolveModelProtocolBindingHelper } from "../lib/model-binding";
import { wanjuanBoundConnectionKey } from "../lib/managed-relay";
import { serializeErrorPreview } from "../lib/log-utils";
import { containsLikelyAssistantSecret } from "../lib/assistant-onboarding";
import {readAssistantTextResponse} from '../lib/assistant-text-stream';
import {fetchAssistantStream} from '../lib/assistant-stream-fetch';

interface UseSendAgentMessageDeps {
  agentAttachments: any;
  agentComposer: any;
  agentConversations: any;
  agentModelOptions: any;
  apiConfigs: ApiConfig[];
  modelProtocolRegistry: ProtocolRegistry;
  searchAgentLongTermMemory: any;
  selectedAgent: any;
  setAgentAttachments: SetAny;
  setAgentComposer: SetAny;
  setAgentConversations: SetAny;
  showToast2: Toast;
  storeAgentLongTermMemory: any;
  textApiConfigId: any;
  textApiKey: any;
  textApiUrl: any;
  textModelApiBindings: ApiBindings;
  textModelProtocolBindings: ProtocolBindings;
  customPublicUploadConfig: any;
  qiniuConfig: any;
  seedanceUploadMode: any;
  tosConfig: any;
}

export function createAgentMessageSender(deps: UseSendAgentMessageDeps, options: {conversationId?:string;signal?:AbortSignal;strict?:boolean;onWarning?:(code:string)=>void;onText?:(text:string)=>void} = {}) {
  const {
    agentAttachments,
    agentComposer,
    agentConversations,
    agentModelOptions,
    apiConfigs,
    modelProtocolRegistry,
    searchAgentLongTermMemory,
    selectedAgent,
    setAgentAttachments,
    setAgentComposer,
    setAgentConversations,
    showToast2,
    storeAgentLongTermMemory,
    textApiConfigId,
    textApiKey,
    textApiUrl,
    textModelApiBindings,
    textModelProtocolBindings,
    customPublicUploadConfig,
    qiniuConfig,
    seedanceUploadMode,
    tosConfig,
  } = deps;
  const conversationId = options.conversationId || selectedAgent?.id;
  const strict = options.strict === true;
  const failure = code => Object.assign(new Error(code), {code});
  const checkCancelled = () => {if (options.signal?.aborted) throw failure('ASSISTANT_CANCELLED');};
  const memoryOptions = {sessionId:options.conversationId,signal:options.signal};
  const httpFailure = status => failure(status === 401 || status === 403 ? 'ASSISTANT_PROVIDER_AUTH' : status === 402 ? 'ASSISTANT_PROVIDER_QUOTA' : status === 429 ? 'ASSISTANT_PROVIDER_RATE_LIMIT' : status >= 500 ? 'ASSISTANT_PROVIDER_SERVER' : 'ASSISTANT_PROVIDER_REQUEST');
  const sendAgentMessage = async () => {
              checkCancelled();
              if (!selectedAgent || (!agentComposer.trim() && agentAttachments.length === 0))
                return;
              let messageText = agentComposer.trim(),
                selectedAttachments = agentAttachments.slice(0, 6),
                messageContent = messageText || (selectedAttachments.length > 0 ? `请结合我提供的参考内容进行分析。` : ``),
                userMessage = {
                  id: `user-${Date.now()}`,
                  role: `user`,
                  content: messageContent,
                  attachments: selectedAttachments.map((item) => ({
                    id: item.id,
                    name: item.name,
                    type: item.type,
                    mime: item.mime,
                    size: item.size,
                  })),
                  createdAt: Date.now(),
                },
                modelName = selectedAgent.model || agentModelOptions[0] || ``,
                assistantMessageId = `assistant-${Date.now() + 1}`,
                assistantMessage = {
                  id: assistantMessageId,
                  role: `assistant`,
                  content: `正在思考...`,
                  createdAt: Date.now() + 1,
                },
                isPublicUrl = ((url) => {
                  try {
                    let parsedUrl = new URL(url),
                      hostname = parsedUrl.hostname.toLowerCase();
                    if (parsedUrl.protocol !== `http:` && parsedUrl.protocol !== `https:`) return false;
                    if (hostname === `localhost` || hostname.endsWith(`.localhost`)) return false;
                    if (hostname === `::1` || hostname === `[::1]`) return false;
                    let ipv4Match = hostname.match(/^\d+\.\d+\.\d+\.\d+$/);
                    if (ipv4Match) {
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
                }),
                isNonVideoUrl = ((url) => {
                  try {
                    let parsedUrl = new URL(url),
                      pathname = decodeURIComponent(parsedUrl.pathname || ``).toLowerCase(),
                      queryString = decodeURIComponent(parsedUrl.search || ``).toLowerCase(),
                      pathAndQuery = `${pathname}${queryString}`;
                    return (
                      /\.(mp4|webm|mov|m4v|mpeg|mpg|avi|mkv)(?:$|[?#])/i.test(pathAndQuery) ||
                      /(?:^|[?&])(?:mime|content[-_]?type|response-content-type)=video(?:\/|%2f)/i.test(
                        queryString,
                      ) ||
                      /(?:^|[?&])filename=[^&]+\.(mp4|webm|mov|m4v|mpeg|mpg|avi|mkv)(?:$|&)/i.test(
                        queryString,
                      )
                    );
                  } catch {
                    return false;
                  }
                }),
                resolveFileUri = (async (attachment) => {
	                  let mediaUrl = String(attachment?.url || ``).trim();
	                  if (!mediaUrl) return ``;
	                  if (/^blob:/i.test(mediaUrl)) {
		                    if (Number(attachment?.size || 0) > 0 && Number(attachment?.size || 0) < 1024)
		                      throw Error(`参考视频文件过小或无效，请重新选择真实视频文件`);
			                    let dataUrl = await (attachment?.file ? readAgentAttachmentFileAsDataUrl(attachment) : mediaUrlToDataUrl(mediaUrl));
			                    if (/^data:/i.test(dataUrl)) {
		                      let mimeType = /^video\//i.test(String(attachment?.mime || ``).trim()) ?
		                        String(attachment?.mime || ``).trim() :
		                        `video/mp4`,
		                        dataUrlMatch = dataUrl.match(/^data:([^;,]*)(;base64)?,(.*)$/s);
		                      mediaUrl = dataUrlMatch && !/^video\//i.test(dataUrlMatch[1] || ``) ?
		                        `data:${mimeType}${dataUrlMatch[2] || `;base64`},${dataUrlMatch[3] || ``}` :
		                        dataUrl;
		                    } else mediaUrl = String(attachment?.url || ``).trim();
		                  }
	                  if (/^https?:\/\//i.test(mediaUrl) && isPublicUrl(mediaUrl) && isNonVideoUrl(mediaUrl)) return mediaUrl;
	                  let uploadMode = seedanceUploadMode || WANJUAN_DEFAULT_SEEDANCE_UPLOAD_MODE;
	                  try {
                    let uploadResult =
                      uploadMode === `tos` &&
                      window.wanjuanDesktop &&
                      typeof window.wanjuanDesktop.uploadTosMedia == `function` ?
                      await window.wanjuanDesktop.uploadTosMedia({
                        url: mediaUrl,
                        kind: `video`,
                        mime: attachment?.mime || `video/mp4`,
                        filename: attachment?.name || `agent-video-${Date.now()}.mp4`,
                        tos: tosConfig || {},
                      }) :
                      uploadMode === `custom` &&
                      window.wanjuanDesktop &&
                      typeof window.wanjuanDesktop.uploadCustomPublicMedia ==
                      `function` ?
                      await window.wanjuanDesktop.uploadCustomPublicMedia({
                        url: mediaUrl,
                        kind: `video`,
                        mime: attachment?.mime || `video/mp4`,
                        filename: attachment?.name || `agent-video-${Date.now()}.mp4`,
                        customUpload: customPublicUploadConfig || {},
                      }) :
                      uploadMode === `qiniu` &&
                      window.wanjuanDesktop &&
                      typeof window.wanjuanDesktop.uploadQiniuMedia ==
                      `function` ?
                      await window.wanjuanDesktop.uploadQiniuMedia({
                        url: mediaUrl,
                        kind: `video`,
                        mime: attachment?.mime || `video/mp4`,
                        filename: attachment?.name || `agent-video-${Date.now()}.mp4`,
                        qiniu: qiniuConfig || {},
                      }) :
                      window.wanjuanDesktop &&
                      typeof window.wanjuanDesktop.uploadPublicMedia == `function` ?
                      await window.wanjuanDesktop.uploadPublicMedia({
                        url: mediaUrl,
                        kind: `video`,
                        mime: attachment?.mime || `video/mp4`,
                        filename: attachment?.name || `agent-video-${Date.now()}.mp4`,
                      }) :
                      null;
	                    if (uploadResult?.ok === false) throw Error(uploadResult?.error || `上传服务没有返回可用地址`);
	                    return /^https?:\/\//i.test(uploadResult?.url || ``) && isPublicUrl(uploadResult.url) ?
	                      uploadResult.url :
                      /^https?:\/\//i.test(mediaUrl) && isPublicUrl(mediaUrl) ?
                      mediaUrl :
                      ``;
                  } catch (error) {
	                    throw Error(`参考视频上传失败，未发送到模型：${error?.message || error}`);
	                  }
	                }),
	                resolveDataUrl = async (attachment) => {
                      const value = attachment?.file && (strict || /^blob:/i.test(String(attachment?.url || ``))) ?
                        await readAgentAttachmentFileAsDataUrl(attachment) : await mediaUrlToDataUrl(attachment.url);
                      if(strict && (typeof value!=='string'||!/^data:(?:image|video)\/[a-zA-Z0-9.+-]+;base64,[A-Za-z0-9+/]+={0,2}$/.test(value)))throw failure('ASSISTANT_MEDIA_UNAVAILABLE');
                      return value;
                    },
	                resolveGeminiInlineVideoPart = (async (video) => {
	                  let dataUrl = await resolveDataUrl(video),
	                    dataUrlMatch = String(dataUrl || ``).match(/^data:([^;,]*)(;base64)?,(.*)$/s);
	                  if (!dataUrlMatch || !dataUrlMatch[2] || !dataUrlMatch[3])
	                    throw Error(`参考视频未能转为模型可读取的视频内容，请重新选择本地视频文件或检查资源文件是否存在`);
	                  let mimeType = /^video\//i.test(String(dataUrlMatch[1] || ``).trim()) ?
	                    String(dataUrlMatch[1] || ``).trim() :
	                    /^video\//i.test(String(video?.mime || ``).trim()) ?
	                    String(video?.mime || ``).trim() :
	                    `video/mp4`;
	                  return {
	                    inlineData: {
	                      mimeType: mimeType,
	                      data: String(dataUrlMatch[3] || ``).replace(/\s+/g, ``),
	                    },
	                  };
	                });
              (setAgentConversations((prevConversations) => ({
                  ...prevConversations,
                  [conversationId]: [...(prevConversations[conversationId] || []), userMessage, assistantMessage],
                })),
                setAgentComposer(``),
                setAgentAttachments(() => []));
              try {
                let apiBindingId =
                  (strict && selectedAgent.apiConfigId) ||
                  resolveModelApiBindingIdHelper(
                    textModelApiBindings,
                    modelName,
                    selectedAgent.apiConfigId || textApiConfigId,
                  ) ||
                  selectedAgent.apiConfigId ||
                  textApiConfigId,
                  apiBinding = apiConfigs.find((binding) => binding.id === apiBindingId),
                  apiUrl = apiBinding ? (apiBinding.url || ``) : textApiUrl,
                  apiKey = apiBinding ? wanjuanBoundConnectionKey(apiBinding) : textApiKey,
                  baseUrl = String(apiUrl || ``).replace(/\/$/, ``),
                  apiHost = (() => {
                    try {
                      return new URL(baseUrl).host;
                    } catch {
                      return baseUrl;
                    }
                  })(),
                  protocolBinding = resolveModelProtocolBindingHelper(
                    textModelProtocolBindings,
                    modelName,
                    textModelProtocolBindings?.[modelName],
                  ),
                  protocolConfig = modelProtocolRegistry?.[protocolBinding],
                  isVectorEngineHost = /(?:^|\.)api\.vectorengine\.ai$/i.test(String(apiHost || ``)),
                  requestType =
                  protocolConfig?.requestType ||
                  (/generatecontent/i.test(
                      [modelName, protocolBinding, protocolConfig?.requestType, protocolConfig?.submitPath].filter(Boolean).join(` `),
                    ) || /gemini/i.test(String(modelName || ``)) ?
                    `gemini-generate-content` :
                    `openai-chat`);
                if (strict && selectedAgent.apiConfigId && !apiBinding) throw failure('ASSISTANT_API_REQUIRED');
                if (!modelName) throw strict ? failure('ASSISTANT_MODEL_REQUIRED') : Error(`请先在智能体里绑定文本模型`);
                if (!apiKey) throw strict ? failure('ASSISTANT_ROLE_KEY_REQUIRED') : Error(`请先在设置中配置文本大模型 API Key`);
                if (strict && !apiUrl) throw failure('ASSISTANT_API_REQUIRED');
                if (strict && !['openai-chat','openai-responses','gemini-generate-content'].includes(requestType)) throw failure('ASSISTANT_PROTOCOL_UNSUPPORTED');
                if (strict && selectedAttachments.some(item => item.type === 'video') && requestType !== 'gemini-generate-content') throw failure('ASSISTANT_VIDEO_UNSUPPORTED');
                if (strict && selectedAttachments.some(item => item.type === 'document')) throw failure('ASSISTANT_DOCUMENT_UNSUPPORTED');
                let conversationHistory = (agentConversations[conversationId] || [])
                  .filter((message) => message.role === `user` || message.role === `assistant`)
                  .concat([userMessage])
                  .slice(-12),
                  systemPrompt = String(selectedAgent.systemPrompt || ``).trim(),
                  knowledgeText = String(selectedAgent.knowledge || ``).trim(),
                  knowledgeChunks = selectKnowledgeChunksForQuery(
                    selectedAgent.knowledgeFiles || [],
                    messageContent,
                    6e3,
                    6,
                  ),
                  knowledgeChunksText = knowledgeChunks
                  .map(
                    (chunk, index) =>
                    `片段${index + 1}｜${chunk.fileName}\n${String(chunk.text || ``).trim()}`,
                  )
                  .join(`\n\n`),
                  longTermMemory = await searchAgentLongTermMemory(selectedAgent, messageContent, memoryOptions).catch((error) => {
                    checkCancelled();
                    if (strict) {options.onWarning?.('ASSISTANT_MEMORY_READ_FAILED');return '';}
                    console.warn('Mem0 memory search failed');showToast2(error?.message || `Mem0 记忆检索失败`);return '';
                  }),
                  parsedTemperature = Number.parseFloat(selectedAgent.temperature ?? `0.7`),
                  temperature = Number.isFinite(parsedTemperature) ? parsedTemperature : 0.7,
                  fullSystemPrompt = `${systemPrompt || `你是一个智能体助手，请基于角色设定完成用户任务。`}${knowledgeText ? `\n\n已知知识库摘要：\n${knowledgeText}` : ``}${knowledgeChunksText ? `\n\n与当前问题相关的知识片段：\n${knowledgeChunksText}` : ``}${longTermMemory ? `\n\n长期记忆（由 Mem0 检索，仅作为上下文参考，不要生硬复述）：\n${longTermMemory}` : ``}`,
                  imageAttachments = selectedAttachments.filter((attachment) => attachment.type === `image`),
                  videoAttachments = selectedAttachments.filter((attachment) => attachment.type === `video`),
                  responseText = ``;
                checkCancelled();
                if (strict && (containsLikelyAssistantSecret(fullSystemPrompt) || conversationHistory.some(message => containsLikelyAssistantSecret(message.content)))) throw failure('ASSISTANT_SENSITIVE_INPUT');
                if (requestType === `gemini-generate-content`) {
	                  let parts = [],
	                    conversationText = conversationHistory
	                    .map((message) =>
	                      `${message.role === `assistant` ? `助手` : `用户`}：${sanitizeAgentConversationText(message.content).trim()}`,
	                    )
                    .join(`\n\n`),
                    requestBody = {
                      contents: [{
                        role: `user`,
                        parts: [{
                          text: `${fullSystemPrompt}\n\n以下是当前会话，请继续回答用户最后一条消息：\n\n${conversationText}`,
                        }, ],
                      }, ],
                      generationConfig: {
                        temperature: temperature
                      },
                    },
                    submitPath = String(protocolConfig?.submitPath || ``)
                    .trim()
                    .replace(/\{model\}/gi, encodeURIComponent(modelName))
                    .replace(/\{apiKey\}/gi, encodeURIComponent(apiKey)),
                    endpointPath =
                    submitPath ||
                    `/v1beta/models/${encodeURIComponent(modelName)}:generateContent`,
                    streamEndpoint=options.onText&&/:generateContent(?:\?|$)/i.test(endpointPath)?endpointPath.replace(/:generateContent/i,':streamGenerateContent')+(endpointPath.includes('?')?'&':'?')+'alt=sse':endpointPath,
                    requestUrl = /^https?:\/\//i.test(endpointPath) ?
                    streamEndpoint :
                    `${strict && endpointPath.startsWith('/v1beta/') ? baseUrl.replace(/\/(?:v1|v1beta)$/i,'') : baseUrl}${streamEndpoint.startsWith(`/`) ? `` : `/`}${streamEndpoint}`,
                    headers = {
                      "Content-Type": String(protocolConfig?.contentType || `application/json`).trim() ||
                        `application/json`,
                    };
                  for (let image of imageAttachments)
                    try {
                      let dataUrl = await resolveDataUrl(image),
                        imageDataMatch = dataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
                      if(strict&&!imageDataMatch)throw failure('ASSISTANT_MEDIA_UNAVAILABLE');
                      imageDataMatch &&
                        parts.push({
                          inlineData: {
                            mimeType: imageDataMatch[1],
                            data: imageDataMatch[2]
                          }
                        });
                    } catch (error) {
                      if (strict) throw failure('ASSISTANT_MEDIA_UNAVAILABLE');
                      console.warn(`Failed to process agent image for Gemini`, image, error);
                    }
	                  for (let video of videoAttachments)
	                    try {
	                      parts.push(await resolveGeminiInlineVideoPart(video));
                    } catch (error) {
                      throw Error(`参考视频处理失败，未发送到模型：${error?.message || error}`);
                    }
                  requestBody.contents[0].parts.push(...parts),
                    String(protocolConfig?.authType || ``).trim().toLowerCase() ===
                    `x-goog-api-key` &&
                    /(?:generativelanguage|googleapis|google\.com)/i.test(baseUrl) &&
                    !isVectorEngineHost ?
                    (headers[`x-goog-api-key`] = apiKey) :
                    (headers.Authorization = `Bearer ${apiKey}`);
                  checkCancelled();
                  let response = await (options.onText?fetchAssistantStream:fetch)(requestUrl, {
                    signal: options.signal,
                    starcanvasStream: !!options.onText,
                    starcanvasNoRetry: strict,
                    method: `POST`,
                    headers: headers,
                    body: JSON.stringify(requestBody),
                  });
                  if (!response.ok) {
                    if (strict) {await response.body?.cancel?.().catch(()=>{});throw httpFailure(response.status);}
                    let errorMessage = `API Error: ${response.status} ${response.statusText}`;
                    try {
                      let errorBody = await response.json();
                      errorMessage =
                        errorBody?.error?.message ||
                        errorBody?.message ||
                        `API Error: ${response.status} - ${serializeErrorPreview(errorBody)}`;
                    } catch {}
                    throw Error(errorMessage);
                  }
                  if(options.onText)responseText=await readAssistantTextResponse(response,'gemini',{signal:options.signal,onText:options.onText});
                  else {let responseData = await response.json();
                  responseText =
                    responseData?.candidates?.[0]?.content?.parts
                    ?.map((part) => part.text || ``)
                    .join(``)
                    .trim() || ``;}
                } else if (requestType === `openai-responses`) {
	                  let messages = conversationHistory
	                    .slice(0, -1)
	                    .map((message) => ({
	                      role: message.role === `assistant` ? `assistant` : `user`,
	                      content: sanitizeAgentConversationText(message.content),
	                    })),
                    contentParts = [{
                      type: `input_text`,
                      text: messageContent || ` `
                    }];
                  for (let image of imageAttachments)
                    try {
                      let dataUrl = await resolveDataUrl(image),
                        imageUrl = dataUrl;
                      !dataUrl.startsWith(`data:image/`) &&
                        !/^https?:/i.test(dataUrl) &&
                        (imageUrl = `data:${image.mime || `image/png`};base64,${dataUrl.split(`,`).pop()}`),
                        contentParts.push({
                          type: `input_image`,
                          image_url: imageUrl
                        });
                    } catch (error) {
                      if (strict) throw failure('ASSISTANT_MEDIA_UNAVAILABLE');
                      console.warn(`Failed to process agent image for Responses`, image, error);
                    }
                  for (let video of videoAttachments)
                    try {
                      let fileUri = await resolveFileUri(video);
                      fileUri &&
                        contentParts.push({
                          type: `input_text`,
                          text: `参考视频链接：${fileUri}`,
                        });
                    } catch (error) {
                      throw Error(`参考视频处理失败，未发送到模型：${error?.message || error}`);
                    }
                  checkCancelled();
                  let requestUrl = `${baseUrl.replace(/\/v1$/i, '')}/v1/responses`,
                    response = await (options.onText?fetchAssistantStream:fetch)(requestUrl, {
                      signal: options.signal,
                      starcanvasStream: !!options.onText,
                      starcanvasNoRetry: strict,
                      method: `POST`,
                      headers: {
                        Authorization: `Bearer ${apiKey}`,
                        "Content-Type": `application/json`,
                      },
                      body: JSON.stringify({
                        model: modelName,
                        ...(options.onText?{stream:true}:{}),
                        input: [{
                            role: `system`,
                            content: fullSystemPrompt
                          },
                          ...messages,
                          {
                            role: `user`,
                            content: contentParts
                          },
                        ],
                        temperature: temperature,
                      }),
                    });
                  if (!response.ok) {
                    if (strict) {await response.body?.cancel?.().catch(()=>{});throw httpFailure(response.status);}
                    let errorMessage = `API Error: ${response.status} ${response.statusText}`;
                    try {
                      let errorBody = await response.json();
                      errorMessage =
                        errorBody?.error?.message ||
                        errorBody?.message ||
                        `API Error: ${response.status} - ${serializeErrorPreview(errorBody)}`;
                    } catch {}
                    throw Error(errorMessage);
                  }
                  if(options.onText)responseText=await readAssistantTextResponse(response,'openai-responses',{signal:options.signal,onText:options.onText});
                  else {let responseData = await response.json();
                  responseText =
                    String(responseData?.output_text || ``).trim() ||
                    responseData?.output
                    ?.flatMap((item) => item?.content || [])
                    ?.map((part) => part?.text || ``)
                    ?.join(``)
                    ?.trim() ||
                    ``;}
                } else {
                  let requestUrl = `${baseUrl.replace(/\/v1$/i, '')}/v1/chat/completions`,
                    messages = [{
                        role: `system`,
                        content: fullSystemPrompt
	                      },
	                      ...conversationHistory.slice(0, -1).map((message) => ({
	                        role: message.role === `assistant` ? `assistant` : `user`,
	                        content: sanitizeAgentConversationText(message.content),
	                      })),
                    ],
                    contentParts = [{
                      type: `text`,
                      text: messageContent || ` `
                    }];
                  for (let image of imageAttachments)
                    try {
                      let dataUrl = await resolveDataUrl(image),
                        imageUrl = dataUrl;
                      !dataUrl.startsWith(`data:image/`) &&
                        !/^https?:/i.test(dataUrl) &&
                        (imageUrl = `data:${image.mime || `image/png`};base64,${dataUrl.split(`,`).pop()}`),
                        contentParts.push({
                          type: `image_url`,
                          image_url: {
                            url: imageUrl
                          }
                        });
                    } catch (error) {
                      if (strict) throw failure('ASSISTANT_MEDIA_UNAVAILABLE');
                      console.warn(`Failed to process agent image for Chat`, image, error);
                    }
	                  for (let video of videoAttachments)
	                    try {
	                      let fileUri = await resolveFileUri(video);
	                      fileUri && contentParts.push({
	                        type: `text`,
	                        text: `参考视频链接：${fileUri}`
	                      });
                    } catch (error) {
                      throw Error(`参考视频处理失败，未发送到模型：${error?.message || error}`);
                    }
                  messages.push({
                    role: `user`,
                    content: contentParts
                  });
                  checkCancelled();
                  let response = await (options.onText?fetchAssistantStream:fetch)(requestUrl, {
                    signal: options.signal,
                    starcanvasStream: !!options.onText,
                    starcanvasNoRetry: strict,
                    method: `POST`,
                    headers: {
                      Authorization: `Bearer ${apiKey}`,
                      "Content-Type": `application/json`,
                    },
                    body: JSON.stringify({
                      model: modelName,
                      ...(options.onText?{stream:true}:{}),
                      messages: messages,
                      temperature: temperature,
                    }),
                  });
                  if (!response.ok) {
                    if (strict) {await response.body?.cancel?.().catch(()=>{});throw httpFailure(response.status);}
                    let errorMessage = `API Error: ${response.status} ${response.statusText}`;
                    try {
                      let errorBody = await response.json();
                      errorMessage =
                        errorBody?.error?.message ||
                        errorBody?.message ||
                        `API Error: ${response.status} - ${serializeErrorPreview(errorBody)}`;
                    } catch {}
                    throw Error(errorMessage);
                  }
                  if(options.onText)responseText=await readAssistantTextResponse(response,'openai-chat',{signal:options.signal,onText:options.onText});
                  else {let responseData = await response.json();
                  responseText =
                    Array.isArray(responseData?.choices?.[0]?.message?.content) ?
                    responseData.choices[0].message.content
                    .map((message) => message?.text || message?.content || ``)
                    .join(``)
                    .trim() :
                    String(responseData?.choices?.[0]?.message?.content || ``).trim();}
                }
                if (!String(responseText || ``).trim()) throw Error(`模型没有返回有效内容`);
                checkCancelled();
                setAgentConversations((prevConversations) => ({
                  ...prevConversations,
                  [conversationId]: (prevConversations[conversationId] || []).map((item) =>
                    item.id === assistantMessageId ? {
                      ...item,
                      content: responseText,
                      createdAt: Date.now()
                    } : item,
                  ),
                }));
                if (strict) await storeAgentLongTermMemory(selectedAgent,messageContent,responseText,memoryOptions).catch(() => {checkCancelled();options.onWarning?.('ASSISTANT_MEMORY_WRITE_FAILED');});
                else storeAgentLongTermMemory(selectedAgent,messageContent,responseText).catch(error => {console.warn('Mem0 memory store failed');showToast2(error?.message || `Mem0 记忆写入失败`);});
                checkCancelled();
                return responseText;
              } catch (error) {
                if (strict) {
                  if (options.signal?.aborted) throw failure('ASSISTANT_CANCELLED');
                  throw failure(/^ASSISTANT_[A-Z_]+$/.test(error?.code || '') ? error.code : 'ASSISTANT_PROVIDER_REQUEST');
                }
                let agentErrorMessage = error?.message || `智能体回复失败`;
                (console.error(error),
                  showToast2(agentErrorMessage),
                  setAgentConversations((item) => ({
                    ...item,
                    [conversationId]: (item[conversationId] || []).map((conversationEntry) =>
                      conversationEntry.id === assistantMessageId ?
                      {
                        ...conversationEntry,
                        content: `请求失败：${agentErrorMessage}`,
                        createdAt: Date.now(),
                      } :
                      conversationEntry,
                    ),
                  })));
              } finally {
                selectedAttachments.forEach(releaseAgentAttachment);
              }
            };
  return { sendAgentMessage };
}

// Both legacy role chat and the encrypted workspace use the same request
// builder. The workspace supplies session ownership and strict cancellation.
export function use_sendAgentMessage(deps: UseSendAgentMessageDeps) {
  return createAgentMessageSender(deps);
}
