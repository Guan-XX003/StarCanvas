// Only launch the bundled client with this instance's profile. The renderer
// cannot supply a command, file, request body, arbitrary environment or URL.
const path = require('node:path');
const fs = require('node:fs');
const { spawn } = require('node:child_process');
const { createInterface } = require('node:readline');
const { crc32 } = require('node:zlib');

function connectionFor({ executable, cliRoot, userData }) {
  const entry = path.join(cliRoot, 'starcanvas-mcp.mjs');
  if (![executable, entry, userData].every(p => path.isAbsolute(p)) ||
      ![executable, entry].every(p => fs.existsSync(p))) throw Error('CLIENT_MISSING');
  return {mcpServers:{starcanvas:{
    type:'stdio', command:executable, args:[entry],
    env:{ELECTRON_RUN_AS_NODE:'1', STARCANVAS_AUTOMATION_FILE:path.join(userData,'starcanvas-automation.json')}
  }}};
}

function localOptions(app) {
  return {
    executable:process.execPath, userData:app.getPath('userData'),
    cliRoot:app.isPackaged ? path.join(process.resourcesPath,'starcanvas-cli') : path.join(app.getAppPath(),'bin')
  };
}

// A handshake alone succeeds even when the desktop is closed. Exercise the same
// tools and private receipt exchange as a real host. Return only aggregate state.
async function probeConnection(options) {
  const {command,args,env} = connectionFor(options).mcpServers.starcanvas;
  const child = spawn(command,args,{env:{...process.env,...env}, windowsHide:true,stdio:['pipe','pipe','ignore']});
  let pending, serial=0, closed=false;
  const reader = createInterface({input:child.stdout});
  function stop() {
    closed=true;
    pending?.reject(Error('CLIENT_CLOSED'));
    pending=undefined;
  }
  child.once('error',stop);
  child.once('close',stop);
  child.stdin.on('error',stop);
  reader.on('line',line=>{
    try {
      const reply=JSON.parse(line);
      if (!pending || reply.id!==pending.id) return;
      if (reply.error || reply.result?.isError) pending.reject(Error('TOOL_FAILED'));
      else pending.resolve(reply.result);
      pending=undefined;
    } catch { stop(); }
  });
  const timeout=setTimeout(()=>{stop();child.kill();},10000);
  const send=msg=>child.stdin.write(JSON.stringify({jsonrpc:'2.0',...msg})+'\n');
  const request=(method,params)=>new Promise((resolve,reject)=>{
    if(closed) return reject(Error('CLIENT_CLOSED'));
    pending={id:++serial,resolve,reject};
    send({id:serial,method,params});
  });
  const call=async(name,input={})=>(await request('tools/call',{name,arguments:input})).structuredContent;
  let stage='bridge';
  try {
    const hello=await request('initialize',{protocolVersion:'2025-06-18',capabilities:{},clientInfo:{name:'starcanvas-local-check',version:'1'}});
    if(hello.serverInfo.name!=='starcanvas'||hello.protocolVersion!=='2025-06-18') throw Error();
    send({method:'notifications/initialized'});
    const {tools}=await request('tools/list',{});
    if(!['starcanvas_status','starcanvas_list_projects','starcanvas_get_operation'].every(name=>tools.some(t=>t.name===name))) throw Error();
    stage='desktop';
    const status=await call('starcanvas_status');
    if(status.ok!==true || status.ready!==true) throw Error();
    stage='project';
    const handle=await call('starcanvas_list_projects');
    const id=handle.request?.id, receipt=handle.receipt;
    if(!id||!receipt) throw Error();
    for(let i=0;i<25;i++) {
      const {request:op}=await call('starcanvas_get_operation',{id,receipt});
      if(op.id!==id) throw Error();
      if(op.status==='completed') {
        const projects=op.result?.projects;
        if(!Array.isArray(projects)) throw Error();
        return {ok:true,toolCount:tools.length,active:projects.some(p=>p.active===true)};
      }
      if(['failed','cancelled','outcome_unknown','awaiting_confirmation'].includes(op.status)) break;
      await new Promise(resolve=>setTimeout(resolve,140));
    }
    throw Error();
  } catch {
    return {ok:false,stage};
  } finally {
    clearTimeout(timeout);
    reader.close();
    child.stdin.end();
    if (child.exitCode===null && !child.killed) child.kill();
  }
}

// Store-only ZIP for small, fixed-name kit files. No external archiver or
// recursive directory traversal. Timestamps are fixed for reproducible output.
function archive(files) {
  const chunks=[], index=[];
  let offset=0;
  for(const [name,content] of Object.entries(files)) {
    const data=Buffer.from(content), filename=Buffer.from(name);
    if(!/^[a-zA-Z0-9_.\/-]+$/.test(name)||name.startsWith('/')||name.includes('..')||data.length>2*1024*1024) throw Error('INVALID_ENTRY');
    const h=Buffer.alloc(30);
    h.writeUInt32LE(0x04034b50);
    h.writeUInt16LE(20,4);
    h.writeUInt16LE(33,12);
    h.writeUInt32LE(crc32(data),14);
    h.writeUInt32LE(data.length,18);
    h.writeUInt32LE(data.length,22);
    h.writeUInt16LE(filename.length,26);
    const c=Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50);
    c.writeUInt16LE(20,4);
    h.copy(c,6,4);
    c.writeUInt32LE(offset,42);
    chunks.push(h,filename,data);
    index.push(c,filename);
    offset+=h.length+filename.length+data.length;
  }
  const end=Buffer.alloc(22), directory=Buffer.concat(index);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(index.length/2,8);
  end.writeUInt16LE(index.length/2,10);
  end.writeUInt32LE(directory.length,12);
  end.writeUInt32LE(offset,16);
  return Buffer.concat([...chunks,directory,end]);
}

function agentKit(kind,options) {
  const skill=fs.readFileSync(path.join(__dirname,'../shared/starcanvas-skill.md'),'utf8');
  if(kind==='workbuddy') {
    const meta={name:'万卷画布',name_en:'StarCanvas',source:'starcanvas',type:'mcp',version:'1.0.0',
      description:'在本机万卷画布编排节点与生成任务',description_zh:'在本机万卷画布编排节点与生成任务',
      description_en:'Plan and review local StarCanvas workflows.',
      examples_zh:['检查画布连接，不修改项目'],examples_en:['Check the desktop connection without editing.']};
    return archive({
      'connector-meta.json':JSON.stringify(meta,null,2),
      'mcp.json':JSON.stringify(connectionFor(options),null,2),
      'skills/starcanvas/SKILL.md':skill.split('## 本机脚本备用方式')[0],
      'icon.svg':'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48"><rect width="48" height="48" rx="12" fill="#243353"/><path d="M24 6Q26 22 42 24Q26 26 24 42Q22 26 6 24Q22 22 24 6" fill="#99eddf"/></svg>'
    });
  }
  if(kind!=='doubao') throw Error('UNKNOWN_KIT');
  const files={'SKILL.md':skill};
  const names=['application-operation-protocol.mjs','starcanvas.mjs','starcanvas-client.mjs','starcanvas-canvas.mjs',
    'starcanvas-mcp.mjs','starcanvas-tianji-input.mjs','wanjuan-client.mjs','wanjuan-tianji-input.mjs','VERSION.txt'];
  for(const name of names) files['scripts/'+name]=fs.readFileSync(path.join(options.cliRoot,name));
  // Pin a local export to its own app. A portable kit targets only the standard
  // desktop profile, never a project directory supplied by a third-party host.
  const target=options.userData ? JSON.stringify(path.join(options.userData,'starcanvas-automation.json')) : 'standardFile';
  files['scripts/run.mjs']=`import os from 'node:os';
import path from 'node:path';
const base=process.platform==='darwin'?path.join(os.homedir(),'Library','Application Support')
  :process.platform==='win32'?process.env.APPDATA:process.env.XDG_CONFIG_HOME||path.join(os.homedir(),'.config');
if(!base || !path.isAbsolute(base)) throw Error('PROFILE_UNAVAILABLE');
const standardFile=path.join(base,'wanjuan-ai-canvas-desktop-test','starcanvas-automation.json');
process.env.STARCANVAS_AUTOMATION_FILE=${target};
await import('./starcanvas.mjs');
`;
  return archive(files);
}

module.exports={localOptions,connectionFor,probeConnection,agentKit};
