import {applicationTaskStatus} from '../../../electron/shared/application-task-data.mjs';
import {relaySelectionKey,validRelayModel,relayCapabilities,type RelayRoute,type RelaySelection} from './relay-catalog';

const listenerSet=new Set<()=>void>();
let verified=new Set<string>();
export function relayRunReceipt(value:null|undefined|{config:{id:string};route:RelayRoute}){
  if(!value)return {};
  const {config,route}=value;
  return {assistantRelaySelection:{channelId:config.id,model:route.model,capability:route.capability},assistantRelayProtocolId:route.protocol};
}
export function relayVerificationKey(selection:RelaySelection,protocolId:string){
  return JSON.stringify([relaySelectionKey(selection),protocolId]);
}
export function readRelayVerification(){return verified;}
export function subscribeRelayVerification(listener:()=>void){listenerSet.add(listener);return ()=>{listenerSet.delete(listener);};}
/** Derived only from the existing task ledger. A successful historical run
 * is not a guarantee of current balance, credentials, or availability. */
export function publishRelayVerification(records:any[]){
  const eligible=new Set<string>();
  for(const task of records||[]){
    const s=task?.assistantRelaySelection,id=task?.assistantRelayProtocolId;
    if(applicationTaskStatus(task)==='completed'&&s&&typeof s.channelId==='string'&&validRelayModel(s.model)&&relayCapabilities.includes(s.capability)&&typeof id==='string'&&id.length<=256){
      eligible.add(relayVerificationKey(s,id));
    }
  }
  if(eligible.size===verified.size&&[...eligible].every(key=>verified.has(key)))return;
  verified=eligible;
  for(const listener of listenerSet)listener();
}
