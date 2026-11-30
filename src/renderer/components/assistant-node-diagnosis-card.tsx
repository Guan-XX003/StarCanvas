import {useRef} from 'react';
import {Wrench,X} from 'lucide-react';
import {nodeDiagnosisCopy} from '../lib/assistant-node-diagnosis-copy';
import type {useAssistantNodeDiagnosis} from '../hooks/useAssistantNodeDiagnosis';

export function AssistantNodeDiagnosisCard({flow,language}:{flow:ReturnType<typeof useAssistantNodeDiagnosis>;language:string}){
  const keyRef=useRef<HTMLInputElement>(null),c=nodeDiagnosisCopy(language),s=flow.state;
  if(!s)return null;
  const m=s.meta,repair=s.repair,isBusy=['saving','undoing','retrying'].includes(s.phase),isReview=s.phase==='review',retry=s.phase==='retry';
  const fromTask=s.request?.source==='task';
  const saved=s.phase==='applied'||retry&&s.returnPhase==='applied';
  function preview(event:React.FormEvent){event.preventDefault();const field=keyRef.current,value=field?.value||'';if(field)field.value='';flow.preview(value);}
  return <section className="wj-assistant-card wj-node-diagnosis" aria-label={c.title} data-node-diagnosis-phase={s.phase}>
    <header><h3><Wrench size={15} aria-hidden="true"/>{c.title}</h3>{!isReview&&!retry&&<button type="button" className="wj-assistant-secondary" aria-label={c.close} disabled={isBusy} onClick={flow.cancel}><X size={15}/></button>}</header>
    {!m?<p>{fromTask?(language==='en-US'?'This exact failed record could not be verified. No changes were made.':language==='zh-TW'?'無法核對這筆失敗紀錄，未修改任何設定。':'无法核对这条失败记录，未修改任何配置。'):c.missing}</p>:<>
      <dl data-wanjuan-i18n-skip>
        <div><dt>{c.project}</dt><dd>{m.project||'—'}</dd></div>
        <div><dt>{c.node}</dt><dd>{m.node||'—'}</dd></div>
        <div><dt>{c.task}</dt><dd data-diagnosis-task>{m.task||'—'}</dd></div>
        <div><dt>{c.model}</dt><dd>{m.model||'—'}</dd></div>
        <div><dt>{c.channel}</dt><dd>{m.channelName||m.channel||'—'}</dd></div>
      </dl>
      <div><strong>{c.confirmed}</strong><p>{m.localProblem?c.local[m.localProblem]:m.status==='401'?c.auth:m.status!=='unknown'?`${c.http} ${m.status}.`:c.unknown}</p>
        {m.currentMissingKey&&m.localProblem!=='missing_key'&&<p>{c.missingKey}</p>}{m.currentBindingMissing&&m.localProblem!=='missing_channel'&&<p>{c.missingBinding}</p>}</div>
      {m.status==='401'&&<div><strong>{c.possible}</strong><p>{c.authPossible}</p></div>}
      <div><strong>{c.check}</strong><p>{c.route[m.route]} {!m.localProblem&&m.status!=='401'&&c.verify}</p></div>
      {fromTask?<p role="status">{language==='en-US'?'Read-only task record. Open the failed node for any available repair.':language==='zh-TW'?'這是唯讀任務紀錄。如需修復，請從失敗節點開啟排查。':'这是只读任务记录。如需修复，请从失败节点打开排查。'}</p>:(s.localOnly||s.projectMismatch)&&<p role="status">{c.session}</p>}
      {repair&&['diagnosed','review','saving'].includes(s.phase)&&<div className="wj-node-diagnosis-repair">
        <strong>{repair.kind==='key'?c.keyField:c.channel}: {repair.kind==='binding'?`${repair.previousChannel} → ${repair.channel}`:repair.channel}</strong>
        <p>{repair.kind==='key'?c.keyReason:c.bindReason}</p><p>{repair.kind==='key'?c.keyImpact:c.bindImpact}</p>
        {s.phase==='diagnosed'&&flow.editable&&<form onSubmit={preview}>
          {repair.kind==='key'&&<input ref={keyRef} type="password" autoComplete="off" aria-label={c.keyField} placeholder={c.keyField} required maxLength={4096} spellCheck={false}/>}
          <button className="wj-assistant-secondary" type="submit">{c.preview}</button>
        </form>}
        {isReview&&<div className="wj-node-diagnosis-actions"><button type="button" className="wj-assistant-primary" disabled={!flow.editable} onClick={()=>void flow.commit()}>{c.save}</button><button type="button" className="wj-assistant-secondary" onClick={flow.cancel}>{c.cancel}</button></div>}
      </div>}
      {saved&&<p role="status">{c.saved}</p>}
      {s.phase==='undone'&&<p role="status">{c.undone}</p>}
      {s.phase==='applied'&&<button type="button" className="wj-assistant-secondary" disabled={!flow.editable} onClick={()=>void flow.commit(true)}>{c.undo}</button>}
      {retry&&<div className="wj-node-diagnosis-repair"><strong>{c.task}: {m.task||'—'}</strong><p>{c.retryCost}</p><div className="wj-node-diagnosis-actions">
        <button type="button" className="wj-assistant-primary" disabled={!flow.editable} onClick={flow.confirmRetry}>{c.retryConfirm}</button>
        <button type="button" className="wj-assistant-secondary" onClick={flow.cancel}>{c.cancel}</button>
      </div></div>}
      {!fromTask&&!s.retried&&['diagnosed','applied','undone'].includes(s.phase)&&<button type="button" className="wj-assistant-secondary" disabled={!flow.editable} onClick={flow.reviewRetry}>{c.retry}</button>}
    </>}
    {!!s.error&&<p role={s.error==='retrySent'?'status':'alert'}>{c[s.error]}</p>}
  </section>;
}
