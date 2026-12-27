import {memo,useMemo,useSyncExternalStore,type ComponentType} from 'react';
import {useReactFlow} from '@xyflow/react';
import {listRelaySelections,relaySelectionKey,resolveRelaySelection,type RelayCapability} from '../lib/relay-catalog';
import {videoNodeMismatch} from '../lib/video-model-routing';
import {relayLabel,relayLabels} from './assistant-relay-import';
import {readRelayVerification,subscribeRelayVerification,relayVerificationKey} from '../lib/relay-verification';

const subscribe=(fn:()=>void)=>(globalThis as any).wanjuanI18nRuntime?.subscribe(fn)||(()=>{});
const language=()=>(globalThis as any).wanjuanI18nRuntime?.getLanguage()||'zh-CN';
const groups={
  textNode:['text'],promptNode:['image'],videoNode:['video'],seedanceNode:['video'],musicNode:['music'],ttsMusicNode:['audio'],audioNode:['audio'],
} as const;
const speech:RelayCapability[]=['speech'],transcription:RelayCapability[]=['transcription'];
const RelayNodeSelect=memo(function RelayNodeSelect({nodeId,type,data}:{nodeId:string;type:keyof typeof groups;data:any}){
  const locale=useSyncExternalStore(subscribe,language),t=relayLabels[locale]||relayLabels['zh-CN'];
  const {updateNodeData}=useReactFlow();
  const capability=type==='ttsMusicNode'||type==='audioNode'&&(data.audioMode==='tts'||data.mode==='ttsSpeech')?speech:type==='audioNode'?transcription:undefined;
  const entries=useMemo(()=>listRelaySelections(data.apiConfigs,[...groups[type]],capability).filter(entry=>!videoNodeMismatch(type,entry.value.model)),[data.apiConfigs,type,capability]);
  const verified=useSyncExternalStore(subscribeRelayVerification,readRelayVerification);
  if(type==='seedanceNode'&&data.seedanceMode==='tianji')return null;
  if(!entries.length&&!data.relaySelection)return null;
  const label=locale==='en-US'?'Model and relay':locale==='zh-TW'?'模型與渠道':'模型与渠道';
  const selected=data.relaySelection?relaySelectionKey(data.relaySelection):'';
  const resolved=selected?resolveRelaySelection(data.relaySelection,data.apiConfigs||[],data.modelProtocolRegistry||{},[...groups[type]]):null;
  const unavailable=!!selected&&(!entries.some(item=>relaySelectionKey(item.value)===selected)||!resolved);
  const screened=resolved&&verified.has(relayVerificationKey(data.relaySelection,resolved.route.protocol));
  return <div className="wj-relay-node nodrag nopan" onPointerDown={event=>event.stopPropagation()}>
    <select aria-label={label} title={label} disabled={!!data.loading} value={unavailable?'unavailable':selected} onChange={event=>{
      const item=entries.find(entry=>relaySelectionKey(entry.value)===event.target.value);
      updateNodeData(nodeId,{relaySelection:item?.value});
    }}>
      <option value="">{t[8]}</option>
      {unavailable&&<option value="unavailable">{t[9]}</option>}
      {entries.map(item=><option key={relaySelectionKey(item.value)} value={relaySelectionKey(item.value)} data-wanjuan-i18n-skip>
        {item.value.model} · {item.channel} · {relayLabel(locale,item.value.capability)}
      </option>)}
    </select>
    {unavailable&&<span role="status">{t[9]}</span>}
    {!!resolved&&!unavailable&&<span data-relay-generation-verified={screened?'true':'false'}>
      {locale==='en-US'?(screened?'Successful generation recorded':'Configured; generation not tested'):locale==='zh-TW'?(screened?'已有成功產生紀錄':'已設定，未實測產生'):(screened?'已有成功生成记录':'已配置，未实测生成')}
    </span>}
  </div>;
});
export function withRelayNodeSelect(Node:ComponentType<any>,type:keyof typeof groups){
  return function RelayAwareNode(props:any){return <><RelayNodeSelect nodeId={props.id} type={type} data={props.data||{}}/><Node {...props}/></>;};
}
