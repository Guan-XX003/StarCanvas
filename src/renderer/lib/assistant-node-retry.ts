type Kind='text'|'image'|'video';
const actions={text:'onGenerateText',image:'onGenerate',video:'onGenerateVideo'} as const;
// These two inputs are distinct: explicit arguments to the generation owner
// and the user-editable node state that informed them. Both remain local.
const outputFields=new Set(['loading','manuallyStopped','errorMessage','taskId','assistantFailedTaskId','seedanceTaskId','remoteTaskId','tianjiExecuteId','progress','statusText','resultData','imageUrl','videoUrl','thumbnailUrl','videoAspectRatio','audioUrl','videoWidth','videoHeight']);
const inputs=['prompt','selectedModel','selectedApiConfigId','apiConfigId','relaySelection','size','selectedSize','selectedRatio','selectedAspectRatio','selectedQuality','selectedSeconds','autoSplit','selectedResolution','selectedDuration','referenceImages','referenceVideos','referenceAudios','seedanceMode','seedanceSelectedModel','tianjiPortraits','arkTrustedAssets'];
type Retry={valid:()=>boolean;send:()=>void};
const originalRuns=new Map<string,{projectId:string;nodeId:string;created:number;retry:Retry}>();
const age=30*60*1000;
const outputId=(node:any)=>node?.data?.assistantFailedTaskId||node?.data?.taskId||node?.data?.seedanceTaskId;

/** Retain only replayable standalone, interactive generation. Connected
 * inputs and special providers can require uploads, review or mutable source
 * selection; do not silently substitute current inputs for that request. */
export function captureAssistantRetry({kind,nodeId,projectId,getProjectId,getNodes,getEdges,args,contract}:{kind:Kind;nodeId:string;projectId:string;getProjectId:()=>string;getNodes:()=>any[];getEdges:()=>any[];args:unknown[];contract:string}){
  const type={text:'textNode',image:'promptNode',video:'videoNode'}[kind];
  const inspect=()=>{
    if(getProjectId()!==projectId||getEdges().some(edge=>edge.target===nodeId))return null;
    const node=getNodes().find(item=>item.id===nodeId);
    if(node?.type!==type)return null;
    const data=node.data||{};
    // Local signatures never go to a model, log, storage, or the chat card.
    try{
      const signature=JSON.stringify([...new Set([...inputs,...Object.keys(data).filter(key=>key.startsWith('selected')&&!outputFields.has(key))])].sort().map(key=>[key,data[key]]));
      return {node,signature};
    }catch{return null;}
  };
  const start=inspect();
  if(!start||!contract||!projectId)return ()=>{};
  return (taskId:string)=>{
    if(!taskId)return;
    const initial=start.signature,invocation=args.slice(),action=actions[kind];
    let consumed=false;
    const getRunnable=()=>{
      // A confirmation card may outlive its original entry (TTL, eviction
      // or replacement). Check again at submission, not just on lookup.
      const current=originalRuns.get(taskId);
      if(consumed||!current||current.retry!==retry||Date.now()-current.created>age)return null;
      const now=inspect(),node=now?.node;
      return now?.signature===initial&&outputId(node)===taskId&&node.data?.loading!==true&&typeof node.data?.[action]==='function'?node.data[action]:null;
    };
    const retry:Retry={valid:()=>!!getRunnable(),send:()=>{
      const run=getRunnable();
      if(!run)throw Object.assign(new Error('ASSISTANT_CONFIGURATION_STALE'),{code:'ASSISTANT_CONFIGURATION_STALE'});
      consumed=true;
      originalRuns.delete(taskId);
      // The request builder independently compares the current supported
      // endpoint/model/protocol to the original before attempting any IO.
      void Promise.resolve(run(nodeId,...invocation,{assistantRetryContract:contract})).catch(()=>{/* The generation owner handles failure. */});
    }};
    originalRuns.set(taskId,{projectId,nodeId,created:Date.now(),retry});
    for(const [id,entry]of originalRuns)if(Date.now()-entry.created>age||originalRuns.size>64)originalRuns.delete(id);
  };
}
export function getAssistantRetry(projectId:string,nodeId:string,taskId:string){
  const run=originalRuns.get(taskId);
  return run?.projectId===projectId&&run.nodeId===nodeId&&Date.now()-run.created<=age&&run.retry.valid()?run.retry:null;
}
