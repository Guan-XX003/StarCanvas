import {useState,useEffect,useCallback,useRef} from 'react';
import {Cable, Copy, Download, Activity, RefreshCw, Plug} from 'lucide-react';
import './agent-connection-card.css';

type LocalTarget={id:string,host:string,label:string,state:string,lastRead:number};

export function AgentConnectionCard({language}: {language:string}) {
  const [host,setHost]=useState('doubao');
  const [busy,setBusy]=useState(false);
  const [note,setNote]=useState('');
  const [manual,setManual]=useState('');
  const t=(zh:string,tw:string,en:string)=>language==='en-US'?en:language==='zh-TW'?tw:zh;
  const hosts=[
    ['doubao',t('豆包工作','豆包工作','Doubao Work'),t(
      '在本机模式中添加技能包。需要允许本地脚本并具备 Node.js 22+，或另配本地 MCP。普通聊天和云电脑无法直接控制此画布。',
      '在本機模式中新增技能包。需要允許本機腳本並具備 Node.js 22+，或另設本機 MCP。一般聊天和雲端電腦無法直接控制此畫布。',
      'Use a local skill with script access and Node.js 22+, or configure local MCP separately. Cloud sessions cannot reach this desktop.')],
    ['workbuddy','WorkBuddy',t(
      '在自定义连接器里添加本机 MCP 配置。已有其他工具时，只合并 starcanvas 这一项。也可保存连接器开发包。',
      '在自訂連接器新增本機 MCP 設定。已有其他工具時，只合併 starcanvas 這一項。也可儲存連接器開發包。',
      'Add the local MCP entry to custom connectors. Merge only starcanvas into existing servers. A developer kit is also available.')],
    ['other',t('其他智能体','其他智慧體','Other agents'),t(
      '适用于支持本地 stdio 的 MCP 客户端。把 starcanvas 合并到现有 mcpServers，保存后重新加载工具。',
      '適用於支援本機 stdio 的 MCP 用戶端。將 starcanvas 合併到現有 mcpServers，儲存後重新載入工具。',
      'For local stdio clients, merge starcanvas into mcpServers, save, then refresh tools.')],
  ];
  const [targets,setTargets]=useState<LocalTarget[]>([]);
  const [scanned,setScanned]=useState(false);
  const generation=useRef(0);
  const refresh=useCallback(async()=>{
    const stamp=++generation.current;
    try {
      const reply=await window.wanjuanDesktop?.agentConnection?.('discover');
      if(stamp===generation.current) setTargets(reply?.ok?reply.targets:[]);
    } catch { if(stamp===generation.current) setTargets([]); }
    finally { if(stamp===generation.current) setScanned(true); }
  },[]);
  useEffect(()=>{
    refresh();
    window.addEventListener('focus',refresh);
    return ()=>{generation.current++;window.removeEventListener('focus',refresh);};
  },[refresh]);
  const prompt=t(
    '请使用万卷画布技能检查本机连接，只报告是否能读到活动项目，不修改、不生成。如果仅有 MCP，请查 starcanvas_status 和 starcanvas_list_projects 并查询回执。',
    '請使用萬卷畫布技能檢查本機連線，只回報能否讀取作用中專案，不修改、不生成。如僅有 MCP，請查 starcanvas_status 和 starcanvas_list_projects 並查詢回執。',
    'Use the StarCanvas skill to check the local connection. Report only active project availability. No edits or generation. With MCP only, check starcanvas_status and starcanvas_list_projects including its receipt.');
  const errors:Record<string,string>={
    conflict:t('已保留同名技能。请先检查原来的安装。','已保留同名技能。請先檢查原安裝。','Existing skill left untouched. Check its source.'),
    missing:t('配置目录已变更，请重新检测。','設定目錄已變更，請重新偵測。','Profile changed. Scan again.'),
    busy:t('正在接入，请稍候。','正在接入，請稍候。','Setup is in progress.'),
    write:t('写入未完成，请检查目录权限。','寫入未完成，請檢查目錄權限。','Unable to finish installation. Check folder permissions.'),
    bridge:t('无法启动连接器，请检查桌面版是否完整。','無法啟動連接器，請檢查桌面版是否完整。','Check that the desktop bundle is complete.'),
    desktop:t('请打开画布并等待加载完成。','請開啟畫布並等候載入。','Open the canvas and let it finish loading.'),
    project:t('未能读取项目，请检查画布版本及当前工作空间。','無法讀取專案，請檢查版本與工作空間。','Check the desktop version and current workspace.'),
    exists:t('文件已存在，请另选文件名。','檔案已存在，請另選檔名。','File already exists. Choose another name.'),
    export:t('保存失败，请选择可写目录。','儲存失敗，請選擇可寫目錄。','Choose a writable folder.'),
  };
  async function act(action:string,id?:string) {
    if(busy) return;
    setBusy(true);setManual('');setNote('');
    try {
      const reply=action==='prompt'?{ok:true}:await window.wanjuanDesktop?.agentConnection?.(id?{kind:'installSkill',id}:action);
      if(id) await refresh();
      if(reply?.canceled) return;
      if(!reply?.ok) {setNote(errors[reply?.stage]||errors.bridge);return;}
      if(id) {
        setNote(t('本机自检通过。请在对应客户端新开本地任务，说「用万卷画布检查连接」。','本機自檢通過。請在對應用戶端新開本機任務，說「用萬卷畫布檢查連線」。','Local check passed. Start a new local task and ask the agent to check StarCanvas.'));
      } else if(action==='check') {
        setNote(t('本机自检通过','本機自檢通過','Local check passed')+' · '+reply.toolCount+t(' 个工具',' 個工具',' tools')+' · '+
          (reply.active?t('能读取活动项目','可讀取作用中專案','Active project found'):t('暂无活动项目','暫無作用中專案','No active project')));
      } else if(action==='prompt'||action==='config') {
        const value=action==='prompt'?prompt:JSON.stringify(reply.config,null,2);
        try {
          await navigator.clipboard.writeText(value);
          setNote(action==='prompt'?t('已复制，粘贴到智能体对话中验证。','已複製，貼到智慧體對話中驗證。','Paste into your agent to verify.'):
            t('已复制配置，请在本机客户端添加。','已複製設定，請在本機用戶端新增。','Add the copied entry to your local client.'));
        } catch {setManual(value);setNote(t('请手动复制下方内容。','請手動複製下方內容。','Copy the text below.'));}
      } else setNote(t('接入包已保存，仍需在客户端添加。','接入包已儲存，仍需在用戶端新增。','Kit saved. Add it inside your client.'));
    } catch {setNote(errors.bridge);}
    finally {setBusy(false);}
  }
  return <section className="wanjuan-settings-card sc-connect" aria-label={t('智能体接入','智慧體接入','Agent connections')}>
    <div className="wanjuan-settings-card-body">
      <header><Cable size={16}/><strong>{t('智能体接入','智慧體接入','Agent connections')}</strong>
        <button type="button" disabled={busy} onClick={()=>act('check')}><Activity size={14}/>{t('本机自检','本機自檢','Check desktop')}</button>
      </header>
      <p>{t('只为选中的客户端添加万卷画布技能，无需填写地址或密钥。需要允许在本机运行脚本。','僅為選擇的用戶端新增萬卷畫布技能，無需填寫位址或密鑰。需要允許本機執行腳本。','Add the skill to one client. No server or key setup. Local script permission required.')}</p>
      <div className="sc-connect-list">
        {targets.map(target=>{
          const ready=target.state==='installed', blocked=target.state==='conflict'||target.state==='unavailable';
          return <div className="sc-connect-row" key={target.id}>
            <div><strong>{target.label}</strong>
              <small>{blocked?(target.state==='conflict'?errors.conflict:errors.bridge):target.lastRead?
                t('技能已读取项目列表','技能已讀取專案列表','Skill read project list')+' · '+new Date(target.lastRead).toLocaleString(language):
                ready?t('技能已安装 · 本次启动尚未收到项目读取','技能已安裝 · 本次啟動尚未收到專案讀取','Installed · No read this session'):
                t('已发现本机目录','已找到本機目錄','Local profile found')}</small></div>
            {!blocked&&<button type="button" data-primary={!ready} disabled={busy} onClick={()=>act('install',target.id)}>
              {ready?<Activity size={14}/>:<Plug size={14}/>}{ready?t('复查','複查','Recheck'):t('一键接入','一鍵接入','Connect')}</button>}
          </div>;
        })}
        {scanned&&!targets.some(item=>item.host==='doubao')&&<small>{t('豆包工作 · 请选「本地电脑」开始一次任务，再重新检测。','豆包工作 · 請選「本機電腦」開始一次任務，再重新偵測。','Doubao Work · Start one task in local computer mode, then rescan.')}</small>}
        {scanned&&!targets.some(item=>item.host==='workbuddy')&&<small>{t('WorkBuddy · 请先打开一次客户端。','WorkBuddy · 請先開啟一次用戶端。','WorkBuddy · Open the client once.')}</small>}
      </div>
      <div className="sc-connect-options">
        <button type="button" disabled={busy} onClick={()=>{setNote('');refresh();}}><RefreshCw size={14}/>{t('重新检测','重新偵測','Rescan')}</button>
        <button type="button" disabled={busy} onClick={()=>act('prompt')}><Copy size={14}/>{t('复制验证指令','複製驗證指令','Copy test prompt')}</button>
      </div>
      <details><summary>{t('其他接入方式 · MCP 和离线包','其他接入方式 · MCP 和離線包','More options · MCP & ZIP')}</summary>
      <div className="sc-connect-options">{hosts.map(([id,name])=><button type="button" key={id} disabled={busy} aria-pressed={host===id}
        onClick={()=>{setHost(id);setNote('');setManual('');}}>{name}</button>)}</div>
      <p>{hosts.find(h=>h[0]===host)?.[2]}</p>
      <div className="sc-connect-options">
        {host!=='other'&&<button type="button" disabled={busy} onClick={()=>act(host)}><Download size={14}/>{host==='doubao'?t('保存技能包','儲存技能包','Save skill'):t('保存连接器包','儲存連接器包','Save connector')}</button>}
        <button type="button" disabled={busy} onClick={()=>act('config')}><Copy size={14}/>{t('复制 MCP 配置','複製 MCP 設定','Copy MCP config')}</button>
      </div>
      <small>{t('配置和导出包含本机路径，请勿公开。自检仅验证画布端，接入后请在智能体中验证。','設定和匯出包含本機路徑，請勿公開。自檢僅驗證畫布端，接入後請在智慧體中驗證。','Local paths included. Keep private. Verify inside the agent after checking the desktop.')}</small>
      </details>
      <div role="status">{busy?t('处理中…','處理中…','Working…'):note}</div>
      {manual&&<textarea readOnly aria-label={t('复制内容','複製內容','Copy text')} value={manual} rows={5} onFocus={e=>e.currentTarget.select()}/>}
    </div>
  </section>;
}
