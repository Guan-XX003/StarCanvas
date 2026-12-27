// Local /v1/videos capabilities. The full model ID is always sent unchanged.
// Fixed tiers come from the channel contract, including the legacy "-900" ID.
export function familyVideoOptions(name: string) {
  let min = 4, max = 15, qualities: string[] = [];
  let aspectRatios = ["16:9", "9:16", "1:1", "4:3", "3:4", "21:9"];
  const cc = /^cc-sd-?2(?:\.[56])?-/.test(name);
  const channel = /^(?:ch\d+-sd-2\.[05]|1311-seedance-2-5)-(480|720|1080)p(?:-|$)/.exec(name);
  if (cc) {
    const tier = /-(480|720|1080|4k)$/.exec(name)?.[1] ||
      (/^cc-sd-2\.5-d2$/.test(name) ? "480" : /-(?:c[24578]|d3|900)$/.test(name) ? "720" : "");
    if (!tier) return;
    qualities = [tier === "4k" ? "4K" : tier + "P"];
    if (/2\.[56]-/.test(name)) {
      max = 30;
      min = /2\.6-(?:flash-(?:t-)?|jm-|t-)720$/.test(name) ? 4 : 5;
    }
    if (name === "cc-sd2-mini-480") min = 5;
    if (name === "cc-sd-2-c4") aspectRatios = aspectRatios.slice(0, 3);
  } else if (channel) {
    qualities = [channel[1] + "P"];
    if (name === "ch0101-sd-2.0-720p") min = 5;
    if (/2[.-]5-/.test(name)) max = 30;
  } else if (name === "cc-muse2") {
    min = 5; max = 30; qualities = ["720P"];
  } else if (/^zyg-muse-video(?:-fl|-v2)?$/.test(name)) {
    min = name.endsWith("-v2") ? 3 : 5; max = 60; qualities = ["720P", "1080P"];
    aspectRatios = aspectRatios.slice(0, 3);
  } else if (name === "muse-video") {
    // The standard route strips resolution. Do not advertise a selectable tier.
    min = 1; max = 60; aspectRatios = aspectRatios.slice(0, 3);
  } else return;
  return { qualities, aspectRatios, durations: Array.from({length:max-min+1}, (_, i) => String(min+i)) };
}

// Enforce CC's per-model reference caps locally before any media upload.
export function ccReferenceLimits(name: string): [number, number, number] | undefined {
  if (name === "cc-muse2") return [20, 5, 5];
  if (!name.startsWith("cc-sd") || !familyVideoOptions(name)) return;
  if (name === "cc-sd2.5-flash-480") return [10, 5, 5];
  if (/-(?:flash|f2)-/.test(name)) return [10, 0, 5];
  if (/2\.[56]-/.test(name)) {
    return /2\.5-(?:t-)?480$|-(?:jm-720|c2|d2|d3)$/.test(name) ? [30, 0, 10] : [30, 10, 10];
  }
  if (/-(?:c4|c7|c8)$/.test(name)) return [9, 3, 3];
  return [9, 0, name.endsWith("-900") ? 0 : 3];
}

export function familyVideoProtocol(name: string) {
  const parameterOptions = familyVideoOptions(name);
  if (!parameterOptions) return;
  const cc = name.startsWith("cc-");
  return {
    familyVideoControls: true, category: "video", requestType: "json-video", submitPath: "/v1/videos", pollPath: "/v1/videos/{taskId}",
    parameterMode: "ratio-quality", parameterModeLocked: true, parameterOptions,
    fieldMapping: { model:"model", prompt:"prompt", duration:"seconds", aspectRatio:cc ? "ratio" : "aspect_ratio",
      resolution:parameterOptions.qualities.length ? "resolution" : "", referenceImage: cc || name.startsWith("zyg-") ? "images" : "image_urls" },
    referenceImageMode:"url", referenceImageAsArray:true,
    fieldValueTypes:{seconds:"number"},
    parameterAdapter:{resolutionValueMode:"preset", resolutionValueCase:"lower", aspectRatioValueMode:"ratio"},
    responseMapping:{video:["video_url","url","data.video_url","data.url","result.video_url"],taskId:["id","task_id","data.id"],status:["status","data.status","state"]},
  };
}
