import {useLayoutEffect,useRef} from 'react';
import {createAssistantConfigurationOwner} from '../lib/assistant-configuration';
import {getAccountState} from '../lib/account';

function configurationEditable() {
  const enterprise = getAccountState().enterprise;
  return !(enterprise?.connected === true && enterprise.mode !== 'host');
}

/** The existing app settings writer is the only persistence owner. The same
 * snapshots/bindings are used by built-ins, global presets and Config Butler. */
export function useAssistantConfigurationOwner(writer:any,setters:Record<string,(v:any)=>void>,available:boolean){
  const latest=useRef({writer,setters,available});
  useLayoutEffect(()=>{latest.current={writer,setters,available};});
  const owner=useRef<ReturnType<typeof createAssistantConfigurationOwner>>(null);
  if(!owner.current)owner.current=createAssistantConfigurationOwner(()=>{
    if(!latest.current.available || !configurationEditable())throw Object.assign(new Error('ASSISTANT_CONFIGURATION_UNAVAILABLE'),{code:'ASSISTANT_CONFIGURATION_UNAVAILABLE'});
    return latest.current.writer.configurationSnapshot();
  },(expected,patch,isCurrent)=>latest.current.writer.commitConfigurationPatch(expected,patch,()=>configurationEditable() && isCurrent(),values=>{
    for(const [key,value] of Object.entries(values))latest.current.setters[key]?.(value);
  }),()=>latest.current.writer.configurationRevision?.());
  return owner.current;
}
