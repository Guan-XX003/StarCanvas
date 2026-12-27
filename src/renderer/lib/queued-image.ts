// Some providers use the video task queue for image output. The route is
// local and fixed. Never trust a polling URL from the catalog or response.
import { buildMediaApiUrl } from "./model-binding";

export const isQueuedImageModel = (id: string) =>
  /^zyg-(?:gemini-(?:3-pro-image|3\.1-flash-image|nano-banana-(?:2\.1|3))|muse-image-2\.0|nano-banana-2\.1(?:-[24]K)?|nano_banana_(?:2(?:-[24]K)?|pro-[124]K))$/.test(id);

export function queuedImageProtocol(model: string) {
  const tier = model === "zyg-gemini-nano-banana-3" ? "image_size" :
    model === "zyg-muse-image-2.0" ? "resolution" : "";
  return {
    category:"image", requestType:"openai-images", queuedImage:true,
    submitPath:"/v1/videos", pollPath:"/v1/videos/{taskId}",
    fieldMapping:{model:"model",prompt:"prompt",count:"",responseFormat:"",size:tier,aspectRatio:tier ? "" : "aspect_ratio"},
    parameterAdapter:{sizeValueMode:"preset",aspectRatioValueMode:"ratio"},
    responseMapping:{image:["image_url","url","video_url","data.image_url","data.url","data.video_url","data.0.url","data.0.b64_json"]},
  };
}

export function checkQueuedImageOptions(model:string, tier:string, exact:boolean, refs:number) {
  if (refs) throw Error("这条异步图片线路暂只支持文生图，请移除参考素材或切换模型");
  if (exact) throw Error("这条异步图片线路请使用画幅比例模式");
  const fixed = model.match(/-([124]K)$/i)?.[1];
  if (!fixed && !["zyg-gemini-nano-banana-3","zyg-muse-image-2.0"].includes(model) && !/^1K$/i.test(tier))
    throw Error("清晰度与所选图片型号不符，请选择对应档位");
  if (fixed && fixed.toLowerCase() !== String(tier).toLowerCase()) throw Error("清晰度与所选图片型号不符，请选择对应档位");
}

export async function pollQueuedImage({base, id, signal, seconds, read}:{
  base:string; id:string; signal:AbortSignal; seconds:number;
  read:(url:string,signal:AbortSignal)=>Promise<Response>;
}) {
  if (typeof id !== "string" || !/^[A-Za-z0-9_-]{1,256}$/.test(id)) throw Error("图片任务缺少有效编号，请先核对服务商记录");
  const url = buildMediaApiUrl(base, "/v1/videos/"+id);
  const deadline = AbortSignal.timeout(Math.max(5000, Math.min(seconds || 600, 3600) * 1000));
  const combined = AbortSignal.any([signal, deadline]);
  for (;;) {
    combined.throwIfAborted();
    const response = await read(url,combined);
    if (!response.ok) throw Error("HTTP "+response.status);
    const result = await response.json();
    combined.throwIfAborted();
    const status = String(result?.status ?? result?.data?.status ?? "").toLowerCase();
    if (["completed","succeeded","success"].includes(status)) {
      const image = [result.image_url,result.url,result.video_url,result.data?.image_url,result.data?.url,
        result.data?.video_url,result.data?.[0]?.url,result.data?.[0]?.b64_json,result.result?.url,result.result?.image_url]
        .find(v=>typeof v === "string" && (/^https:\/\//i.test(v) || /^data:image\//i.test(v) || /^[\w+/=]{120,}$/.test(v)));
      if (!image || /\.(mp4|webm|mov)(?:[?#]|$)/i.test(image)) throw Error("图片任务已完成，但未返回可用图片");
      return {id, image_url:image};
    }
    if (!["queued","pending","processing","in_progress","running","submitted","waiting"].includes(status))
      throw Error("图片任务失败或状态未知，请先核对服务商记录");
    await new Promise<void>((resolve,reject)=>{
      const abort=()=>{clearTimeout(timer);reject(combined.reason)};
      const timer=setTimeout(()=>{combined.removeEventListener("abort",abort);resolve()},2500);
      combined.addEventListener("abort",abort,{once:true});
    });
  }
}
