import type { ApiBindings, ApiConfig, ProtocolBindings, ProtocolConfig, ProtocolRegistry } from "./app-types";
import { resolveModelApiBindingIdHelper, resolveModelProtocolBindingHelper } from "./model-binding";
import { familyVideoProtocol } from './video-family-presets';
import {resolveRelaySelection} from './relay-catalog';

/** Shared by canvas controls and request builders; never infer a provider from a model label here. */
export function resolveMediaModelContract({
  category,
  model,
  apiConfigs = [],
  apiBindings,
  protocolBindings,
  fallbackProtocolBindings,
  registry,
  apiBindingId,
  selectedApiConfigId,
  relaySelection,
}: {
  category: "image" | "video";
  model: string;
  apiConfigs?: ApiConfig[];
  apiBindings?: ApiBindings;
  protocolBindings?: ProtocolBindings;
  fallbackProtocolBindings?: ProtocolBindings;
  registry?: ProtocolRegistry;
  apiBindingId?: string;
  selectedApiConfigId?: string;
  relaySelection?: unknown;
}) {
  if(relaySelection){
    const selected=resolveRelaySelection(relaySelection,apiConfigs,registry||{},[category]);
    return {apiConfigId:selected?.config.id,apiConfig:selected?.config,protocolName:selected?.route.protocol||'',protocol:selected?.protocol,
      protocolConfigMissing:!selected,protocolCategoryMismatch:false,relay:selected};
  }
  // The node's explicit channel choice wins over a model's default channel.
  const apiConfigId = apiBindingId || selectedApiConfigId ||
    resolveModelApiBindingIdHelper(apiBindings, model, undefined);
  const apiConfig = apiConfigs.find((config) => config?.id === apiConfigId);
  const channelBindings = category === "image" ? apiConfig?.imageProtocolBindings : apiConfig?.videoProtocolBindings;
  const protocolName = resolveModelProtocolBindingHelper(channelBindings, model) ||
    resolveModelProtocolBindingHelper(protocolBindings, model) ||
    resolveModelProtocolBindingHelper(fallbackProtocolBindings, model);
  // Render pre-split automatic imports with the same adapter as new ones.
  // Explicit channel and custom user protocols remain authoritative.
  const legacy = category === "video" && /^API · multipart-video(?: \(\d+\))?$/.test(protocolName) &&
    registry?.[protocolName]?.requestType === "multipart-video" && !resolveModelProtocolBindingHelper(channelBindings, model) &&
    /^https:\/\/(?:jixing|relay)\.guancn\.uk(?:\/v1)?\/?$/.test(apiConfig?.url || "");
  const candidate: ProtocolConfig | undefined = (legacy && familyVideoProtocol(model)) || registry?.[protocolName];
  const protocolCategoryMismatch = !!candidate && !!candidate.category && candidate.category !== category;
  const protocolConfigMissing = !!protocolName && !candidate;
  // Old protocol entries may omit category. A category that IS present is authoritative.
  const protocol = candidate && typeof candidate === "object" &&
    !protocolCategoryMismatch ? candidate : undefined;
  return {
    apiConfigId, apiConfig,
    protocolName: protocol ? protocolName : "",
    protocol,
    protocolConfigMissing,
    protocolCategoryMismatch,relay:null,
  };
}
