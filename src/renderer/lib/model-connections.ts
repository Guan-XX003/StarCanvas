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
      const special = category === "jimeng" || category === "tianji";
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
  const id = channelId || newId, patch: Record<string, any> = {};
  const base = wanjuanBuildJixinBuiltinBasePatch({});
  const registry = { ...settings.modelProtocolRegistry };
  let added = 0;
  for (const row of choices) {
    const [list, binding, protocol] = configurationSlots[row.category];
    const bindings = patch[binding] || { ...settings[binding] };
    const protocols = patch[protocol] || { ...settings[protocol] };
    const names = WanJuanParseModelList(patch[list] ?? settings[list]);
    const aliases = new Set(getModelBindingCandidatesHelper(row.name).map(normalizeModelBindingKeyHelper));
    const same = ([key]: [string, unknown]) => modelId(key) === modelId(row.name) || aliases.has(normalizeModelBindingKeyHelper(key));
    if (names.some(name => same([name, null]))
      || Object.entries(bindings).some(same) || Object.entries(protocols).some(same)) continue;
    if (Object.entries(target?.[`${row.category}ProtocolBindings`] || {}).some(same)) continue;
    const definition = base.modelProtocolRegistry[row.protocol];
    let label = row.protocol, n = 2;
    while (Object.hasOwn(registry, label) && JSON.stringify(registry[label]) !== JSON.stringify(definition)) {
      label = `${row.protocol} (${n++})`;
    }
    registry[label] = definition;
    patch[list] = [String(patch[list] ?? settings[list] ?? "").trim(), row.name].filter(Boolean).join("\n");
    patch[binding] = { ...bindings, [row.name]: id };
    patch[protocol] = { ...protocols, [row.name]: label };
    added++;
  }
  if (!added) return { patch, added, skipped: choices.length };
  patch.modelProtocolRegistry = registry;
  if (!target) patch.apiConfigs = [...(settings.apiConfigs || []),
    { id, name: "极鑫", url: WANJUAN_JIXIN_DEFAULT_API_URL, key: "", protocolFormat: "auto" }];
  if (settings.activeStoredGlobalConfigId) {
    const profilePatch = { ...patch };
    patch.storedGlobalConfigs = (settings.storedGlobalConfigs || []).map((profile: any) => profile.id === settings.activeStoredGlobalConfigId
      ? { ...profile, config: { ...profile.config, ...profilePatch }, updatedAt: Date.now() }
      : profile);
  }
  return { patch, added, skipped: choices.length - added };
}
