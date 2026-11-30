import {useEffect,useRef,useState} from 'react';
import {ExternalLink} from 'lucide-react';
import {guideCopy,guideTopics,subscribeAppGuide,type GuideTopic} from '../lib/app-guide';

const originalManual='https://kcn07wr6x9xu.feishu.cn/docx/JcmqdxcI9oSt9yxEatscvioEnHn';

export function AppGuide({language}:{language:string}){
  const [topic,setTopic]=useState<GuideTopic>('start');
  const dialog=useRef<HTMLDialogElement>(null);
  const opener=useRef<HTMLElement|null>(null);
  const t=guideCopy(language),[heading,body]=t[topic];
  useEffect(()=>subscribeAppGuide(next=>{
    const entry=dialog.current;
    if(!entry?.isConnected)return;
    setTopic(next);
    if(!entry.open){
      opener.current=entry.ownerDocument.activeElement as HTMLElement|null;
      entry.showModal();
    }
  }),[]);
  return <dialog ref={dialog} className="wj-app-guide" aria-labelledby="wj-guide-title" data-wanjuan-i18n-skip onClose={()=>opener.current?.focus()}>
    <header>
      <div><h2 id="wj-guide-title">{t.title}</h2><p>{t.local}</p></div>
      <button type="button" className="wj-assistant-secondary" onClick={()=>dialog.current?.close()}>{t.close}</button>
    </header>
    <nav aria-label={t.title}>{guideTopics.map(id=><button type="button" className="wj-assistant-secondary" key={id} aria-pressed={topic===id} onClick={()=>setTopic(id)}>{t[id][0]}</button>)}</nav>
    <section aria-live="polite" data-guide-topic={topic}><h3>{heading}</h3><p>{body}</p></section>
    <a href={originalManual} target="_blank" rel="noopener noreferrer" onClick={event=>{
      if(window.wanjuanDesktop?.openExternal){event.preventDefault();void window.wanjuanDesktop.openExternal(originalManual).catch(()=>{});}
    }}><ExternalLink size={14} aria-hidden="true"/>{t.online}</a>
  </dialog>;
}
