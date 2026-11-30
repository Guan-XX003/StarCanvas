export const guideTopics=['start','canvas','relay','errors','assistant'] as const;
export type GuideTopic=typeof guideTopics[number];
const copy={
 'zh-CN':{
   help:'帮助', title:'使用指南', local:'本地指南 · 无需登录或联网', online:'打开原版在线手册', close:'关闭指南', chapter:'查看对应章节',
   start:['快速开始','在画布新建项目，从底栏添加文本、图片或视频节点。先在助手配置一个生成渠道，再在节点选择模型并生成。'],
   canvas:['画布与节点','拖动节点调整布局；从输出端口拖到目标节点的输入端口建立连接。节点完成后可直接查看结果；任务清单保留运行状态和本机错误。'],
   relay:['接入中转站与模型','在助手聊天里点「接入中转站」，填写 API 地址和 Key，提供 API 文档并扫描。预览时确认新增模型；导入后在节点选择「模型与渠道」。待补协议的模型不会自动启用。Key 要填安全输入框，不要发到聊天里。'],
   errors:['排查失败任务','在失败节点点「排查此错误」，或在任务清单选中对应失败记录点「排查」。助手先查本地记录；可安全修复时会先提供预览。重试需要另行确认，可能产生费用。'],
   assistant:['使用智能助手','点击机器人打开助手，可以问操作方法、配置 API、排查失败或提议修改画布。通用对话需要连接助手；本地指南和基本错误排查无需连接 DeepSeek。'],
 },
 'zh-TW':{
   help:'說明', title:'使用指南', local:'本機指南 · 無需登入或連線', online:'開啟原版線上手冊', close:'關閉指南', chapter:'查看對應章節',
   start:['快速開始','在畫布新增專案，從底部工具列加入文字、圖片或影片節點。先在助手設定一個生成渠道，再在節點選取模型並生成。'],
   canvas:['畫布與節點','拖曳節點調整版面；從輸出端口拖到目標節點的輸入端口建立連線。節點完成後可直接查看結果；任務清單保留執行狀態和本機錯誤。'],
   relay:['接入中轉站與模型','在助手聊天中點選「接入中轉站」，填寫 API 位址和金鑰，提供 API 文件並掃描。預覽時確認新增模型；匯入後在節點選取「模型與渠道」。待補協定的模型不會自動啟用。金鑰請填安全輸入框，不要傳送到聊天裡。'],
   errors:['排查失敗任務','在失敗節點點選「排查此錯誤」，或在任務清單選取對應失敗紀錄並點選「排查」。助手先查本機紀錄；可安全修復時先提供預覽。重試須另行確認，可能產生費用。'],
   assistant:['使用智慧助手','點選機器人開啟助手，可詢問操作方法、設定 API、排查失敗或建議修改畫布。通用對話需要連線；本機指南和基本錯誤排查不需要連接 DeepSeek。'],
 },
 'en-US':{
   help:'Help', title:'User guide', local:'Built-in guide · No sign-in or connection required', online:'Open original online manual', close:'Close guide', chapter:'Read this chapter',
   start:['Quick start','Create a project on the canvas and add a text, image, or video node from the bottom toolbar. Set up a generation service in the assistant, then choose a model and run the node.'],
   canvas:['Canvas and nodes','Drag nodes to arrange them, then connect an output port to an input port. View results on the node. The task list keeps run statuses and local error details.'],
   relay:['Connect a relay and import models','Choose Connect a relay in the assistant. Enter the API base URL and key, provide the API documentation, then scan and review before importing. Choose Model and relay on a node. Models without a verified request protocol are not enabled. Enter keys in the secure field, not in chat.'],
   errors:['Troubleshoot a failed task','Choose Troubleshoot this error on the failed node, or Troubleshoot on its task record. The assistant reads local data first and previews a repair when safe. Running the task again needs separate confirmation and may incur a charge.'],
   assistant:['Use the assistant','Open the robot to ask how to use the app, configure APIs, troubleshoot a task, or propose canvas changes. General chat needs a connection. The built-in guide and basic diagnosis do not require DeepSeek.'],
 },
};
export const guideCopy=(language:string)=>copy[language as keyof typeof copy]||copy['zh-CN'];
const listeners=new Set<(topic:GuideTopic)=>void>();
export function subscribeAppGuide(listener:(topic:GuideTopic)=>void){listeners.add(listener);return ()=>{listeners.delete(listener);};}
export function openAppGuide(topic:GuideTopic='start'){for(const listener of listeners)listener(topic);}

/** Explicit help questions only; imperative commands still use their usual review flows. */
export function matchGuideQuestion(text:string):GuideTopic|null{
  if(text.length>240||!(/^\s*(?:(?:请问|請問|请告诉我|請告訴我|please)\s*)?(?:怎么|怎麼|怎样|怎樣|如何|how (?:do i|can i|to)\b|where (?:is|can i)\b)/i.test(text)))return null;
  if(/(?:这次|這次|刚才|剛才|最近|这个|這個|当前|目前|最新|this|last|latest|current).{0,16}(?:错|錯|失败|失敗|error|fail)/i.test(text))return null;
  if(/中[转轉]站|relay|api.{0,10}(?:配置|設定|接入)|(?:配置|設定|接入).{0,10}api|configure.{0,10}api/i.test(text))return 'relay';
  if(/排查|查錯|查错|错误|錯誤|fail|troubleshoot|error/i.test(text))return 'errors';
  if(/助手|assistant/i.test(text))return 'assistant';
  if(/画布|畫布|节点|節點|canvas|node/i.test(text))return 'canvas';
  if(/开始|開始|手[册冊]|指南|start|manual|guide/i.test(text))return 'start';
  return null;
}
