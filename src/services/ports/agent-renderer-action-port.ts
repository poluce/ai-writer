import type { RendererAction, RendererActionResult } from '../../shared/agent-events'

/**
 * agent 事件监听器（仍留在 agent-store 的 transport 边界）与应用层 renderer 动作编排之间的端口。
 */
export type AgentRendererActionHandler = (
  action: RendererAction,
) => Promise<RendererActionResult | void>

let handler: AgentRendererActionHandler | null = null

export function registerAgentRendererActionHandler(next: AgentRendererActionHandler): () => void {
  handler = next
  return () => {
    if (handler === next) handler = null
  }
}

export function dispatchAgentRendererAction(action: RendererAction): Promise<RendererActionResult | void> {
  return handler ? handler(action) : Promise.resolve(undefined)
}
