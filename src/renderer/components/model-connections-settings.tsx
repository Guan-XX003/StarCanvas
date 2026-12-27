import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Bot, Cable, ChevronDown, List, Plus, Settings2, Search, X, Type, Image, Video, AudioLines, Music2, Layers } from "lucide-react";
import { changeManagedRelayOptIn, type AccountState } from "../lib/account";
import { jixinTemplateConnections, listConfiguredModels, listJixinTemplateModels } from "../lib/model-connections";
import "../styles/model-connections.css";
import { QuickModelConnection } from "./quick-model-connection";
import type { AutoConnect } from "../lib/auto-model-connection";

const modelIcons = {text:Type,image:Image,video:Video,audio:AudioLines,music:Music2,jimeng:Layers,tianji:Layers};
const translations = {
  "zh-CN": {
    title: "模型与连接", more: "其他连接方式", all: "全部", models: "已配置模型", search: "搜索模型或连接", connections: "服务连接", advanced: "高级设置", close: "关闭",
    summary: "填入请求地址和密钥，画布会自动分配模型到对应节点。", assistant: "让助手配置", manual: "手动添加",
    noResults: "没有匹配的模型，试试其他名称或类别。", noModels: "还没有配置模型", noConnections: "还没有手动连接", addHint: "连接服务后，模型将按节点类型列在这里。",
    ready: "已填写密钥", noKey: "未填写密钥", edit: "编辑连接", first: "列表首选", missing: "连接已缺失",
    categoryDefault: "跟随类别设置", special: "专用设置", auto: "自动检测", source: "连接", protocol: "协议",
    template: "导入模板", templateTitle: "极鑫 · 模型模板", templateHint: "勾选要导入的模型。已有模型、绑定、密钥和默认项不覆盖；导入不验证服务可用性。",
    newConnection: "新建极鑫连接（不含密钥）", importSelected: "导入所选模型", working: "正在保存…",
    saved: "模板已导入", skipped: "所选模型已存在或有绑定，未更改配置。",
    failed: "未能确认保存，请关闭窗口后检查配置状态。", loading: "本地配置尚未就绪。",
    managed: "极鑫托管连接", managedHint: "使用当前账号的托管 Key。启用后不会预填模型，也不会覆盖手动连接。",
    managedPending: "账号的托管服务尚未开通完成。", enable: "启用托管", disable: "关闭托管",
    confirmEnable: "确认使用当前 StarCanvas 账号的极鑫托管连接？模型调用可能按极鑫价格计费。",
    confirmDisable: "确认关闭托管连接？依赖它的请求将无法继续使用托管 Key，手动密钥不受影响。",
    advancedHint: "手动模型参数、配置方案和服务商管理。", backup: "配置备份与恢复", text: "文本", image: "图片", video: "视频", audio: "音频", music: "音乐", jimeng: "即梦", tianji: "天玑",
  },
  "zh-TW": {
    title: "模型與連線", more: "其他連線方式", all: "全部", models: "已設定模型", search: "搜尋模型或連線", connections: "服務連線", advanced: "進階設定", close: "關閉",
    summary: "輸入位址及金鑰，畫布會自動分配模型到對應節點。", assistant: "交給助理設定", manual: "手動新增",
    noResults: "找不到符合的模型，請嘗試其他名稱或類別。", noModels: "尚未設定模型", noConnections: "尚無手動連線", addHint: "連線後，模型會依節點類型列在這裡。",
    ready: "已填寫金鑰", noKey: "未填寫金鑰", edit: "編輯連線", first: "清單首選", missing: "連線已遺失",
    categoryDefault: "跟隨類別設定", special: "專用設定", auto: "自動偵測", source: "連線", protocol: "協定",
    template: "匯入範本", templateTitle: "極鑫 · 模型範本", templateHint: "勾選要匯入的模型。不覆寫既有模型、綁定、金鑰或預設項目；匯入不驗證服務可用性。",
    newConnection: "新增極鑫連線（不含金鑰）", importSelected: "匯入所選模型", working: "正在儲存…",
    saved: "範本已匯入", skipped: "所選模型已存在或已有綁定，未變更設定。",
    failed: "無法確認儲存，請關閉視窗後檢查設定狀態。", loading: "本機設定尚未就緒。",
    managed: "極鑫託管連線", managedHint: "使用目前帳號的託管金鑰。啟用後不會預填模型，也不會覆寫手動連線。",
    managedPending: "帳號的託管服務尚未開通。", enable: "啟用託管", disable: "關閉託管",
    confirmEnable: "確認使用目前 StarCanvas 帳號的極鑫託管連線？模型呼叫可能按極鑫價格計費。",
    confirmDisable: "確認關閉託管連線？依賴它的請求將無法使用託管金鑰，手動金鑰不受影響。",
    advancedHint: "手動模型參數、設定方案與服務商管理。", backup: "設定備份與還原", text: "文字", image: "圖片", video: "影片", audio: "音訊", music: "音樂", jimeng: "即夢", tianji: "天璣",
  },
  "en-US": {
    title: "Models & connections", more: "Other connection methods", all: "All", models: "Configured models", search: "Search models or connections", connections: "Connections", advanced: "Advanced settings", close: "Close",
    summary: "Enter your endpoint and key to assign models to canvas nodes automatically.", assistant: "Configure with assistant", manual: "Add manually",
    noResults: "No matching models. Try a different name or category.", noModels: "No models configured", noConnections: "No manual connections", addHint: "Connected models will appear here by node type.",
    ready: "API key entered", noKey: "No API key", edit: "Edit connections", first: "First in list", missing: "Connection missing",
    categoryDefault: "Category configuration", special: "Dedicated settings", auto: "Auto detect", source: "Connection", protocol: "Protocol",
    template: "Import template", templateTitle: "Jixin · Model template", templateHint: "Select models to add. Existing models, bindings, keys, and defaults stay unchanged. Import does not verify availability.",
    newConnection: "New Jixin connection (no key)", importSelected: "Import selected models", working: "Saving…",
    saved: "Template imported", skipped: "Selected models already exist or have bindings. No changes were made.",
    failed: "Could not confirm the save. Close this window and check configuration status.", loading: "Local settings are not ready.",
    managed: "Jixin managed connection", managedHint: "Use your account's managed key. This does not prefill models or overwrite manual connections.",
    managedPending: "Managed service is not active for this account yet.", enable: "Enable managed connection", disable: "Turn off managed connection",
    confirmEnable: "Use the managed Jixin connection for this StarCanvas account? Model calls may incur Jixin charges.",
    confirmDisable: "Turn off the managed connection? Requests using its key will stop working. Manual keys are unaffected.",
    advancedHint: "Manual model parameters, profiles, and provider management.", backup: "Back up or restore settings", text: "Text", image: "Image", video: "Video", audio: "Audio", music: "Music", jimeng: "Jimeng", tianji: "Tianji",
  },
} as const;

function ModelIcon({kind}: {kind:keyof typeof modelIcons}) {
  const Icon = modelIcons[kind];
  return <span className="wj-kind-icon"><Icon size={16} aria-hidden="true"/></span>;
}

export function modelConnectionsCopy(language: string) {
  return translations[language as keyof typeof translations] || translations["zh-CN"];
}

type Props = {
  language: string; section: "api" | "models"; selectSection: (section: "api" | "models") => void;
  settings: any; account: AccountState; isVisible: boolean; ready: boolean;
  onAutoConnect: AutoConnect; onCanvas: () => void; onAssistant: () => void;
  onOpenBackup: () => void;
  onImport: (ids: string[], channelId: string) => Promise<{ added: number; skipped: number }>;
  onAddConnection: () => void; editor: ReactNode; advanced: ReactNode;
};

export function ModelConnectionsSettings({ language, section, selectSection, settings, account, isVisible, ready,
  onAutoConnect, onCanvas, onAssistant, onOpenBackup, onImport, onAddConnection, editor, advanced }: Props) {
  const t = modelConnectionsCopy(language);
  const dialog = useRef<HTMLDialogElement>(null);
  const [panel, setPanel] = useState<"" | "advanced" | "template" | "managed">("");
  const [editing, setEditing] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [channelId, setChannelId] = useState("");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const reviewedManaged = useRef<{ accountId: string; enable: boolean } | null>(null);
  const models = useMemo(() => listConfiguredModels(settings), [settings]);
  const searchInput = useRef<HTMLInputElement>(null);
  const [search, setSearch] = useState("");
  const [kind, setKind] = useState<keyof typeof modelIcons | "">("");
  const query = search.trim().toLowerCase();
  const visibleModels = useMemo(() => models.filter(row =>
    (!kind || row.category === kind) && [row.name, row.channelName, t[row.category]].some(value => value.toLowerCase().includes(query))), [models, query, t, kind]);
  useEffect(() => { if (!isVisible || section !== "models") { setSearch(""); setKind(""); } }, [isVisible, section]);
  const templateModels = useMemo(() => panel === "template" ? listJixinTemplateModels() : [], [panel]);
  const managed = account.managedRelayOptedIn === true;
  const showManaged = account.authenticated && (managed || account.featureFlags?.relayManagedConfig === true && account.relay?.managed === true);
  useEffect(() => {
    const current = dialog.current;
    if (panel && isVisible && ready && current && !current.open) current.showModal();
    if ((!isVisible || !ready) && current?.open) current.close();
  }, [panel, isVisible, ready]);

  function open(value: typeof panel) {
    reviewedManaged.current = value === "managed" ? { accountId: String(account.user?.id || ""), enable: !managed } : null;
    setStatus(""); setSelected([]); setChannelId(""); setPanel(value);
  }
  async function applyImport() {
    setBusy(true);
    try {
      const result = await onImport(selected, channelId);
      if (result.added) { dialog.current?.close(); selectSection("api"); }
      setStatus(result.added ? `${t.saved} · ${result.added}${result.skipped ? ` · ${t.skipped}` : ""}` : t.skipped);
    } catch { setStatus(t.failed); }
    finally { setBusy(false); }
  }
  async function applyManaged() {
    const reviewed = reviewedManaged.current;
    if (!reviewed || reviewed.accountId !== String(account.user?.id || "") || reviewed.enable === managed) {
      setStatus(t.failed);
      return;
    }
    setBusy(true);
    try {
      if (await changeManagedRelayOptIn(reviewed.enable, reviewed.accountId)) dialog.current?.close();
      else setStatus(t.failed);
    } finally { setBusy(false); }
  }

  return <section className="wj-model-connections wanjuan-settings-section" data-wanjuan-model-connections>
    <header className="wj-model-connections-heading">
      <div><h1>{t.title}</h1><p>{t.summary}</p></div>
      <button type="button" className="wanjuan-settings-button" disabled={!ready} onClick={() => open("advanced")}><Settings2 size={15}/>{t.advanced}</button>
    </header>
    {ready && isVisible && <QuickModelConnection initialOpen={!models.length} language={language}
      connect={onAutoConnect} onCanvas={onCanvas} activeCategory={kind} onCategory={category => {
        selectSection("models"); setSearch(""); setKind(current => current === category ? "" : category);
        requestAnimationFrame(() => { searchInput.current?.focus(); searchInput.current?.select(); });
      }} onAdded={() => { setKind(""); setSearch(""); setEditing(false); selectSection("models"); }}/>}
    <details className="wj-other-methods">
      <summary>{t.more}<ChevronDown size={14}/></summary>
      <div className="wj-model-connections-actions">
      <button type="button" className="wanjuan-settings-button" disabled={!ready} onClick={onAssistant}><Bot size={16}/>{t.assistant}</button>
      <button type="button" className="wanjuan-settings-button" disabled={!ready} onClick={() => {selectSection("api"); onAddConnection(); setEditing(true);}}><Plus size={15}/>{t.manual}</button>
      <button type="button" className="wanjuan-settings-button" disabled={!ready} onClick={() => open("template")}>{t.template}</button>
      </div>
    </details>
    <nav className="wj-model-connections-tabs" data-section={section} aria-label={t.title}>
      <button type="button" className="wanjuan-settings-button wj-model-connection-tab" aria-pressed={section === "models"} onClick={() => selectSection("models")}><List size={15}/>{t.models}</button>
      <button type="button" className="wanjuan-settings-button wj-model-connection-tab" aria-pressed={section === "api"} onClick={() => selectSection("api")}><Cable size={15}/>{t.connections}</button>
    </nav>
    {!ready ? <p role="status">{t.loading}</p> : section === "models" ?
      <div className="wanjuan-settings-card wj-model-connections-list">
        {!!models.length && <div className="wj-quick-search">
          <Search size={16} aria-hidden="true"/>
          {kind && <button className="wj-kind-clear" type="button" onClick={() => {setKind("");searchInput.current?.focus();}} aria-label={t.all}>{t[kind]} <X size={13}/></button>}
          <input ref={searchInput} type="search" value={search} onChange={e => setSearch(e.target.value)} placeholder={t.search} aria-label={t.search}/>
          <small aria-live="polite">{visibleModels.length} / {models.length}</small></div>}
        {models.length && !visibleModels.length ? <p className="wj-model-connections-empty" role="status">{t.noResults}</p> : models.length ? <ul>{visibleModels.map(model => <li key={`${model.category}:${model.name}`}>
          <div className="wj-model-name"><ModelIcon kind={model.category}/><div><strong data-wanjuan-i18n-skip>{model.name}</strong><small>{t[model.category]}</small></div></div>
          <div title={t.source}>{model.special ? t.special : model.missing ? t.missing : model.channelName ? <span data-wanjuan-i18n-skip>{model.channelName}</span> : t.categoryDefault}</div>
          <div title={t.protocol}>{model.protocol && model.protocol !== "auto" ? <span data-wanjuan-i18n-skip>{model.protocol}</span> : t.auto}{model.first && <small>{t.first}</small>}</div>
        </li>)}</ul> : <div className="wj-model-connections-empty"><strong>{t.noModels}</strong><p>{t.addHint}</p></div>}
      </div> :
      <div className="wanjuan-settings-card wj-model-connections-list">
        {showManaged && <div className="wj-model-connections-managed">
          <div><strong>{t.managed}</strong><p>{account.relay?.status === "active" ? t.managedHint : t.managedPending}</p></div>
          <button type="button" className="wanjuan-settings-button" disabled={!managed && account.relay?.status !== "active"} onClick={() => open("managed")}>{managed ? t.disable : t.enable}</button>
        </div>}
        {editing ? <div className="wj-model-connections-editor">
          <button type="button" className="wanjuan-settings-button" onClick={() => setEditing(false)}>{t.close}</button>
          {editor}
        </div> : <>
          {settings.apiConfigs?.length ? <ul>{settings.apiConfigs.filter(Boolean).map(row => {
            let host = "";
            try { host = new URL(row.url).hostname; } catch {}
            return <li key={row.id}><div><strong data-wanjuan-i18n-skip>{row.name || host || t.connections}</strong><small data-wanjuan-i18n-skip>{host}</small></div><div>{row.key ? t.ready : t.noKey}</div><div>{row.protocolFormat && row.protocolFormat !== "auto" ? row.protocolFormat : t.auto}</div></li>;
          })}</ul> : <div className="wj-model-connections-empty"><strong>{t.noConnections}</strong><p>{t.addHint}</p></div>}
          {settings.apiConfigs?.length > 0 && <button type="button" className="wanjuan-settings-button wj-model-connections-edit" onClick={() => setEditing(true)}><ChevronDown size={15}/>{t.edit}</button>}
        </>}
      </div>}
    {!panel && status && <p role="status">{status}</p>}
    <dialog ref={dialog} className="wj-model-connections-dialog wanjuan-settings-card"
      aria-labelledby="wj-model-connections-dialog-title" onCancel={event => { if (busy) event.preventDefault(); }}
      onClose={() => { setPanel(""); setSelected([]); setChannelId(""); }}>
      {panel && <>
        <header><h2 id="wj-model-connections-dialog-title">{panel === "advanced" ? t.advanced : panel === "template" ? t.templateTitle : t.managed}</h2>
          <button type="button" className="wanjuan-settings-button" disabled={busy} onClick={() => dialog.current?.close()}>{t.close}</button></header>
        <div className="wj-model-connections-dialog-body">
          {panel === "advanced" ? <><p>{t.advancedHint}</p><button type="button" className="wanjuan-settings-button" onClick={() => { dialog.current?.close(); onOpenBackup(); }}>{t.backup}</button>{advanced}</> : panel === "managed" ?
            <><p>{reviewedManaged.current?.enable ? t.confirmEnable : t.confirmDisable}</p><button type="button" className="wanjuan-settings-save-button" disabled={busy} onClick={() => void applyManaged()}>{busy ? t.working : reviewedManaged.current?.enable ? t.enable : t.disable}</button></> :
            <>
              <p>{t.templateHint}</p>
              <label>{t.source} <select className="wanjuan-settings-control" value={channelId} disabled={busy} onChange={event => setChannelId(event.target.value)}>
                <option value="">{t.newConnection}</option>{jixinTemplateConnections(settings).map(row => <option key={row.id} value={row.id}>{row.name}</option>)}
              </select></label>
              <ul className="wj-model-connections-template-list">{templateModels.map(row => <li key={row.id}><label>
                <input type="checkbox" checked={selected.includes(row.id)} disabled={busy} onChange={event => setSelected(current => event.target.checked ? [...current, row.id] : current.filter(id => id !== row.id))}/>
                <span>{t[row.category]} · <span data-wanjuan-i18n-skip>{row.name}</span><small data-wanjuan-i18n-skip>{row.protocol}</small></span>
              </label></li>)}</ul>
              <button type="button" className="wanjuan-settings-save-button" disabled={busy || !selected.length} onClick={() => void applyImport()}>{busy ? t.working : t.importSelected} ({selected.length})</button>
            </>}
          {status && <p role="status">{status}</p>}
        </div>
      </>}
    </dialog>
  </section>;
}
