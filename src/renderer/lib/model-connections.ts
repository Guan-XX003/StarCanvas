import { isSeedanceVideo, splitVideoModels } from "./video-model-routing";
import { configurationSlots } from "./assistant-configuration";
import { WanJuanNormalizeModelId, WanJuanParseModelList } from "./model-id";
import { isTaskCredentialUrlAllowed } from "./global-config";
import { getModelBindingCandidatesHelper, normalizeModelBindingKeyHelper, resolveModelApiBindingIdHelper, resolveModelProtocolBindingHelper } from "./model-binding";
import {
  WANJUAN_JIXIN_BUILTIN_AUDIO_MODELS, WANJUAN_JIXIN_BUILTIN_IMAGE_MODELS,
  WANJUAN_JIXIN_BUILTIN_MUSIC_MODELS, WANJUAN_JIXIN_BUILTIN_TEXT_MODELS,
  WANJUAN_JIXIN_BUILTIN_VIDEO_MODELS, WANJUAN_JIXIN_DEFAULT_API_URL,
  wanjuanBuildJixinBuiltinBasePatch,
} from "./jixin-catalog";

const builtins = {
  text: WANJUAN_JIXIN_BUILTIN_TEXT_MODELS, image: WANJUAN_JIXIN_BUILTIN_IMAGE_MODELS,
  video: WANJUAN_JIXIN_BUILTIN_VIDEO_MODELS, audio: WANJUAN_JIXIN_BUILTIN_AUDIO_MODELS,
  music: WANJUAN_JIXIN_BUILTIN_MUSIC_MODELS,
};
const defaultChannel = { text: "textApiConfigId", image: "imageApiConfigId", video: "videoApiConfigId", audio: "audioApiConfigId", music: "audioApiConfigId" };
type Category = keyof typeof configurationSlots;
const categories = Object.keys(configurationSlots) as Category[];
const modelId = (value: unknown) => WanJuanNormalizeModelId(value).toLowerCase();

const findBinding = (bindings: Record<string, unknown> | undefined, name: string) =>
  bindings && (Object.hasOwn(bindings, name) ? bindings[name] : Object.entries(bindings).find(([key]) => modelId(key) === modelId(name))?.[1]);

export function listConfiguredModels(settings: any) {
  settings = { ...settings, ...splitVideoModels(settings.videoModel, settings.seedanceModel) };
  const sources: [Category | "jimeng" | "tianji", string, Category][] = [
    ...categories.map((kind): [Category, string, Category] => [kind, configurationSlots[kind][0], kind]),
    ["jimeng", "seedanceModel", "video"], ["tianji", "tianjiSeedanceModel", "video"],
  ];
  const configs = Array.isArray(settings.apiConfigs) ? settings.apiConfigs.filter(Boolean) : [];
  const channels = new Map(configs.map((entry: any) => [entry.id, entry] as const));
  return sources.flatMap(([category, list, kind]) => {
    const [, binding, protocol] = configurationSlots[kind];
    return WanJuanParseModelList(settings[list]).map((name, i) => {
      const bindingId = resolveModelApiBindingIdHelper(settings[binding], name, ""), explicit = bindingId || settings[defaultChannel[kind]];
      // Dedicated Tianji/Seedance settings can use a different credential owner.
      const special = (category === "jimeng" && !bindingId) || category === "tianji";
      const config: any = !special && explicit ? channels.get(explicit) : null;
      return { category, name, first: i === 0, explicit: Boolean(explicit), missing: !special && !!explicit && !config, special,
        channelName: String(config?.name || ""), protocol: String(resolveModelProtocolBindingHelper(config?.[`${kind}ProtocolBindings`], name)
          || resolveModelProtocolBindingHelper(settings[protocol], name) || config?.protocolFormat || "") };
    });
  });
}

function isJixinTemplateConnection(url: unknown) {
  return isTaskCredentialUrlAllowed(WANJUAN_JIXIN_DEFAULT_API_URL, url) &&
    String(url).trim().replace(/\/+$/, "") === WANJUAN_JIXIN_DEFAULT_API_URL;
}

export function jixinTemplateConnections(settings: any): { id: string; name: string }[] {
  return (Array.isArray(settings.apiConfigs) ? settings.apiConfigs : [])
    .filter((row: any) => typeof row?.id === "string" && row.id && isJixinTemplateConnection(row.url))
    .map((row: any) => ({ id: row.id, name: row.name || row.id }));
}

export function listJixinTemplateModels() {
  const base = wanjuanBuildJixinBuiltinBasePatch({});
  return categories.flatMap(category => builtins[category].flatMap(name => {
    const protocol = String(findBinding(base[configurationSlots[category][2]], name) || "");
    if (!protocol || !Object.hasOwn(base.modelProtocolRegistry, protocol)) return [];
    return [{ category, name, protocol, id: `${category}:${name}` }];
  }));
}

/** Add only new models; never overwrite existing channels, defaults, aliases or protocols. */
export function buildJixinTemplateImport(settings: any, selectedIds: string[], channelId: string, newId: string) {
  const selected = new Set(selectedIds);
  const choices = listJixinTemplateModels().filter(row => selected.has(row.id));
  if (!choices.length || choices.length !== selected.size) throw new Error("TEMPLATE_SELECTION_INVALID");
  const target = (settings.apiConfigs || []).find((row: any) => row?.id === channelId);
  if ((channelId && (!target || !isJixinTemplateConnection(target.url))) ||
      (!channelId && (!newId || (settings.apiConfigs || []).some((row: any) => row?.id === newId)))) {
    throw new Error("TEMPLATE_CONNECTION_CHANGED");
  }
  const base = wanjuanBuildJixinBuiltinBasePatch({});
  const rows = choices.map(row => ({ ...row, definition: base.modelProtocolRegistry[row.protocol] }));
  const { patch, added } = appendConnectionModels(settings, rows, target, {
    id: newId, name: "极鑫", url: WANJUAN_JIXIN_DEFAULT_API_URL, key: "", protocolFormat: "auto",
  });
  return { patch, added, skipped: choices.length - added };
}

export type ConnectionModel = { category: Category; name: string; protocol: string; definition: any };

/** One append-only merge for template and automatic imports. Audio and music
 * have separate lists but share binding maps. Reserve aliases before adding. */
export function appendConnectionModels(settings: any, choices: ConnectionModel[], target: any, channel: any, allowSecondaryMedia = false) {
  const id = target?.id || channel.id, patch: Record<string, any> = {};
  const registry = { ...settings.modelProtocolRegistry };
  const secondary: Record<string, Record<string,string>> = {};
  const occupied = new Map<string, Set<string>>();
  const additions = new Map<string, string[]>();
  const accepted: ConnectionModel[] = [];
  for (const category of categories) {
    const [list, binding, protocol] = configurationSlots[category];
    const reserved = occupied.get(binding) || new Set<string>();
    const keys = [...WanJuanParseModelList(settings[list]), ...(category === "video" ? WanJuanParseModelList(settings.seedanceModel) : []), ...Object.keys(settings[binding] || {}),
      ...Object.keys(settings[protocol] || {}), ...Object.keys(target?.[`${category}ProtocolBindings`] || {})];
    for (const key of keys) reserved.add(normalizeModelBindingKeyHelper(key));
    occupied.set(binding, reserved);
  }
  for (const row of choices) {
    const [slot, binding, protocol] = configurationSlots[row.category];
    const list = row.category === "video" && isSeedanceVideo(row.name) ? "seedanceModel" : slot;
    const reserved = occupied.get(binding)!;
    const aliases = getModelBindingCandidatesHelper(row.name).map(normalizeModelBindingKeyHelper);
    // Only an exact, already bound media ID may gain a second channel.
    // Alias collisions, manual channel overrides and template imports stay untouched.
    const duplicate = aliases.some(key => reserved.has(key));
    const channelKey = row.category + "ProtocolBindings";
    if (duplicate) {
      const owner = settings[binding]?.[row.name];
      if (!allowSecondaryMedia || !["image","video"].includes(row.category) ||
          !owner || owner === id || !settings.apiConfigs?.some((entry:any)=>entry.id === owner) ||
          !WanJuanParseModelList(settings[list]).includes(row.name) ||
          resolveModelProtocolBindingHelper(target?.[channelKey], row.name) ||
          resolveModelProtocolBindingHelper(secondary[channelKey], row.name)) continue;
    }
    for (const key of aliases) reserved.add(key);
    const definition = row.definition;
    let label = row.protocol, n = 2;
    while (Object.hasOwn(registry, label) && JSON.stringify(registry[label]) !== JSON.stringify(definition)) {
      label = `${row.protocol} (${n++})`;
    }
    registry[label] = definition;
    if (duplicate) {
      (secondary[channelKey] ??= { ...target?.[channelKey] })[row.name] = label;
      accepted.push(row);
      continue;
    }
    const names = additions.get(list) || [];
    names.push(row.name);
    additions.set(list, names);
    (patch[binding] ??= { ...settings[binding] })[row.name] = id;
    (patch[protocol] ??= { ...settings[protocol] })[row.name] = label;
    accepted.push(row);
  }
  const added = accepted.length;
  if (!added) return { patch, added, accepted };
  for (const [list, names] of additions) {
    patch[list] = [String(settings[list] ?? "").trim(), ...names].filter(Boolean).join("\n");
  }
  patch.modelProtocolRegistry = registry;
  if (!target) patch.apiConfigs = [...(settings.apiConfigs || []), { ...channel, ...secondary }];
  else if (Object.keys(secondary).length) {
    patch.apiConfigs = settings.apiConfigs.map((entry:any)=>entry.id === id ? {...entry,...secondary} : entry);
  }
  if (settings.activeStoredGlobalConfigId) {
    const profilePatch = { ...patch };
    patch.storedGlobalConfigs = (settings.storedGlobalConfigs || []).map((profile: any) => profile.id === settings.activeStoredGlobalConfigId
      ? { ...profile, config: { ...profile.config, ...profilePatch }, updatedAt: Date.now() }
      : profile);
  }
  return { patch, added, accepted };
}
