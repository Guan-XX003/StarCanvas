import { useEffect, useRef, useState } from "react";
import { CheckCircle2, ChevronDown, Eye, EyeOff, LoaderCircle, PlugZap } from "lucide-react";
import type { AutoConnect, ConnectReceipt } from "../lib/auto-model-connection";

const copy = {
  "zh-CN": {
    title: "自动配置模型", address: "请求地址", key: "API 密钥", placeholder: "粘贴服务商提供的密钥",
    hint: "读取兼容的模型列表，按用途分类并匹配参数。无法确认的模型暂不启用，检测不消耗生成额度。",
    connect: "连接并自动配置", reading: "正在读取模型列表…", saving: "正在保存配置…", cancel: "取消", hide: "隐藏密钥", show: "显示密钥",
    saved: "已添加 {n} 个模型", unchanged: "没有新增模型，原配置已保留", skipped: "已有配置或同名模型已跳过 {n} 个",
    unsupported: "另有 {n} 个名称格式不支持，已跳过", pending: "暂未识别 {n} 个，未启用", canvas: "返回画布", another: "再加一个连接",
    text: "文本", image: "图片", video: "视频", jimeng: "即梦", audio: "音频", music: "音乐",
    addressError: "请输入 HTTPS 服务地址，不含密钥、查询参数或片段。", keyError: "请检查密钥，去掉空格和 Bearer 前缀。",
    auth: "服务拒绝了访问，请核对密钥及其模型列表权限。", catalog: "未读到兼容的模型列表，请核对服务地址，或使用手动添加。",
    empty: "这个密钥下没有可见模型，请检查服务商的模型授权。", retry: "连接未完成，请检查网络和服务地址后重试。",
    stale: "设置已改变，本次没有写入，请重新连接。", uncertain: "暂时无法确认保存结果，请先重新打开设置核对。",
    usage: "在画布添加对应节点即可选用。实际生成时由服务商验证权限并计费。", close: "收起",
  },
  "zh-TW": {
    title: "自動設定模型", address: "請求位址", key: "API 金鑰", placeholder: "貼上服務商提供的金鑰",
    hint: "讀取相容的模型清單，按用途分類並匹配參數。無法確認的模型暫不啟用，偵測不消耗生成額度。",
    connect: "連線並自動設定", reading: "正在讀取模型清單…", saving: "正在儲存設定…", cancel: "取消", hide: "隱藏金鑰", show: "顯示金鑰",
    saved: "已新增 {n} 個模型", unchanged: "沒有新增模型，原設定已保留", skipped: "已略過 {n} 個已設定或同名模型",
    unsupported: "另有 {n} 個名稱格式不支援，已略過", pending: "尚未識別 {n} 個，未啟用", canvas: "返回畫布", another: "新增其他連線",
    text: "文字", image: "圖片", video: "影片", jimeng: "即夢", audio: "音訊", music: "音樂",
    addressError: "請輸入 HTTPS 服務位址，勿包含金鑰、查詢參數或片段。", keyError: "請檢查金鑰，移除空格及 Bearer 前綴。",
    auth: "服務拒絕存取，請確認金鑰及模型清單權限。", catalog: "無法讀取相容的模型清單，請檢查位址或手動新增。",
    empty: "此金鑰沒有可見模型，請檢查服務商的模型授權。", retry: "連線未完成，請檢查網路及服務位址後重試。",
    stale: "設定已變更，這次沒有寫入，請重新連線。", uncertain: "無法確認儲存結果，請先重新開啟設定核對。",
    usage: "在畫布新增對應節點即可選用。實際生成時由服務商驗證權限並計費。", close: "收合",
  },
  "en-US": {
    title: "Auto-configure models", address: "API address", key: "API key", placeholder: "Paste your provider’s key",
    hint: "Match models and controls from a compatible catalog. Uncertain models stay inactive. No generation requests are sent.",
    connect: "Connect and configure", reading: "Reading models…", saving: "Saving settings…", cancel: "Cancel", hide: "Hide key", show: "Show key",
    saved: "Added {n} models", unchanged: "No new models. Existing settings kept.", skipped: "Skipped {n} existing or conflicting models",
    unsupported: "Skipped {n} unsupported model identifiers", pending: "Unrecognized and left inactive ({n})", canvas: "Back to canvas", another: "Add another connection",
    text: "Text", image: "Image", video: "Video", jimeng: "Jimeng", audio: "Audio", music: "Music",
    addressError: "Enter an HTTPS address without keys, query parameters or fragments.", keyError: "Check the key. Remove spaces and the Bearer prefix.",
    auth: "Access denied. Check the key and its permission to list models.", catalog: "No compatible catalog. Check the address or add manually.",
    empty: "No models visible to this key. Check access with your provider.", retry: "Connection failed. Check your network and API address, then retry.",
    stale: "Settings changed. Nothing saved. Please reconnect.", uncertain: "Save not confirmed. Reopen settings and check before retrying.",
    usage: "Choose a model in its canvas node. Your provider checks access and charges when generating.", close: "Collapse",
  },
} as const;

export function QuickModelConnection({language, initialOpen, connect, onCanvas, onAdded, onCategory, activeCategory}: {
  activeCategory:string; language: string; initialOpen: boolean; connect: AutoConnect; onCanvas: () => void; onAdded: () => void; onCategory: (category: keyof ConnectReceipt["groups"]) => void;
}) {
  const t = copy[language as keyof typeof copy] || copy["zh-CN"];
  const [open, setOpen] = useState(initialOpen);
  const [show, setShow] = useState(false);
  const [phase, setPhase] = useState<""|"reading"|"saving">("");
  const [error, setError] = useState("");
  const [receipt, setReceipt] = useState<ConnectReceipt>();
  const address = useRef<HTMLInputElement>(null), secret = useRef<HTMLInputElement>(null);
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => { active.current?.abort(); active.current = null; }, []);
  function reset(expand: boolean) {
    setReceipt(undefined); setError(""); setOpen(expand); setShow(false);
    if (expand) requestAnimationFrame(() => address.current?.focus());
  }
  async function submit() {
    if (active.current || !address.current || !secret.current) return;
    const controller = new AbortController();
    active.current = controller;
    setShow(false); setError(""); setPhase("reading");
    const timeout = setTimeout(() => controller.abort("timeout"), 30000);
    try {
      const result = await connect({ address:address.current.value, key:secret.current.value, signal:controller.signal,
        saving: () => { clearTimeout(timeout); setPhase("saving"); } });
      if (active.current !== controller) return;
      setReceipt(result);
      if (result.added) onAdded();
    } catch (err: any) {
      if (active.current !== controller) return;
      const code = err?.code || err?.message;
      const isKey = code === "INVALID_KEY" || code === "RELAY_CATALOG_AUTH";
      const messages: Record<string,string> = {
        INVALID_ADDRESS:t.addressError, INVALID_KEY:t.keyError, RELAY_CATALOG_AUTH:t.auth, NO_CATALOG:t.catalog,
        RELAY_CATALOG_INVALID:t.catalog, EMPTY_CATALOG:t.empty, ASSISTANT_CONFIGURATION_STALE:t.stale,
        ASSISTANT_CONFIGURATION_OUTCOME_UNKNOWN:t.uncertain, ASSISTANT_CONFIGURATION_UNAVAILABLE:t.uncertain,
      };
      setError(Object.hasOwn(messages,code) ? messages[code] : t.retry);
      requestAnimationFrame(() => (isKey ? secret : address).current?.focus());
    } finally {
      clearTimeout(timeout);
      if (active.current === controller) { active.current = null; setPhase(""); }
    }
  }
  return <div className="wj-quick-connect wanjuan-settings-card" data-open={open}>
    <button className="wj-quick-title" type="button" aria-expanded={open} disabled={!!phase} onClick={() => reset(!open)}>
      <span className="wj-kind-icon"><PlugZap size={17}/></span><strong>{t.title}</strong><ChevronDown size={16} aria-label={open ? t.close : t.title}/>
    </button>
    {open && (receipt ? <div className="wj-quick-result" role="status">
      <strong>{receipt.added > 0 && <CheckCircle2 size={17}/>} {receipt.added ? t.saved.replace("{n}", String(receipt.added)) : t.unchanged}</strong>
      <div className="wj-quick-groups">{(["text","image","video","jimeng","audio","music"] as const).map(kind =>
        receipt.groups[kind]?.length ? <button type="button" key={kind} aria-pressed={kind === activeCategory} onClick={() => onCategory(kind)}>{t[kind]} · {receipt.groups[kind]!.length}</button> : null)}</div>
      {!!receipt.skipped && <details><summary>{t.skipped.replace("{n}", String(receipt.skipped))}</summary>
        {(["text","image","video","jimeng","audio","music"] as const).map(kind =>
          receipt.skippedGroups?.[kind]?.length ? <p key={kind}>{t[kind]} · <span data-wanjuan-i18n-skip>{receipt.skippedGroups[kind]!.join(" · ")}</span></p> : null)}
      </details>}
      {!!receipt.unsupported && <p>{t.unsupported.replace("{n}", String(receipt.unsupported))}</p>}
      {!!receipt.pending.length && <details><summary>{t.pending.replace("{n}", String(receipt.pending.length))}</summary>
        <p data-wanjuan-i18n-skip>{receipt.pending.join(" · ")}</p></details>}
      {!!receipt.added && <p>{t.usage}</p>}
      <div className="wj-model-connections-actions">
        {!!receipt.added && <button type="button" className="wanjuan-settings-save-button" onClick={onCanvas}>{t.canvas}</button>}
        <button type="button" className="wanjuan-settings-button" onClick={() => reset(true)}>{t.another}</button>
      </div>
    </div> : <form aria-busy={!!phase} autoComplete="off" onSubmit={e => {e.preventDefault(); void submit();}}>
      <p>{t.hint}</p>
      <div className="wj-quick-fields">
        <label>{t.address}<input ref={address} aria-label={t.address} required disabled={!!phase} placeholder="https://api.example.com/v1"
          inputMode="url" spellCheck={false} autoComplete="off" autoCapitalize="none" onChange={() => setError("")}/></label>
        <label>{t.key}<span><input ref={secret} aria-label={t.key} type={show ? "text":"password"} required disabled={!!phase}
          placeholder={t.placeholder} autoComplete="new-password" autoCapitalize="none" spellCheck={false} onChange={() => setError("")}/>
          <button aria-label={show ? t.hide:t.show} type="button" disabled={!!phase} onClick={() => setShow(!show)}>{show ? <EyeOff size={16}/> : <Eye size={16}/>}</button>
        </span></label>
      </div>
      {error && <p role="alert">{error}</p>}
      <div className="wj-model-connections-actions" aria-live="polite">
        <button type="submit" className="wanjuan-settings-save-button" disabled={!!phase}>{phase && <LoaderCircle className="animate-spin" size={15}/>}{phase ? t[phase] : t.connect}</button>
        {phase === "reading" && <button type="button" className="wanjuan-settings-button" onClick={() => {
          active.current?.abort(); active.current = null; setPhase("");
        }}>{t.cancel}</button>}
      </div>
    </form>)}
  </div>;
}
