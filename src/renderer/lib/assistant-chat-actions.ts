/** Intent routing is only entry into a review flow, never execution authority. */
const configurationListeners = new Set<() => void>();
export function subscribeAssistantConfiguration(listener: () => void) {
  configurationListeners.add(listener);
  return () => { configurationListeners.delete(listener); };
}
export function requestAssistantConfiguration() {
  configurationListeners.forEach(listener => listener());
}

export function assistantChatIntent(text:string):'configuration'|'canvas'|'diagnosis'|null {
  if (text.length>16000) return null;
  if(/排查|查错|查錯|错误查询|錯誤查詢|报错|報錯|出错|出錯|失败原因|失敗原因|(?:这次|這次|刚才|剛才|当前|目前|最近|最新).{0,12}(?:错误|錯誤|失败|失敗)|diagnos|troubleshoot|why.{0,30}fail|(?:this|last|latest|current).{0,16}(?:error|fail)/i.test(text))return 'diagnosis';
  const configure=/配置|設定|设置|接入|添加|新增|绑定|綁定|切换|切換|修复|修復|configure|set\s?up|connect|add|bind|switch|repair/i;
  if(configure.test(text)&&/api|接口|渠道|通道|服务商|服務商|provider|endpoint|protocol/i.test(text))return 'configuration';
  if(/创建|建立|新建|添加|新增|修改|改成|改为|改為|调整|調整|移动|移動|排列|排版|连接|連接|连线|連線|整理|更换|更換|删除|刪除|移除|断开|斷開|放大|缩小|縮小|create|add|edit|change|move|arrange|connect|layout|delete|remove|disconnect|resize/i.test(text)&&/画布|畫布|节点|節點|提示词|提示詞|连线|連線|canvas|node|prompt/i.test(text))return 'canvas';
  if(configure.test(text)&&/模型|生成服务|生成服務|model/i.test(text))return 'configuration';
  return null;
}
