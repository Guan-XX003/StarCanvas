// Provider data selects local encoders only. Never copy remote URLs, body
// templates, arbitrary field names or headers into an executable profile.
import { isSeedanceVideo } from "./video-model-routing";
import { wanjuanButlerBuildProviderProtocol } from "./config-butler";

const allowed = {
  qualities: /^(?:[1-9]\d{2,3}p|4k)$/i,
  durations: /^(?:[1-9]\d?|1[01]\d|120)$/,
  aspectRatios: /^[1-9]\d?(?:\.\d{1,2})?:[1-9]\d?(?:\.\d{1,2})?$/,
  sizes: /^[1-9]\d{2,3}x[1-9]\d{2,3}$/,
};
function options(input: unknown, key: keyof typeof allowed): string[] | null | undefined {
  if (input === undefined) return;
  if (!Array.isArray(input) || !input.length || input.length > 120 ||
      input.some(v => !["string", "number"].includes(typeof v) || !allowed[key].test(String(v)))) return null;
  return [...new Set(input.map(String))];
}

// null = contradictory or unsupported, undefined = use a local model preset.
export function catalogVideoContract(name: string, item: any, formats: string[]): any {
  const v3 = formats.includes("/api/v3/contents/generations/tasks");
  const native = v3 || formats.some(v => ["seedance-json","/contents/generations/tasks"].includes(v));
  const create = formats.includes("/v1/video/create");
  const multipart = formats.includes("multipart-video") || item?.content_type === "multipart/form-data";
  const json = formats.includes("json-video") || (!native && item?.content_type === "application/json");
  if ((native && (create || multipart || json || formats.includes("/v1/videos") || !isSeedanceVideo(name))) || (multipart && (json || create))) return null;
  if (native) {
    const profile = wanjuanButlerBuildProviderProtocol("bytedance", {
      category:"video", modelName:"seedance", apiUrl:"/api/v3",
    }).config;
    if (v3) {
      profile.submitPath = "/api/v3/contents/generations/tasks";
      profile.pollPath = "/api/v3/contents/generations/tasks/{taskId}";
    }
    return profile;
  }

  const schema = item?.parameters?.properties ?? item?.parameters ?? item?.input_schema?.properties;
  const declared = item?.supported_parameters ?? (Array.isArray(schema) ? schema : schema && Object.keys(schema));
  const fields = new Set<string>(Array.isArray(declared) ? declared.filter(v => typeof v === "string") : []);
  const match = (...names: string[]) => names.filter(v => fields.has(v));
  const ratio = match("aspect_ratio","ratio"), tier = match("resolution","quality"), time = match("seconds","duration");
  if (ratio.length > 1 || time.length > 1 || tier.length > 1 || (fields.has("size") && (tier.length || ratio.length))) return null;
  const dimension = fields.has("size") || (multipart && !tier.length && !ratio.length);
  const split = Boolean(tier.length || ratio.length || json || create) && !dimension;
  if (!split && !dimension) return fields.size ? null : undefined;
  // Don't pretend all knobs are available on a partial or unfamiliar schema.
  if (fields.size && (!time.length || (split && (!tier.length || !ratio.length)))) return null;
  const duration = time[0] || (create ? "duration" : "seconds");
  const quality = dimension ? "size" : tier[0] || "resolution";
  const aspect = dimension ? "" : ratio[0] || "aspect_ratio";
  const opts = item?.parameter_options ?? item?.parameterOptions;
  const enumOf = (key: string) => Array.isArray(schema?.[key]) ? schema[key] : schema?.[key]?.enum;
  const durations = options(enumOf(duration) ?? opts?.durations, "durations");
  const qualities = options(enumOf(quality) ?? (dimension ? opts?.sizes : opts?.qualities), dimension ? "sizes" : "qualities");
  const ratios = dimension ? undefined : options(enumOf(aspect) ?? opts?.aspectRatios ?? opts?.aspect_ratios, "aspectRatios");
  if ([durations, qualities, ratios].includes(null)) return null;
  const base = wanjuanButlerBuildProviderProtocol(create ? "minimax" : "openai", {category:"video",modelName:name}).config;
  const transport = multipart || (dimension && !json && !create) ? "multipart-video" : "json-video";
  const durationType = schema?.[duration]?.type;
  if (durationType && !["integer","number","string"].includes(durationType)) return null;
  return {
    ...base, requestType:transport, catalogVideoControls:true, __wanjuanPreferExplicitProtocol:true,
    parameterMode:dimension ? "exact-resolution" : "ratio-quality", parameterModeLocked:true,
    parameterOptions:{ ...(durations && {durations}), ...(ratios && {aspectRatios:ratios}),
      ...(qualities && (dimension ? {sizes:qualities} : {qualities})) },
    fieldMapping:{...base.fieldMapping,duration,resolution:quality,aspectRatio:aspect},
    fieldValueTypes:{[duration]:durationType === "string" || (!durationType && (create || dimension)) ? "string" : "number"},
    parameterAdapter:{resolutionValueMode:dimension ? "dimension":"preset", aspectRatioValueMode:dimension ? "omit":"ratio",
      resolutionValueCase:qualities ? "" : "lower", resolutionValueMap:Object.fromEntries((dimension ? [] : qualities || []).map(q=>[q.toUpperCase(), q]))},
  };
}
