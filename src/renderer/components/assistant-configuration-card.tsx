import {assistantConfigurationCopy} from '../lib/assistant-configuration-copy';
import type {useAssistantConfigurationChat} from '../hooks/useAssistantConfigurationChat';
export function AssistantConfigurationCard({flow,language}:{flow:ReturnType<typeof useAssistantConfigurationChat>;language:string}){
  const c=assistantConfigurationCopy(language),s=flow.state;
  const host=(value:string)=>{try{return new URL(value).hostname;}catch{return '';}};
  if(!flow.active)return null;
  return <section className="wj-assistant-plan-panel wj-assistant-chat-configuration" data-assistant-configuration={s.phase} data-wanjuan-i18n-skip aria-label={c.title}>
    <strong>{s.phase==='review'?c.review:c.title}</strong>
    {s.phase==='collect'&&<>
      <p className="wj-assistant-hint">{c.hint}</p>
      {s.draft.url&&<p className="wj-assistant-config-address">{s.draft.url}</p>}
      <label className="wj-assistant-field">{c.channel}<select aria-label={c.channel} value={flow.channelId} onChange={e=>flow.chooseChannel(e.target.value)}><option value="">{c.fresh}</option>{flow.channels.filter((x:any)=>x.hasKey&&host(x.url)).map((x:any)=><option key={x.id} value={x.id}>{x.name} · {host(x.url)}</option>)}</select></label>
      {!flow.channelId&&<label className="wj-assistant-field">{c.key}<input aria-label={c.key} type="password" autoComplete="off" spellCheck={false} maxLength={4096} name="assistant-local-provider-credential" onChange={e=>flow.setKey(e.target.value)}/>{s.keyEntered&&<small>{c.keyHint}</small>}</label>}
      {s.draft.docs&&<label className="wj-assistant-config-consent"><input type="checkbox" checked={!!s.docsAllowed} onChange={e=>flow.setDocsConsent(e.target.checked)}/><span>{c.docs}</span></label>}
      {!!s.draft.models.length&&<ul>{s.draft.models.map((m:any)=><li key={`${m.category}:${m.modelName}`}>{m.modelName} · {m.category}</li>)}</ul>}
      <button type="button" className="wj-assistant-primary" onClick={()=>void flow.review()}>{c.analyze}</button>
    </>}
    {s.phase==='review'&&<>
      <p className="wj-assistant-config-address">{s.review.url}</p>
      <ul>{s.review.models.map((m:any)=><li key={`${m.category}:${m.modelName}`}><strong>{m.modelName}</strong><span>{m.protocol} · {m.submitPath}{m.pollPath?` → ${m.pollPath}`:''}</span><small>{m.replacesBinding?c.replaces:c.newBinding}</small></li>)}</ul>
      <details><summary>{c.details}</summary><pre>{JSON.stringify(s.draft.models,null,2)}</pre></details>
      <button type="button" className="wj-assistant-primary" onClick={()=>void flow.commit()}>{c.confirm}</button>
    </>}
    {flow.working&&<p role="status" className="wj-assistant-hint">{c.working}</p>}
    {s.phase==='applied'&&<><p role="status">{c.saved}</p><button type="button" className="wj-assistant-secondary" onClick={()=>void flow.commit(true)}>{c.undo}</button></>}
    {s.phase==='undone'&&<p role="status">{c.undone}</p>}
    {s.error&&<p role="alert" className="wj-assistant-error">{s.error}</p>}
    <p className="wj-assistant-hint">{c.privacy}</p>
    <button type="button" className="wj-assistant-text-button" disabled={flow.working||s.phase==='uncertain'} onClick={flow.reset}>{c.cancel}</button>
  </section>;
}
