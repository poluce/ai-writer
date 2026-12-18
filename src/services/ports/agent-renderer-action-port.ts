import type { RendererAction, RendererActionResult } from '../../shared/agent-events'
import { getRendererServices } from './renderer-services'

export type { AgentRendererActionHandler } from './renderer-services'

/**
 * agent-store 事件监听器把 renderer action 交给组合根安装的应用层编排。
 * 缺少组合根时异步拒绝，由监听器回复明确失败而不是假装成功。
 */
export async function dispatchAgentRendererAction(
  action: RendererAction,
): Promise<RendererActionResult | void> {
  return getRendererServices().agentRendererActionHandler(action)
}
