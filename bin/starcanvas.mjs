#!/usr/bin/env node
import { canvasRequest } from './starcanvas-canvas.mjs';
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { projectRequest, starcanvasRequest, waitForStarCanvasTask } from "./starcanvas-client.mjs";
import { normalizeTianjiAutomationPayload } from "./starcanvas-tianji-input.mjs";

const usage = "用法：tools [name] | call <name> [-] | doctor | connect | status | canvas read|place|preview|apply|undo|preflight|generate|workflow|resume|resources|favorite|rename|backup|backups|restore --json <JSON or -> | project list | project create --project <current> --name <name> --request-id <key> | project open --project <current> --target <id> --request-id <key> | models | tasks | image generate | video generate | tianji generate | media import --type image|video|audio --source <path-or-url> | task get|wait|cancel|export | operation submit --json '<request>' | operation get|cancel <id> --receipt <receipt>";
const fail = (error) => { console.error(JSON.stringify({ok:false,code:error?.code||'CLI_ERROR',error:String(error?.message||error),...(error?.permission?{permission:error.permission}:{}),...(error?.idempotencyKey?{idempotencyKey:error.idempotencyKey}:{})})); process.exitCode = 1; };
const option = (args, name, fallback = "") => { const i = args.indexOf(name); return i >= 0 ? String(args[i + 1] || fallback) : fallback; };
const options = (args, name) => args.flatMap((value, index) => value === name && args[index + 1] ? [String(args[index + 1])] : []);
const requiredOptions = (args, name) => args.flatMap((value, index) => {
  if (value !== name) return [];
  const next = args[index + 1];
  if (!next || String(next).startsWith("--")) throw new Error(`${name} 必须提供值`);
  return [String(next)];
});
const print = (value) => console.log(JSON.stringify(value, null, 2));
const cliVersion = (() => {
  try { return fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "VERSION.txt"), "utf8").trim(); } catch { return "unknown"; }
})();
const [command = "status", subcommand = "", ...args] = process.argv.slice(2);
const requestScope={...(option(args,'--project')?{projectId:option(args,'--project')}:{}),...(option(args,'--request-id')?{idempotencyKey:option(args,'--request-id')}: {})};

try {
  const referenceIds=requiredOptions(args,'--reference-id'),generationReferences=referenceIds.length?{references:referenceIds}:{};
  if (["--help", "-h", "help"].includes(command)) console.log(`StarCanvas CLI\n${usage}`);
  else if (["--version", "-v", "version"].includes(command)) console.log(cliVersion);
  else if (command === 'canvas') {
    if (args.length !== 2 || args[0] !== '--json') throw Error(usage);
    const raw = args[1] === '-' ? fs.readFileSync(0,'utf8') : args[1];
    let params;
    try { params = JSON.parse(raw); } catch { throw Error('画布参数必须是 JSON 对象'); }
    print(await canvasRequest(subcommand,params));
  }
  else if (command === 'project') {
    const fields=new Map([['--project','projectId'],['--name','name'],['--target','targetId'],['--request-id','idempotencyKey']]);
    const params={};
    for(let i=0;i<args.length;i+=2){
      const field=fields.get(args[i]);
      if(!field || field in params || !args[i+1] || args[i+1].startsWith('--')) throw Error(usage);
      params[field]=args[i+1];
    }
    print(await projectRequest(subcommand,params));
  }
  else if (command==='tools'||command==='call') {
    const {tools,callTool}=await import('./starcanvas-mcp.mjs');
    const tool=tools.find(item=>item.name===subcommand);
    if(command==='tools' && !args.length && (!subcommand||tool)) {
      print(tool||tools.map(item=>item.name));
    } else if(command==='call' && tool && (!args.length || (args.length===1 && args[0]==='-'))) {
      const input=args.length?JSON.parse(fs.readFileSync(0,'utf8')):{};
      const schema=tool.inputSchema;
      if(!input || typeof input!=='object'||Array.isArray(input)||
        (schema.required||[]).some(k=>!Object.hasOwn(input,k)) ||
        (schema.additionalProperties===false && Object.keys(input).some(k=>!Object.hasOwn(schema.properties||{},k)))) {
        throw Error('请按照 tools 返回的输入定义提供 JSON 对象');
      }
      print(await callTool(subcommand,input));
    } else throw Error(usage);
  }
  else if (command === 'connect') {
    // Local JSON snippet only. Do not import the host environment or credentials.
    const base=process.platform==='darwin'?path.join(os.homedir(),'Library','Application Support')
      :process.platform==='win32'?process.env.APPDATA:process.env.XDG_CONFIG_HOME||path.join(os.homedir(),'.config');
    const file=process.env.STARCANVAS_AUTOMATION_FILE || process.env.WANJUAN_AUTOMATION_FILE ||
      (base && path.join(base,'wanjuan-ai-canvas-desktop-test','starcanvas-automation.json'));
    if(!file || !path.isAbsolute(file)) throw Error('请选择本机桌面端导出的配置');
    print({mcpServers:{starcanvas:{type:'stdio',command:process.execPath,
      args:[fileURLToPath(new URL('./starcanvas-mcp.mjs',import.meta.url))],
      env:{STARCANVAS_AUTOMATION_FILE:file,...(process.versions.electron?{ELECTRON_RUN_AS_NODE:"1"}:{})}}}});
  }
  else if (command === 'doctor') {
    const invalid=()=>{throw Object.assign(Error('请打开新版万卷画布并等待项目加载完成'),{code:'DESKTOP_NOT_READY'});};
    const status=await starcanvasRequest('GET','/v1/status');
    if(status.ok!==true || status.ready!==true) invalid();
    const handle=await projectRequest('list');
    const id=handle.request?.id, receipt=handle.receipt;
    if(!id||!receipt) invalid();
    let projects;
    for(let i=0;i<25;i++){
      const {request}=await starcanvasRequest('GET','/v1/operations/'+encodeURIComponent(id),undefined,{operationReceipt:receipt});
      if(request?.id!==id) invalid();
      if(request.status==='completed'){projects=request.result?.projects;break;}
      if(['failed','cancelled','outcome_unknown','awaiting_confirmation'].includes(request.status)) invalid();
      await new Promise(resolve=>setTimeout(resolve,140));
    }
    if(!Array.isArray(projects)) invalid();
    print({ok:true,ready:true,projectsReadable:true,active:projects.some(p=>p.active===true)});
  }
  else if (command === "status") print(await starcanvasRequest("GET", "/v1/status"));
  else if (command === "models") print(await starcanvasRequest("GET", "/v1/models"));
  else if (command === "tasks") print(await starcanvasRequest("GET", "/v1/tasks"));
  else if(command==='operation'&&subcommand==='submit')print(await starcanvasRequest('POST','/v1/operations',JSON.parse(option(args,'--json','{}'))));
  else if(command==='media'&&subcommand==='import')print(await starcanvasRequest('POST','/v1/media/import',{...requestScope,type:option(args,'--type'),source:option(args,'--source')}));
  else if(command==='operation'&&['get','cancel'].includes(subcommand))print(await starcanvasRequest(subcommand==='get'?'GET':'DELETE',`/v1/operations/${encodeURIComponent(args[0]||'')}`,undefined,{operationReceipt:option(args,'--receipt',process.env.STARCANVAS_OPERATION_RECEIPT||'')}));
  else if (command === "image" && subcommand === "generate") print(await starcanvasRequest("POST", "/v1/image/generate", { ...requestScope,...generationReferences,prompt: option(args, "--prompt"), model: option(args, "--model"), size: option(args, "--size", "1024x1024"), referenceImage: option(args, "--reference") }));
  else if (command === "video" && subcommand === "generate") print(await starcanvasRequest("POST", "/v1/video/generate", { ...requestScope,...generationReferences,prompt: option(args, "--prompt"), model: option(args, "--model"), resolution: option(args, "--resolution", "1280x720"), duration: option(args, "--duration"), aspectRatio: option(args, "--ratio"), referenceImage: option(args, "--image") }));
  else if (command === "tianji" && subcommand === "generate") print(await starcanvasRequest("POST", "/v1/tianji/generate", {...requestScope,...normalizeTianjiAutomationPayload({ ...generationReferences,prompt: option(args, "--prompt"), model: option(args, "--model"), resolution: option(args, "--resolution", "720p"), duration: option(args, "--duration", "5"), aspectRatio: option(args, "--ratio", "16:9"), mode: option(args, "--mode"), images: requiredOptions(args, "--image"), portraitAssetIds: requiredOptions(args, "--portrait-asset-id"), videos: requiredOptions(args, "--video"), audios: requiredOptions(args, "--audio") })}));
  else if (command === "task" && subcommand === "get") print(await starcanvasRequest("GET", `/v1/tasks/${encodeURIComponent(args[0] || "")}`));
  else if (command === "task" && subcommand === "export") print(await starcanvasRequest("POST", `/v1/tasks/${encodeURIComponent(args[0] || "")}/export`,requestScope));
  else if (command === "task" && subcommand === "cancel") print(await starcanvasRequest("POST", `/v1/tasks/${encodeURIComponent(args[0] || "")}`,requestScope));
  else if (command === "task" && subcommand === "wait") print(await waitForStarCanvasTask(args[0] || "", { timeoutMs: Number(option(args, "--timeout", "600")) * 1000 }));
  else throw new Error(usage);
} catch (error) { fail(error); }
