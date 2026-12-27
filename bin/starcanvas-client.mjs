export * from "./wanjuan-client.mjs";

import { randomUUID } from 'node:crypto';
import { starcanvasRequest } from './wanjuan-client.mjs';

export function projectRequest(action, params = {}) {
  const invalid = () => {throw Object.assign(Error('项目操作参数无效'),{code:'OPERATION_INVALID_REQUEST'});};
  const fields = action === 'list' ? [] : action === 'create' ? ['projectId','idempotencyKey','name']
    : action === 'open' ? ['projectId','idempotencyKey','targetId'] : invalid();
  if (!params || typeof params !== 'object' || Array.isArray(params) ||
      Object.keys(params).some(k=>!fields.includes(k)) ||
      fields.some(k=>typeof params[k]!=='string'||!params[k].trim())) invalid();
  if(action!=='list' && !/^[-A-Za-z0-9_:.[\]]{16,160}$/.test(params.idempotencyKey)) invalid();
  return starcanvasRequest('POST','/v1/operations',{
    operation:'projects.'+action, idempotencyKey:params.idempotencyKey ?? randomUUID(),
    ...(action==='list'?{}:{projectId:params.projectId}),
    arguments:action==='create'?{name:params.name}:action==='open'?{targetId:params.targetId}:{},
  });
}
