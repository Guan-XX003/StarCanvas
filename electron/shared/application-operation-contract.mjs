import {applicationOperation,ApplicationOperationError} from './application-operation-policy.mjs';
import {parseApplicationGeneration} from './application-generation-contract.mjs';
import {parseApplicationLocalArguments} from './application-local-contract.mjs';
import {applicationTaskIdentifier} from './application-task-data.mjs';
import {parseApplicationMediaImport,applicationReferenceId} from './application-media-contract.mjs';
export {APPLICATION_OPERATION_RESULT_CODES,applicationOperationErrorCode} from '../../bin/application-operation-protocol.mjs';
const libraryOps=['library.list','library.favorite','library.rename','projects.backup','projects.backups','projects.restore'];
const implemented=new Set([...libraryOps,'app.status','app.preferences.read','app.preferences.set','app.navigate','models.list','tasks.list','tasks.get','tasks.cancel','media.export','media.import','media.reference.release','projects.list','projects.create','projects.open','canvas.read','canvas.read.release','canvas.plan.release','canvas.plan.preview','canvas.media.place','canvas.plan.apply','canvas.plan.undo','canvas.plan.generate','canvas.generation.preflight','generation.image','generation.video','generation.tianji']);
export const applicationOperationActor=owner=>typeof owner==='string'&&/^[-A-Za-z0-9_:.[\]]{1,160}$/.test(owner)?'internal:'+owner:(()=>{throw new ApplicationOperationError('OPERATION_INVALID_AUTHORITY');})();
export const isApplicationOperationActor=actor=>actor==='external'||typeof actor==='string'&&/^internal:[-A-Za-z0-9_:.[\]]{1,160}$/.test(actor);
const fail=code=>{throw new ApplicationOperationError(code);};
const record=value=>!!value&&typeof value==='object'&&!Array.isArray(value)&&[Object.prototype,null].includes(Object.getPrototypeOf(value));
function exact(value,keys){if(!record(value)||Object.keys(value).some(key=>!keys.includes(key)))fail('OPERATION_INVALID_REQUEST');}
function token(value,max=160){if(typeof value!=='string'||!value||value.length>max||!/^[-A-Za-z0-9_:.[\]]+$/.test(value))fail('OPERATION_INVALID_REQUEST');return value;}
function json(value,depth=0){
 if(depth>30)fail('OPERATION_INVALID_REQUEST');
 if(value===null||typeof value==='boolean'||typeof value==='string'||typeof value==='number'&&Number.isFinite(value))return;
 if(Array.isArray(value)){for(const item of value)json(item,depth+1);return;}
 if(!record(value)||Object.keys(value).some(k=>['__proto__','constructor','prototype'].includes(k)))fail('OPERATION_INVALID_REQUEST');
 for(const item of Object.values(value))json(item,depth+1);
}
export function parseApplicationOperationRequest(input){
 exact(input,['operation','projectId','arguments','idempotencyKey']);
 if(!implemented.has(input.operation))fail('OPERATION_UNSUPPORTED');
 const operation=applicationOperation(input.operation).id,key=token(input.idempotencyKey),projectId=input.projectId===undefined||input.projectId===''?'':token(input.projectId,512);
 if(key.length<16)fail('OPERATION_INVALID_REQUEST');
 if((libraryOps.includes(operation)||operation.startsWith('canvas.')||operation.startsWith('generation.')||operation.startsWith('media.')||['tasks.cancel','app.preferences.set','app.navigate','projects.create','projects.open'].includes(operation))&&!projectId)fail('OPERATION_INVALID_REQUEST');
 const a=input.arguments??{};let args={};
 if(operation.startsWith('app.preferences.')||operation==='app.navigate')args=parseApplicationLocalArguments(operation,a);
 else if(operation==='library.list'){
  exact(a,['kind','favoritesOnly','offset','includeNames']);
  if(a.kind!==undefined&&!['image','video','audio','text'].includes(a.kind)||
    [a.favoritesOnly,a.includeNames].some(v=>v!==undefined&&typeof v!=='boolean')||
    a.offset!==undefined&&(!Number.isSafeInteger(a.offset)||a.offset<0||a.offset>100000))fail('OPERATION_INVALID_REQUEST');
  args={...a};
 }else if(operation==='library.favorite'){
  exact(a,['resourceId','favorite']);if(typeof a.favorite!=='boolean')fail('OPERATION_INVALID_REQUEST');
  args={resourceId:token(a.resourceId),favorite:a.favorite};
 }else if(['projects.create','projects.restore','library.rename'].includes(operation)){
  exact(a,operation==='projects.create'?['name']:['name',operation==='projects.restore'?'backupId':'resourceId']);
  if(typeof a.name!=='string'||!a.name.trim()||a.name.length>80||/[\u0000-\u001f\u007f-\u009f\u2028-\u202e\u2066-\u2069]/.test(a.name))fail('OPERATION_INVALID_REQUEST');
  args={name:a.name.trim(),...(operation==='projects.restore'?{backupId:token(a.backupId)}:operation==='library.rename'?{resourceId:token(a.resourceId)}:{})};
 }else if(operation==='projects.open'){
  exact(a,['targetId']);args={targetId:token(a.targetId,512)};
 }
 else if(operation==='media.import')args=parseApplicationMediaImport(a);
 else if(operation==='media.reference.release'){exact(a,['referenceId']);args={referenceId:applicationReferenceId(a.referenceId)};}
 else if(operation.startsWith('generation.'))args=parseApplicationGeneration(operation,a);
 else if(operation==='canvas.read'){
  exact(a,['scope','includeContent']);if(a.scope!==undefined&&!['selected','structure'].includes(a.scope)||a.includeContent!==undefined&&typeof a.includeContent!=='boolean')fail('OPERATION_INVALID_REQUEST');
  args={scope:a.scope||'selected',includeContent:a.includeContent===true};
 }else if(operation==='canvas.media.place'){
  exact(a,['ticketId','references','position']);exact(a.position,['x','y']);
  if(!Array.isArray(a.references)||a.references.length!==1||![a.position.x,a.position.y].every(n=>Number.isFinite(n)&&Math.abs(n)<=100000))fail('OPERATION_INVALID_REQUEST');
  args={ticketId:token(a.ticketId),references:[applicationReferenceId(a.references[0])],position:{...a.position}};
 }else if(operation==='canvas.plan.preview'){
  exact(a,['ticketId','proposal']);if(!record(a.proposal))fail('OPERATION_INVALID_REQUEST');json(a.proposal);args={ticketId:token(a.ticketId),proposal:structuredClone(a.proposal)};
 }else if(operation==='canvas.read.release'){
  exact(a,['ticketId']);args={ticketId:token(a.ticketId)};
 }else if(operation==='canvas.plan.generate'){
  exact(a,['planId','nodeId']);args={planId:token(a.planId),nodeId:token(a.nodeId,512)};
 }else if(['canvas.plan.apply','canvas.plan.undo','canvas.plan.release','canvas.generation.preflight'].includes(operation)){
  exact(a,['planId']);args={planId:token(a.planId)};
 }else if(['tasks.list','tasks.get'].includes(operation)){
  exact(a,operation==='tasks.get'?['id','includeDiagnostics']:['includeDiagnostics']);if(a.includeDiagnostics!==undefined&&typeof a.includeDiagnostics!=='boolean')fail('OPERATION_INVALID_REQUEST');
  args={...(operation==='tasks.get'?{id:applicationTaskIdentifier(a.id)}:{}),includeDiagnostics:a.includeDiagnostics===true};
 }else if(['tasks.cancel','media.export'].includes(operation)){
  exact(a,['id']);args={id:applicationTaskIdentifier(a.id)};
 }else exact(a,[]);
 const result={operation,projectId,arguments:args,idempotencyKey:key};
 if(new TextEncoder().encode(JSON.stringify(result)).byteLength>256*1024)fail('OPERATION_REQUEST_LIMIT');
 return result;
}
export function applicationOperationNeedsApproval(request){return applicationOperation(request.operation).permission!=='read'||request.operation==='canvas.read'&&request.arguments.includeContent===true;}
export function applicationOperationRequiresSelection(operation){return libraryOps.includes(operation)||['canvas.media.place','canvas.plan.apply','canvas.plan.undo','canvas.plan.generate','tasks.cancel','media.export','media.import','app.preferences.set','app.navigate','projects.create','projects.open'].includes(operation)||operation.startsWith('generation.');}
