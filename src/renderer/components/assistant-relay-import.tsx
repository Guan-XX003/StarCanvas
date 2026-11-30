import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import {fetchAssistantDocumentation} from '../lib/assistant-doc-reader';
import {relayCapabilities} from '../lib/relay-catalog';

const copy={
  'zh-CN':['接入中转站','渠道地址','安全输入 API Key','使用已存渠道','API 文档链接','选择本地 API 文档','同意将公开链接发送给文档转读服务','同意让助手分析脱敏的协议片段（可能产生助手调用费用）','扫描并预览','扫描中…','确认导入','撤销本次导入','取消','目录模型','新增','已有','协议变更（保留旧配置）','未出现在新目录（不会删除）','待补协议','协议冲突','已配置，未实测生成','仅来自文档；目录完整性和 Key 权限未核实','未保存任何配置','扫描未完成或凭据无效。没有导入，请核对地址、文档或 Key。','配置已变化，请重新扫描。','配置已恢复。','查看明细','新渠道'],
  'zh-TW':['接入中轉站','渠道位址','安全輸入 API 金鑰','使用已儲存渠道','API 文件連結','選擇本機 API 文件','同意將公開連結傳送給文件轉讀服務','同意讓助手分析已遮蔽敏感資料的協定片段（可能產生助手呼叫費用）','掃描並預覽','掃描中…','確認匯入','撤銷本次匯入','取消','目錄模型','新增','已有','協定變更（保留舊設定）','未出現在新目錄（不會刪除）','待補協定','協定衝突','已設定，未實測產生','僅來自文件；未驗證目錄完整性和金鑰權限','未儲存任何設定','掃描未完成或憑據無效。未匯入，請核對位址、文件或金鑰。','設定已變更，請重新掃描。','已還原設定。','查看明細','新渠道'],
  'en-US':['Connect a relay','API base URL','Secure API key input','Use a saved connection','API documentation URL','Choose local API documentation','Allow the public URL to be sent to the document reader','Allow assistant analysis of redacted protocol excerpts (assistant usage may be charged)','Scan and preview','Scanning…','Confirm import','Undo import','Cancel','Catalog models','New','Existing','Protocol changed (old route retained)','Not in updated catalog (not deleted)','Protocol needed','Conflicting protocols','Configured; generation not tested','From documentation only; completeness and key permission are unverified','No settings were saved','Scan incomplete or authorization failed. Nothing was imported. Check the URL, document or key.','Settings changed. Scan again.','Configuration restored.','Review details','New connection'],
};
export const relayLabels={
 'zh-CN':['文本','文生图','图生图','文生视频','图生视频','语音合成','转写','音乐','使用原模型配置','此渠道不可用，请重新选择'],
 'zh-TW':['文字','文生圖','圖生圖','文生影片','圖生影片','語音合成','轉寫','音樂','使用原模型設定','此渠道無法使用，請重新選擇'],
 'en-US':['Text','Text to image','Image to image','Text to video','Image to video','Speech','Transcription','Music','Use existing model settings','This connection is unavailable. Select another route.'],
};
export function relayLabel(language:string,capability:string){return (relayLabels[language]||relayLabels['zh-CN'])[relayCapabilities.indexOf(capability as any)]||capability;}

export function AssistantRelayImport({owner,client,session,project,language,enabled,onClose}:{owner:any;client:any;session:string;project:string;language:string;enabled:boolean;onClose:()=>void}){
  const t=copy[language]||copy['zh-CN'];
  const [base,setBase]=useState(''),[channel,setChannel]=useState(''),[docs,setDocs]=useState(''),[local,setLocal]=useState<File|null>(null),[consent,setConsent]=useState(false),[analysis,setAnalysis]=useState(false);
  const [review,setReview]=useState<any>(null),[phase,setPhase]=useState('form'),[error,setError]=useState('');
  const key=useRef<HTMLInputElement>(null),lifetime=useRef<{controller?:AbortController;ticket?:string;busy?:boolean}>({});
  const heading=useRef<HTMLHeadingElement>(null),confirmation=useRef<HTMLButtonElement>(null);
  const selection=client.operationScope(session)?.selectionVersion;
  const current=useRef({session,project,selection,enabled});
  useLayoutEffect(()=>{current.current={session,project,selection,enabled};});
  useEffect(()=>{
    if(phase==='form'||phase==='review')
      (confirmation.current||heading.current)?.scrollIntoView({block:'nearest',inline:'nearest'});
  },[phase]);
  useEffect(()=>()=>{lifetime.current.controller?.abort();if(lifetime.current.ticket)owner.discard(lifetime.current.ticket);},[owner]);
  let channels:any[]=[];try{channels=(owner.channels()||[]).filter((c:any)=>c.hasKey);}catch{}
  const fence=()=>{
    const scope=client.operationScope(session),live=current.current;
    return live.enabled&&live.session===session&&live.project===project&&scope?.selected&&scope.selectionVersion===selection;
  };
  async function scan(event:React.FormEvent){
    event.preventDefault();if(!fence()||lifetime.current.busy)return;
    if(!local&&docs&&!consent)return;
    const secret=key.current?.value||'';
    if(key.current)key.current.value='';
    const controller=new AbortController();
    lifetime.current={controller,busy:true};setPhase('scan');setError('');
    const valid=()=>!controller.signal.aborted&&fence();
    try{
      if(local&&local.size>2*1024*1024)throw Error('RELAY_DOC_TOO_LARGE');
      const document=local?await local.text():docs?await fetchAssistantDocumentation(docs):'';
      if(!valid())return;
      const result=await owner.prepareRelayImport({base,key:secret,channelId:channel||undefined,document,analyze:analysis,signal:controller.signal,isCurrent:valid});
      if(!valid()){if(result.id)owner.discard(result.id);return;}
      lifetime.current.ticket=result.id;setReview(result);setPhase('review');
    }catch(e){if(valid()){setPhase('form');setError(e?.code==='ASSISTANT_CONFIGURATION_STALE'?t[24]:t[23]);}}
    finally{lifetime.current.busy=false;}
  }
  async function save(undo:boolean){
    if(!review?.id||!fence()||lifetime.current.busy)return;
    lifetime.current.busy=true;setError('');setPhase('saving');
    try{await (undo?owner.undo(review.id,fence):owner.apply(review.id,fence));if(fence())setPhase(undo?'undone':'applied');}
    catch(e){if(fence()){owner.discard(review.id);setReview(null);setPhase('form');setError(e?.code==='ASSISTANT_CONFIGURATION_STALE'?t[24]:t[23]);}}
    finally{lifetime.current.busy=false;}
  }
  const summary=review?.relay;
  return <section className="wj-assistant-plan-panel wj-assistant-chat-configuration wj-relay-import" aria-label={t[0]} data-relay-import-phase={phase}>
    <h3 ref={heading}>{t[0]}</h3>
    {phase==='form'&&<form onSubmit={scan}>
      <label>{t[3]}<select aria-label={t[3]} value={channel} onChange={event=>{setChannel(event.target.value);if(key.current)key.current.value='';}}>
        <option value="">{t[27]}</option>{channels.map(c=><option key={c.id} value={c.id}>{c.name||c.id}</option>)}</select></label>
      {!channel&&<><label>{t[1]}<input aria-label={t[1]} type="url" required value={base} onChange={event=>setBase(event.target.value)}/></label>
      <label>{t[2]}<input aria-label={t[2]} ref={key} required type="password" autoComplete="off" maxLength={4096}/></label></>}
      {!local&&<label>{t[4]}<input aria-label={t[4]} type="url" value={docs} onChange={event=>{setDocs(event.target.value);setConsent(false);}}/></label>}
      <label>{t[5]}<input aria-label={t[5]} accept=".json,.yaml,.yml,.txt,.md" type="file" onChange={event=>setLocal(event.target.files?.[0]||null)}/></label>
      {!!docs&&!local&&<label className="wj-assistant-config-consent"><input type="checkbox" checked={consent} onChange={event=>setConsent(event.target.checked)}/>{t[6]}</label>}
      {(!!docs||!!local)&&<label className="wj-assistant-config-consent"><input type="checkbox" checked={analysis} onChange={event=>setAnalysis(event.target.checked)}/>{t[7]}</label>}
      <button className="wj-assistant-primary" disabled={!enabled||!!docs&&!local&&!consent}>{t[8]}</button>
    </form>}
    {phase==='scan'&&<p role="status">{t[9]}</p>}
    {summary&&<>
      {summary.status!=='catalog'&&<p>{t[21]}</p>}
      <p aria-live="polite">{t[13]} {summary.models} · {t[14]} {summary.added} · {t[15]} {summary.unchanged}</p>
      <p>{summary.changed>0&&<>{t[16]} {summary.changed} · </>}{summary.missing>0&&<>{t[17]} {summary.missing} · </>}{t[18]} {summary.pending.length} · {t[19]} {summary.conflicts}</p>
      {phase==='review'&&<>{review.id?<button ref={confirmation} type="button" className="wj-assistant-primary" disabled={!enabled} onClick={()=>void save(false)}>{t[10]}</button>:<p>{t[22]}</p>}</>}
      <details><summary>{t[26]}</summary>{relayCapabilities.map(capability=>{
        const rows=summary.routes.filter((row:any)=>row.capability===capability);
        return rows.length?<details key={capability}><summary>{relayLabel(language,capability)} · {rows.length}</summary><ul>{rows.map((row:any)=><li key={row.model} data-wanjuan-i18n-skip>{row.model}</li>)}</ul></details>:null;
      })}{summary.pending.length>0&&<details><summary>{t[18]}</summary><ul>{summary.pending.map((model:string)=><li key={model} data-wanjuan-i18n-skip>{model}</li>)}</ul></details>}</details>
      {[[t[16],summary.changedRoutes],[t[17],summary.missingRoutes]].map(([title,rows])=>rows?.length?<details key={title}><summary>{title}</summary>
        <ul>{rows.map((row:any)=><li key={row.capability+':'+row.model} data-wanjuan-i18n-skip>{row.model} · {relayLabel(language,row.capability)}</li>)}</ul></details>:null)}
      {phase==='applied'&&<><p role="status">{t[20]}</p><button type="button" className="wj-assistant-secondary" disabled={!enabled} onClick={()=>void save(true)}>{t[11]}</button></>}
    </>}
    {phase==='undone'&&<p role="status">{t[25]}</p>}
    {error&&<p role="alert">{error}</p>}
    {phase!=='saving'&&<button type="button" className="wj-assistant-secondary" onClick={onClose}>{t[12]}</button>}
  </section>;
}
