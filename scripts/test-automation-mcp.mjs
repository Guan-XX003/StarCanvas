import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import readline from "node:readline";
import { spawn } from "node:child_process";

const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "starcanvas-mcp-test-"));
const infoFile = path.join(tempRoot, "automation.json");
const token = "mcp-test-token-0000000000000000000000001";
const requests = [];
const server = http.createServer(async (req, res) => {
  if (req.headers.authorization !== `Bearer ${token}`) { res.writeHead(401); return res.end(JSON.stringify({ ok: false })); }
  let text = "";
  for await (const chunk of req) text += chunk;
  requests.push({ path: new URL(req.url, "http://127.0.0.1").pathname, body: text ? JSON.parse(text) : null });
  const responses = {
    "/v1/status": { ok: true, app: "StarCanvas", version: "1.4.7", ready: true },
    "/v1/models": { ok: true, image: ["test-image"], video: ["test-video"], text: [] },
    "/v1/tasks": { ok: true, tasks: [] },
  "/v1/image/generate": { ok: true, accepted: true, nodeId: "automation-image-test" },
  "/v1/tianji/generate": { ok: true, accepted: true, nodeId: "automation-tianji-test", mode: "first-last" },
  };
  const value = responses[new URL(req.url, "http://127.0.0.1").pathname] || { ok: true, task: null };
  const body = JSON.stringify(value);
  res.writeHead(200, { "content-type": "application/json", "content-length": Buffer.byteLength(body), connection: "close" });
  res.end(body);
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
fs.writeFileSync(infoFile, JSON.stringify({ protocolVersion:2,host: "127.0.0.1", port: server.address().port, token, pid: process.pid }));

const child = spawn(process.execPath, [path.resolve(process.env.STARCANVAS_MCP_PATH || "bin/starcanvas-mcp.mjs")], { env: { ...process.env, STARCANVAS_AUTOMATION_FILE: infoFile }, stdio: ["pipe", "pipe", "pipe"] });
const replies = new Map();
readline.createInterface({ input: child.stdout }).on("line", (line) => { const value = JSON.parse(line); replies.set(value.id, value); });
const send = (value) => child.stdin.write(`${JSON.stringify(value)}\n`);
send({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18" } });
send({ jsonrpc: "2.0", method: "notifications/initialized" });
send({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} });
send({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "starcanvas_status", arguments: {} } });
send({ jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "starcanvas_generate_image", arguments: { prompt: "test" } } });
send({ jsonrpc: "2.0", id: 5, method: "tools/call", params: { name: "starcanvas_generate_tianji_video", arguments: { prompt: "test", mode: "reference-media", portraitAssetIds: ["asset-reviewed-mock"] } } });
send({ jsonrpc: "2.0", id: 6, method: "tools/call", params: { name: "wanjuan_status", arguments: {} } });
send({jsonrpc:'2.0',id:7,method:'tools/call',params:{name:'starcanvas_export_task',arguments:{id:'QA_TASK',projectId:'QA_PROJECT',idempotencyKey:'qa-mcp-export-0001'}}});
send({jsonrpc:'2.0',id:8,method:'tools/call',params:{name:'starcanvas_import_media',arguments:{source:'/isolated/reference.png',type:'image',projectId:'QA_PROJECT',idempotencyKey:'qa-mcp-import-0001'}}});
const referenceId='reference-11111111-2222-4333-8444-555555555555';
send({jsonrpc:'2.0',id:9,method:'tools/call',params:{name:'starcanvas_generate_video',arguments:{prompt:'QA reference',references:[referenceId]}}});
send({jsonrpc:'2.0',id:10,method:'tools/call',params:{name:'starcanvas_generate_tianji_video',arguments:{prompt:'QA typed reference',references:[referenceId]}}});
send({jsonrpc:'2.0',id:11,method:'tools/call',params:{name:'starcanvas_generate_tianji_video',arguments:{prompt:'QA raw reference',images:['/QA/first.png']}}});
send({jsonrpc:'2.0',id:12,method:'tools/call',params:{name:'starcanvas_generate_tianji_video',arguments:{prompt:'QA invalid reference',images:'not-array'}}});

const scope={projectId:'default',idempotencyKey:'qa-create-project-0001'};
for(const [id,name,args] of [[13,'list_projects',{}],[14,'create_project',{...scope,name:'样例'}],[15,'open_project',{...scope,idempotencyKey:'qa-open-project-0001',targetId:'proj-1'}],[16,'create_project',{...scope,name:'样例',confirmed:true}]]){
  send({jsonrpc:'2.0',id,method:'tools/call',params:{name:'starcanvas_'+name,arguments:args}});
}
const canvasScope={projectId:'default',idempotencyKey:'qa-canvas-generate-0001',planId:'plan1',nodeId:'image1'};
for(const [id,args] of [[17,canvasScope],[18,{...canvasScope,confirmed:true}],[19,{...canvasScope,prompt:'reject'}]]){
  send({jsonrpc:'2.0',id,method:'tools/call',params:{name:'starcanvas_canvas_generate',arguments:args}});
}
const place={projectId:'default',idempotencyKey:'qa-media-place-00001',ticketId:'ticket',references:[referenceId],position:{x:30,y:40}};
for(const [id,args] of [[20,place],[21,{...place,references:['file:///x.wav']}],[22,{...place,source:'/QA/file'}]]){
 send({jsonrpc:'2.0',id,method:'tools/call',params:{name:'starcanvas_canvas_place',arguments:args}});
}
const flow={projectId:'default',idempotencyKey:'qa-workflow-mcp-00001',operations:[{op:'create',kind:'image',key:'still',position:{x:0,y:0},fields:{prompt:'qa'}}],targets:['still']};
for(const [id,args] of [[23,flow],[24,{...flow,confirmed:true}],[25,{...flow,targets:[]}]]){
 send({jsonrpc:'2.0',id,method:'tools/call',params:{name:'starcanvas_canvas_workflow',arguments:args}});
}
send({jsonrpc:'2.0',id:26,method:'tools/call',params:{name:'starcanvas_canvas_resume',arguments:{projectId:'default',idempotencyKey:'qa-resume-mcp-00001',id:'flow',revision:4,receipt:'a'.repeat(64)}}});
const libraryCalls=[
 ['resources',{kind:'video',favoritesOnly:true},'library.list'],
 ['favorite',{resourceId:'resource-1',favorite:false},'library.favorite'],
 ['rename',{resourceId:'resource-2',name:'花瓶'},'library.rename'],
 ['backups',{},'projects.backups'],['backup',{},'projects.backup'],
 ['restore',{name:'恢复副本',backupId:'backup-1'},'projects.restore'],
];
for(const [i,[action,params]] of libraryCalls.entries()){
 send({jsonrpc:'2.0',id:27+i,method:'tools/call',params:{name:'starcanvas_canvas_'+action,arguments:{...scope,...params,idempotencyKey:'qa-asset-request-000'+i}}});
}
send({jsonrpc:'2.0',id:33,method:'tools/call',params:{name:'starcanvas_canvas_restore',arguments:{...scope,name:'copy',backupId:'id',overwrite:true}}});
const deadline = Date.now() + 5000;
while (replies.size < 33 && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 20));
for(const id of [23,26])assert.equal(replies.get(id)?.result?.isError,false);
for(const id of [24,25])assert.equal(replies.get(id)?.result?.isError,true);
assert.equal(requests.filter(r=>r.body?.operation==='canvas.workflow.run').length,1);
assert.equal(requests.filter(r=>r.body?.operation==='canvas.workflow.resume').length,1);
assert.equal(replies.get(20)?.result?.isError,false);
for(const id of [21,22])assert.equal(replies.get(id)?.result?.isError,true);
assert.deepEqual(requests.filter(r=>r.body?.operation==='canvas.media.place').map(r=>r.body.arguments),[{ticketId:'ticket',references:[referenceId],position:{x:30,y:40}}]);
assert.equal(replies.get(17)?.result?.isError,false);
for(const id of [18,19])assert.equal(replies.get(id)?.result?.isError,true);
assert.deepEqual(requests.filter(r=>r.body?.operation==='canvas.plan.generate'),[{
  path:'/v1/operations',body:{operation:'canvas.plan.generate',projectId:'default',
    idempotencyKey:canvasScope.idempotencyKey,arguments:{planId:'plan1',nodeId:'image1'}},
}]);
assert.equal(replies.get(16)?.result?.isError,true);
const projectBodies=requests.map(r=>r.body).filter(b=>b?.operation?.startsWith('projects.'));
assert.equal(projectBodies.length,6);
for(const [i,[action,params,operation]] of libraryCalls.entries()){
 assert.equal(replies.get(27+i)?.result?.isError,false,action);
 assert.deepEqual(requests.filter(r=>r.body?.operation===operation).map(r=>r.body.arguments),[params]);
}
assert.equal(replies.get(33)?.result?.isError,true);
assert.deepEqual(projectBodies.find(b=>b.operation==='projects.create'),{operation:'projects.create',...scope,arguments:{name:'样例'}});
assert.deepEqual(projectBodies.find(b=>b.operation==='projects.open').arguments,{targetId:'proj-1'});
assert.equal(replies.get(12)?.result?.isError,true);assert(!requests.some(r=>r.body?.prompt==='QA invalid reference'));
assert.equal(requests.find(r=>r.body?.prompt==='QA raw reference').body.mode,'reference-media');
assert.equal(replies.get(1)?.result?.serverInfo?.name, "starcanvas");
assert.equal(replies.get(1)?.result?.serverInfo?.version,fs.readFileSync(new URL('../bin/VERSION.txt',import.meta.url),'utf8').trim());
assert.equal(replies.get(1)?.result?.protocolVersion,'2025-06-18');
assert.equal(replies.get(2)?.result?.tools?.length, 32);
assert.deepEqual(requests.find(r=>r.path==='/v1/video/generate').body.references,[referenceId]);
const referenceTianji=requests.find(r=>r.body?.prompt==='QA typed reference').body;assert.deepEqual(referenceTianji.references,[referenceId]);assert.equal(referenceTianji.mode,'reference-media');
assert.deepEqual(requests.find(request=>request.path==='/v1/media/import').body,{source:'/isolated/reference.png',type:'image',projectId:'QA_PROJECT',idempotencyKey:'qa-mcp-import-0001'});
assert(replies.get(2).result.tools.some(tool=>tool.name==='starcanvas_export_task'));
assert(replies.get(2).result.tools.find(tool=>tool.name==='starcanvas_submit_operation').inputSchema.properties.operation.enum.includes('media.export'));
assert.deepEqual(requests.find(request=>request.path==='/v1/tasks/QA_TASK/export').body,{projectId:'QA_PROJECT',idempotencyKey:'qa-mcp-export-0001'});
assert.equal(replies.get(2)?.result?.tools?.every((tool) => tool.name.startsWith("starcanvas_")), true);
assert.equal(replies.get(3)?.result?.structuredContent?.ready, true);
assert.equal(replies.get(4)?.result?.structuredContent?.nodeId, "automation-image-test");
assert.equal(replies.get(5)?.result?.structuredContent?.mode, "first-last");
assert.equal(replies.get(6)?.result?.structuredContent?.ready, true);
const tianjiTool = replies.get(2)?.result?.tools?.find((tool) => tool.name === "starcanvas_generate_tianji_video");
assert.equal(tianjiTool?.inputSchema?.properties?.portraitAssetIds?.maxItems, 9);
assert.equal(tianjiTool.inputSchema.properties.mode.default,undefined);
assert.deepEqual(requests.find((request) => request.path === "/v1/tianji/generate")?.body?.portraitAssetIds, ["asset-reviewed-mock"]);

child.kill();
await new Promise((resolve) => server.close(resolve));
fs.rmSync(tempRoot, { recursive: true, force: true });
console.log("automation MCP: initialize, tools/list and tools/call passed");
