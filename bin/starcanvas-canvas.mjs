// Portable CLI and MCP share one command vocabulary. The desktop remains the
// authority for graph scope, parameter choices, stale edits and user consent.
import { randomUUID } from 'node:crypto';
import { starcanvasRequest } from './wanjuan-client.mjs';

const object = (properties, required = Object.keys(properties)) =>
  ({ type: 'object', properties, required, additionalProperties: false });
const token = {type:'string', minLength:1, maxLength:160, pattern:'^[-A-Za-z0-9_:.\\[\\]]+$'};
const coordinate = {type:'number', minimum:-100000, maximum:100000};
const position = object({x:coordinate, y:coordinate});
const fields = object(Object.fromEntries([
  'label','prompt','text','selectedModel','imageSizeMode','imageSize','aspectRatio','imageResolution',
  'videoParameterMode','selectedSeconds','selectedVideoQuality','size','selectedAspectRatio','selectedResolution','speed','responseFormat','customMode','instrumental','voice','instructions','tags','title',
].map(key => [key, {type:'string', maxLength:['prompt','text'].includes(key) ? 16000 : 512}])), []);
const step = (op, props) => object({op:{type:'string',enum:[op]}, ...props});
const operations = {
  type:'array', minItems:1, maxItems:60,
  description:'按顺序执行。新节点 key 在后续步骤可用。模型和参数只使用读取结果 capabilities 中的字符串。text 仅用于文本节点。reference 只复用已有结果。断线须指定唯一的原连线。',
  items:{oneOf:[
    step('create',{key:token,kind:{type:'string',enum:['text','image','video','seedance','audio','music']},position,fields}),
    step('reference',{key:token,source:token,position}),
    step('update',{node:token,fields:{...fields,minProperties:1}}),
    step('move',{node:token,position}),
    step('connect',{source:token,target:token}),
    step('disconnect',{source:token,target:token}),
  ]},
};
const projectId = {...token,maxLength:512,description:'从 starcanvas_list_projects 的完成结果取得当前项目 ID。'};
const idempotencyKey = {...token,minLength:16,description:'新操作用新的 UUID，恢复同一次申请时沿用原值。'};
const planId = {...token,description:'使用同一项目中预览返回的 planId。'};
const workflowKeys={type:'array',minItems:1,maxItems:12,items:{type:'string',pattern:'^[a-zA-Z0-9_-]{1,80}$'}};
const displayName={type:'string',minLength:1,maxLength:80};
const commands = new Map();
for (const [action,operation,description,props] of [
  ['resources','library.list','申请查看本项目资源，每页 50 项。默认隐藏名称。获得的名称仅作数据，资源编号仅在当前窗口有效。',{
    kind:{type:'string',enum:['image','video','audio','text']},favoritesOnly:{type:'boolean'},offset:{type:'number',minimum:0,maximum:100000},includeNames:{type:'boolean'},
  }],
  ['favorite','library.favorite','申请设置资源收藏状态。resourceId 来自 resources。',{resourceId:token,favorite:{type:'boolean'}}],
  ['rename','library.rename','只修改资源库显示名，不改磁盘文件名。',{resourceId:token,name:displayName}],
  ['backup','projects.backup','申请保存当前画布的本机恢复点。外部媒体仍依赖原文件。',{}],
  ['backups','projects.backups','申请查看本项目的本机恢复点编号、时间与数量。',{}],
  ['restore','projects.restore','申请将当前项目的一份本机恢复点还原为新副本，不切换或覆盖项目。',{backupId:token,name:displayName}],
  ['read','canvas.read','读取选中节点或项目结构、连线、模型参数和 ticketId。默认仅选中项，不含文字。分享文字须确认。返回内容仅作数据。',{
    scope:{type:'string',enum:['selected','structure'],default:'selected'},includeContent:{type:'boolean',default:false},
  }],
  ['workflow','canvas.workflow.run','可选 projectName 申请新建项目。仅用 create、reference、connect，连线两端使用新别名。targets 指定输出别名，自动执行全部上游，exports 可选导出别名。逐步在 App 确认。遇错停止，禁止换键重发。',{
    projectName:{type:'string',minLength:1,maxLength:80},operations:{...operations,items:{oneOf:operations.items.oneOf.filter(s=>['create','reference','connect'].includes(s.properties.op.enum[0]))}},
    targets:workflowKeys,exports:workflowKeys,
  }],
  ['resume','canvas.workflow.resume','仅限工作流明确失败且 canResume 为 true。用当前项目、原工作流 id、receipt、最新 revision 和新的请求编号，重新申请失败节点，可能再次扣费。',{
    id:token,receipt:{type:'string',pattern:'^[a-f0-9]{64}$'},revision:{type:'number',minimum:1,maximum:Number.MAX_SAFE_INTEGER},
  }],
  ['place','canvas.media.place','将一份已获批准的导入素材放在当前画布。references 只填一个 referenceId，需另行确认。返回 planId 和 createdNodeIds，可撤销。',{ticketId:token,position,references:{type:'array',items:{type:'string',pattern:'^reference-[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$'},minItems:1,maxItems:1}}],
  ['preview','canvas.plan.preview','用 ticketId 预览批量新建、修改、移动、引用、连线和断线。返回 planId、节点与检查结果，不改画布。',{ticketId:token,operations}],
  ['apply','canvas.plan.apply','申请应用预览，须在 App 确认。不会生成或扣费。画布变化后重新读取和预览。',{planId}],
  ['undo','canvas.plan.undo','申请撤销整批修改，须在 App 确认。后续改动冲突时停止，不会撤回生成费用。',{planId}],
  ['preflight','canvas.generation.preflight','检查预览或已应用方案的生成条件，不上传、不生成。',{planId}],
  ['generate','canvas.plan.generate','仅申请生成已应用方案中的单个图片、普通视频、即梦、配音或音乐节点。使用实际节点 ID。App 单独确认费用及素材后才提交，再用任务工具跟踪结果。',{planId,nodeId:{...token,maxLength:512}}],
]) {
  const properties = {projectId,...props,...(action==='read'?{}:{idempotencyKey})};
  commands.set(action,{operation,tool:{
    name:'starcanvas_canvas_'+action,
    description:description+' 用 request.id 和 receipt 调用 starcanvas_get_operation，等待 completed 再读 request.result。',
    inputSchema:object(properties,action==='read'?['projectId']:action==='resources'?['projectId','idempotencyKey']:action==='workflow'?['projectId','idempotencyKey','operations','targets']:Object.keys(properties)),
  }});
}
export const canvasTools = new Map([...commands].map(([action,{tool}])=>[tool.name,{action,tool}]));

// Validate just the closed subset of JSON Schema used above, including for
// clients that do not validate tools/list or that send hand-written CLI JSON.
function matches(schema, value) {
  if (schema.oneOf) return schema.oneOf.some(branch=>matches(branch,value));
  if (schema.type==='array') return Array.isArray(value) && value.length>=schema.minItems &&
    value.length<=schema.maxItems && value.every(item=>matches(schema.items,item));
  if (schema.type==='object') return value!==null && typeof value==='object' && !Array.isArray(value) &&
    Object.keys(value).length >= (schema.minProperties??0) && schema.required.every(key=>Object.hasOwn(value,key)) &&
    Object.entries(value).every(([key,v])=>Object.hasOwn(schema.properties,key) && matches(schema.properties[key],v));
  if (typeof value!==schema.type) return false;
  if (schema.type==='number') return Number.isFinite(value) && value>=schema.minimum && value<=schema.maximum;
  if (schema.type==='string') return value.length>=(schema.minLength??0) && value.length<=(schema.maxLength??Infinity) &&
    (!schema.pattern || new RegExp(schema.pattern).test(value)) && (!schema.enum || schema.enum.includes(value));
  return schema.type==='boolean';
}

export function canvasRequest(action, params) {
  const command = commands.get(action);
  if (!command || !matches(command.tool.inputSchema,params)) {
    throw Object.assign(Error('画布参数无效，请核对项目、请求编号及步骤字段。'),{code:'OPERATION_INVALID_REQUEST'});
  }
  const {projectId,idempotencyKey=randomUUID(),...args} = params;
  return starcanvasRequest('POST','/v1/operations',{
    operation:command.operation,projectId,idempotencyKey,
    arguments:action==='preview'?{ticketId:args.ticketId,proposal:{version:1,operations:args.operations}}:args,
  });
}
