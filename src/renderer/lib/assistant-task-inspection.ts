/** In-memory, local-only handoff: never publish the task record or its content. */
import type {NodeFailureRef} from './assistant-node-diagnosis';
type InspectionListener = (id:string)=>void;
const listeners = new Set<InspectionListener>();
const diagnosisListeners=new Set<()=>void>();
const nodeFailureListeners=new Set<(request:NodeFailureRef)=>boolean|void>();
export function subscribeAssistantNodeFailure(listener:(request:NodeFailureRef)=>boolean|void){nodeFailureListeners.add(listener);return()=>{nodeFailureListeners.delete(listener);};}
export function requestAssistantNodeFailure(request:NodeFailureRef){let delivered=false;for(const listener of nodeFailureListeners){try{if(listener(request)!==false)delivered=true;}catch{/* No raw error in logs. */}}return delivered;}
export function subscribeAssistantDiagnosis(listener:()=>void){diagnosisListeners.add(listener);return()=>{diagnosisListeners.delete(listener);};}
export function requestAssistantDiagnosis(){let delivered=false;for(const listener of diagnosisListeners){try{listener();delivered=true;}catch{}}return delivered;}

export function subscribeAssistantTaskInspection(listener:InspectionListener) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function requestAssistantTaskInspection(id:unknown):boolean {
  if (typeof id !== "string" || !id.trim() || id.length > 1024 || !listeners.size) return false;
  let delivered = false;
  for (const listener of listeners) {
    try { listener(id); delivered = true; } catch { /* No task data in logs. */ }
  }
  return delivered;
}
