import { normalizeModelBindingKeyHelper } from "./model-binding";
import { isQueuedImageModel, queuedImageProtocol } from "./queued-image";
import { catalogVideoContract } from "./video-catalog-contract";
import { isSeedanceVideo } from "./video-model-routing";
import { JIXIN_H3_PROTOCOL, JIXIN_H3_PROTOCOL_NAME } from "./jixin-h3";
import { familyVideoProtocol } from "./video-family-presets";
import { configurationSlots } from "./assistant-configuration";
import { validateButlerProtocolSafety } from "./butler-protocol-safety";
import { wanjuanButlerBuildProviderProtocol } from "./config-butler";
import { WANJUAN_JIXIN_DEFAULT_API_URL, wanjuanBuildJixinBuiltinBasePatch } from "./jixin-catalog";
import { appendConnectionModels, listJixinTemplateModels, type ConnectionModel } from "./model-connections";
import { normalizeRelayBase, scanRelayCatalog } from "./relay-catalog";
import { readRelayCatalogPage } from "./relay-network";

type Category = keyof typeof configurationSlots;
export type ConnectReceipt = {
  added: number; unsupported: number; skipped: number; pending: string[];
  groups: Partial<Record<Category | "jimeng", string[]>>;
  skippedGroups?: Partial<Record<Category | "jimeng", string[]>>;
};
export type ConnectRequest = {
  address: string; key: string; signal: AbortSignal; saving: () => void;
};
export type AutoConnect = (request: ConnectRequest) => Promise<ConnectReceipt>;

function fail(code: string): never { throw new Error(code); }

export function connectionBase(input: string) {
  if (input.length > 2048 || /[\s\\]/.test(input.trim()) || !/^https:\/\//i.test(input.trim())) return "";
  const base = normalizeRelayBase(input);
  if (!base) return "";
  // Users paste either the API root, its v1 base or the full endpoint.
  return base.replace(/\/v1(?:\/(?:models|chat\/completions|responses|images\/(?:generations|edits)|videos|audio\/(?:speech|transcriptions)))?$/i, "");
}

// The server can name a supported capability. It cannot supply URLs, headers,
// scripts or a request body. Only code-owned adapters are installed.
const endpointKinds = new Map<string, string>([
  ["/v1/chat/completions","chat"], ["chat/completions","chat"], ["openai-chat","chat"], ["chat","chat"],
  ["/v1/responses","responses"], ["openai-responses","responses"], ["responses","responses"],
  ["/v1/images/generations","image"], ["images/generations","image"], ["openai-images","image"], ["image-generation","image"],
  ["json-video","video"], ["/v1/video/create","video"], ["seedance-json","video"], ["/api/v3/contents/generations/tasks","video"], ["/contents/generations/tasks","video"],
  ["text-to-video","video"], ["image-to-video","video"], ["video-generation","video"],
  ["text-to-image","image"], ["image-to-image","image"], ["openai-image","image"],
  ["speech","speech"], ["audio/speech","speech"], ["audio/transcriptions","transcription"],
  ["video","video"], ["text-video","video"], ["image-video","video"],
  ["image","image"], ["text-image","image"], ["image-image","image"],
  ["text","chat"], ["chat-completion","chat"], ["chat-completions","chat"],
  ["automatic-speech-recognition","transcription"], ["text-to-music","music"],
  ["text-to-speech","speech"], ["speech-to-text","transcription"], ["asr","transcription"],
  ["text-generation","chat"], ["openai-chat-completions","chat"],
  ["/v1/videos","video"], ["multipart-video","video"], ["openai-video","video"],
  ["/v1/audio/speech","speech"], ["openai-audio-speech","speech"], ["tts","speech"],
  ["/v1/audio/transcriptions","transcription"], ["openai-audio-transcription","transcription"], ["transcription","transcription"],
  ["/suno/submit/music","music"], ["suno-music","music"],
]);
function family(name: string) {
  // Channel prefixes are retained in the submitted ID. Strip them only for recognition.
  const id = name.toLowerCase().split("/").pop()!.replace(/^(?:jx-(?:az|kiro|fast|std|eco|cloud)|zyg)-/, "");
  if (/embedding|rerank|moderation|realtime|search-preview|computer-use|codex|deep-research/.test(id)) return "";
  if (/^(?:whisper-1|gpt-4o(?:-mini)?-transcribe)(?:-\d{4}-\d\d-\d\d)?$/.test(id)) return "transcription";
  if (/^(?:tts-1(?:-hd)?|gpt-4o-mini-tts)(?:-\d{4}-\d\d-\d\d)?$/.test(id)) return "speech";
  if (/^(?:dall-e-[23]|gpt-image-\d+(?:\.\d+)?(?:-mini|-pro)?|chatgpt-image-latest)$/.test(id)) return "image";
  if (/^gemini-(?:[0-9.]+-(?:flash|pro)-image(?:-preview)?|nano-banana-[0-9.]+)$/.test(id)) return "image";
  if (/^(?:nano[-_]banana(?:[-_](?:pro|[0-9.]+))?|muse[-_]image(?:[-_][0-9.]+)?)(?:-[1248]k)?$/.test(id)) return "image";
  if (/nano[-_]banana|muse[-_]image/.test(id)) return "";
  if (/^minimax h3(?: 768 spica|-self)?$/.test(id)) return "video";
  if (/^omni(?:_1_2)?_flash(?:-|$)/.test(id)) return "video";
  if (isSeedanceVideo(name) || /^(?:cc-muse2|(?:zyg-)?muse-video(?:-v2|-fl)?)$/.test(id)) return "video";
  if (/^(?:muse(?:2|[-_]video)?|veo[-_.]?\d|kling[-_.]?(?:v?\d|video)|hailuo[-_.]?\d|minimax[-_]hailuo|grok-imagine-video|wan[-_.]?\d.*(?:t2v|i2v|video)|pika[-_.]?\d)(?:[-_.]|$)/.test(id)) return "video";
  if (/^(?:seedream|doubao-seedream|imagen|flux[-_.]?1|stable-diffusion|sdxl)(?:[-_.]|$)/.test(id)) return "image";
  if (/^sora-2(?:-pro)?(?:-\d{4}-\d\d-\d\d)?$/.test(id)) return "video";
  if (/^suno[-_]music$/.test(id)) return "music";
  if (/image|vision-generation|speech|audio|transcrib|video|music|tts|asr|instruct$/.test(id)) return "";
  if (/^(?:minimax-m[2-9]|mimo-v[2-9]|step-[3-9]|hy[34]|kimi-k3|qwen4|gpt-6|gemini-4|gemini-helium|claude-fable|deepseek-flash)(?:[.-]|$)/.test(id)) return "chat";
  if (/^(?:gpt-(?:3\.5|4o?|5)(?:[.-]|$)|o[134](?:-|$)|deepseek-(?:chat|reasoner|v[34]|r1)|claude-(?:haiku|sonnet|opus|[34])|gemini-[123][.\d-]|qwen(?:[23]|-plus|-turbo|-max)|glm-[45]|kimi-k[12]|grok-[34]|chatgpt-4o)/.test(id)) return "chat";
  return "";
}

// A catalog can declare the output task even for a provider-specific opaque ID.
function catalogFormats(item:any): string[] {
  const hints = [item?.supported_endpoints, item?.supported_endpoint_types, item?.endpoints,
    item?.request_type, item?.requestType, item?.task, item?.pipeline_tag].flat().filter(Boolean);
  if (hints.every(h=>h==="openai") && Array.isArray(item?.capabilities)) hints.push(...item.capabilities);
  if (hints.every(h=>h==="openai") && typeof item?.capabilities === "object" && item.capabilities) {
    for (const [key,value] of Object.entries(item.capabilities)) if (value === true && endpointKinds.has(key)) hints.push(key);
  }
  return [...new Set<string>(hints.map(value=>{
    const field = typeof value === "string" ? value : value?.path;
    if (typeof field !== "string") return "";
    const hint = field.trim().toLowerCase();
    if (hint === "/v1beta/models/{model}:generatecontent") return "gemini-generate-content";
    return hint;
  }))];
}
function identify(name: string, item: any, advertised: string[]) {
  const inferred = family(name);
  const outputs = item?.output_modalities ?? item?.architecture?.output_modalities;
  const single = Array.isArray(outputs) && outputs.length === 1 ? String(outputs[0]).toLowerCase() : "";
  const inputs = item?.input_modalities ?? item?.architecture?.input_modalities;
  const audioInputOnly = Array.isArray(inputs) && inputs.length === 1 && inputs[0] === "audio";
  const kinds = new Set<string>();
  // generateContent serves both text and images. Only infer the output from
  // declared modalities or a recognized family, never the input modality.
  const nativeGemini = advertised.includes("gemini-generate-content");
  if (nativeGemini) {
    const target = item?.category || single;
    const kind = target === "image" ? "image" : target === "text" ? "chat" :
      !target && !outputs ? inferred : "";
    if (!["chat","image"].includes(kind)) return "";
    kinds.add(kind);
  }
  for (const type of advertised) {
    const kind = endpointKinds.get(type);
    if (kind) kinds.add(kind);
  }
  if (kinds.has("video") && /nano[-_]banana|muse-image/i.test(name)) return "";
  if (kinds.size === 0 && advertised.every(v=>v==="openai")) {
    // Speech recognition produces text, but belongs to the audio node.
    if (single === "text" && audioInputOnly && !inferred) return "";
    if (Array.isArray(outputs) && outputs.length > 1 && !item?.category) return "";
    const category = String(item?.category || (item?.type === "model" ? "" : item?.type) || (inferred === "transcription" ? "" : single) || "").toLowerCase();
    if (["video","image","music","text"].includes(category)) kinds.add(category === "text" ? "chat" : category);
  }
  if (kinds.has("chat") && kinds.has("responses")) kinds.delete("responses");
  if (kinds.size > 1) return "";
  const declared = [...kinds][0];
  if (declared && inferred && declared !== inferred && !(declared === "responses" && inferred === "chat")) return "";
  if (advertised.some(v => v !== "openai") && !declared) return "";
  const kind = declared || inferred;
  if (single && ["image","text","video","music","audio"].includes(single) &&
      single !== (kind === "transcription" ? "text" : kind === "music" ? "audio" : categoryFor(kind)) &&
      !(kind === "music" && single === "music")) return "";
  const category = item?.category || item?.type;
  if (typeof category === "string" && /^(embedding|rerank|moderation|realtime|video|image|audio|text|music)$/i.test(category)
      && category.toLowerCase() !== categoryFor(kind)) return "";
  return kind;
}
function categoryFor(kind: string): Category | undefined {
  if (kind === "chat" || kind === "responses") return "text";
  if (kind === "speech" || kind === "transcription") return "audio";
  if (kind === "image" || kind === "video" || kind === "music") return kind;
}

function catalogImageContract(name:string, item:any) {
  const schema = item?.parameters?.properties ?? item?.input_schema?.properties ?? item?.parameters;
  const names = item?.supported_parameters ?? (Array.isArray(schema) ? schema : schema && Object.keys(schema));
  if (!Array.isArray(names)) return;
  const ratio = ["aspect_ratio","ratio"].filter(key=>names.includes(key));
  const sizes = ["size","image_size","resolution"].filter(key=>names.includes(key));
  if (!ratio.length && !sizes.length) return;
  if (ratio.length > 1 || sizes.length !== 1) return null;
  const profile = wanjuanButlerBuildProviderProtocol("image",{category:"image",modelName:name}).config;
  profile.fieldMapping = {...profile.fieldMapping, size:sizes[0],aspectRatio:ratio[0] || "",
    count:names.includes("n") ? "n" : names.includes("num_images") ? "num_images" : ""};
  profile.parameterAdapter = {sizeValueMode:ratio.length ? "preset":"dimension",aspectRatioValueMode:ratio.length ? "ratio":"omit"};
  return profile;
}

function compatibleModel(name: string, kind: string, base: string, contract?: any): ConnectionModel | undefined {
  const category = categoryFor(kind);
  if (!category) return;
  if (contract && (kind === "image" || kind === "chat")) return {name, category, protocol:"API · " + contract.requestType + " · " + name, definition:contract};
  if (kind === "video") {
    if (/^minimax H3(?: 768 Spica|-self)?$/i.test(name)) {
      return {name, category, protocol:JIXIN_H3_PROTOCOL_NAME, definition:JIXIN_H3_PROTOCOL};
    }
    if (contract) return {name,category,protocol:"API · " + contract.requestType + " · " + name, definition:contract};
    const definition = familyVideoProtocol(name);
    if (definition) return {name, category, protocol:"API · " + name, definition};
  }
  if (kind === "video" && name === "grok-imagine-video" && [WANJUAN_JIXIN_DEFAULT_API_URL,"https://relay.guancn.uk"].includes(base)) {
    // This route takes a resolution tier and seconds, not a default landscape pixel size.
    return { name, category, protocol: "Grok 文生视频", definition: {
      category, requestType: "json-video", submitPath: "/v1/videos", pollPath: "/v1/videos/{taskId}",
      parameterMode: "ratio-quality", parameterModeLocked: true, mediaConditioningSupported: false,
      parameterOptions: {
        aspectRatios: ["16:9", "9:16", "1:1", "4:3", "3:4", "2:3", "3:2"],
        qualities: ["720P", "480P"],
        durations: Array.from({ length: 15 }, (_, i) => String(i + 1)),
      },
      fieldMapping: { model: "model", prompt: "prompt", resolution: "resolution", aspectRatio: "aspect_ratio", duration: "seconds" },
      fieldValueTypes: { seconds: "number" },
      parameterAdapter: { resolutionValueMode: "preset", resolutionValueCase: "lower", aspectRatioValueMode: "ratio" },
      responseMapping: { video: ["video_url","url","data.video_url","data.url","result.video_url","metadata.url"],
        taskId: ["id","task_id","data.id"], status: ["status","data.status","state"] },
    }};
  }
  const definition = kind === "speech" ? wanjuanButlerBuildProviderProtocol("audio", {category:"audio",task:"speech"}).config :
    kind === "transcription" ? wanjuanButlerBuildProviderProtocol("audio", {category:"audio"}).config :
    kind === "music" ? wanjuanButlerBuildProviderProtocol("suno", {category:"music"}).config :
    kind === "responses" ? { category, requestType:"openai-responses", submitPath:"/v1/responses",
      responseMapping:{text:["output.0.content.0.text","output_text","text"]} } :
    wanjuanButlerBuildProviderProtocol("openai", { category, modelName:name }).config;
  if (kind === "video") {
    definition.requestType = "multipart-video";
    definition.parameterMode = "exact-resolution";
    definition.parameterModeLocked = true;
    definition.catalogVideoControls = true;
  }
  return { name, category, protocol: "API · " + definition.requestType, definition };
}

export async function autoConnectModels(writer: any, request: ConnectRequest, editable: () => boolean,
  publish: (patch: any) => void, read = readRelayCatalogPage): Promise<ConnectReceipt> {
  const base = connectionBase(request.address), key = request.key.trim(), signal = request.signal;
  if (!base) fail("INVALID_ADDRESS");
  if (!key || key.length > 4096 || /[\s\u0000-\u001f\u007f]/.test(key) || key.includes("__WANJUAN_MANAGED_RELAY__")) fail("INVALID_KEY");
  if (base.includes(key)) fail("INVALID_ADDRESS");
  const epoch = writer.configurationRevision();
  const current = () => !signal.aborted && editable() && writer.configurationRevision() === epoch;
  if (!current()) fail("ASSISTANT_CONFIGURATION_STALE");
  const settings = writer.configurationSnapshot();
  const channels = settings.apiConfigs || [];
  const target = channels.find((c: any) => c?.id && !c.managed && c.credentialSource !== "managed-relay" &&
    normalizeRelayBase(c.url || "") === base && c.key === key);
  const known = new Map<string, ConnectionModel>();
  if (base === WANJUAN_JIXIN_DEFAULT_API_URL) {
    const defaults = wanjuanBuildJixinBuiltinBasePatch({});
    for (const row of listJixinTemplateModels()) {
      known.set(row.name, { ...row, definition: defaults.modelProtocolRegistry[row.protocol] });
    }
  }
  const identified = new Map<string,string>();
  const contracts = new Map<string,any>();
  let unsupported = 0;
  const scan = await scanRelayCatalog({base, signal,
    onUnsupportedId: () => { if (++unsupported > 10000) fail("RELAY_CATALOG_INVALID"); },
    read: (url, auth, s) => read(url, auth, key, s),
    observe(name, item:any) {
      const formats = catalogFormats(item);
      const template = known.get(name);
      const jixin = [WANJUAN_JIXIN_DEFAULT_API_URL,"https://relay.guancn.uk"].includes(base);
      const outputs = item?.output_modalities ?? item?.architecture?.output_modalities;
      const queuedImage = jixin && isQueuedImageModel(name) && (!outputs || (Array.isArray(outputs) && outputs.length === 1 && outputs[0] === "image")) && formats.every(f => f === "openai" || f === "openai-video")
        && (!item?.category || item.category === "image");
      const geminiImage = family(name) === "image" && formats.includes("gemini") && /^gemini-/i.test(name);
      const kind = queuedImage ? "image" :
        identify(name, item, geminiImage ? [...formats,"gemini-generate-content"] : formats) ||
        (template && !formats.length && !outputs && !item?.category && !item?.type ? "template" : "");
      const contract = queuedImage ? queuedImageProtocol(name) :
        (geminiImage || formats.includes("gemini-generate-content")) && (kind === "image" || kind === "chat") ?
        {category:categoryFor(kind), requestType:"gemini-generate-content"} :
        kind === "video" ? catalogVideoContract(name, item, formats) :
        kind === "image" ? catalogImageContract(name, item) : undefined;
      const conflict = identified.has(name) && (identified.get(name) !== kind ||
        JSON.stringify(contracts.get(name)) !== JSON.stringify(contract));
      identified.set(name, conflict || contract === null ? "" : kind);
      contracts.set(name, contract);
    },
  });
  if (!current()) fail("ASSISTANT_CONFIGURATION_STALE");
  if (scan.source === "unavailable") fail("NO_CATALOG");
  if (!scan.models.length) fail(unsupported ? "RELAY_CATALOG_INVALID" : "EMPTY_CATALOG");
  const choices: ConnectionModel[] = [], pending: string[] = [];
  const secrets = [key, ...channels.map((c:any) => c?.key).filter((k:unknown) => typeof k === "string" && k.length >= 8)];
  for (const name of scan.models) {
    if (secrets.some(value => name.includes(value)) || Object.hasOwn(Object.prototype, name)) fail("RELAY_CATALOG_INVALID");
    const kind = identified.get(name) || "";
    const existing = known.get(name);
    const row = existing && (kind === "template" || (!contracts.get(name) && existing.category === categoryFor(kind))) ? existing :
      compatibleModel(name, kind, base, contracts.get(name));
    if (!row || !validateButlerProtocolSafety(row.definition, base).ok) { pending.push(name); continue; }
    choices.push(row);
  }
  const host = new URL(base).host;
  const channel = { id: crypto.randomUUID(), name: channels.some((c:any) => c?.name === host) ?
    host + " · " + (channels.length + 1) : host, url: base, key, protocolFormat: "auto" };
  // Resolve punctuation/case collisions in the same way across paginated
  // and shuffled catalogs without reordering unrelated defaults.
  const textAliases = new Map<string, number>();
  for (const [index, row] of choices.entries()) {
    if (row.category !== "text") continue;
    const normalized = normalizeModelBindingKeyHelper(row.name);
    const first = textAliases.get(normalized);
    if (first === undefined) textAliases.set(normalized,index);
    else if (row.name < choices[first].name) [choices[first],choices[index]] = [row,choices[first]];
  }
  const { patch, added, accepted } = appendConnectionModels(settings, choices, target, channel, true);
  const groups: ConnectReceipt["groups"] = {};
  const skippedGroups: ConnectReceipt["groups"] = {};
  const applied = new Set(accepted);
  for (const row of choices) {
    const group = applied.has(row) ? groups : skippedGroups;
    const kind = row.category === "video" && isSeedanceVideo(row.name) ? "jimeng" : row.category;
    (group[kind] ??= []).push(row.name);
  }
  if (added) {
    if (!current()) fail("ASSISTANT_CONFIGURATION_STALE");
    request.saving();
    await writer.commitConfigurationPatch(settings, patch, current, publish);
  }
  return { added, groups, pending, unsupported, skipped: choices.length - added, ...(choices.length > added ? {skippedGroups} : {}) };
}
