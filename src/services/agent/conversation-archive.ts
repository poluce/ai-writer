import type { AgentConversationArchive } from '../../shared/agent-conversation-archive'
import { logFailure } from '../../shared/fail-log'
import { agentListConversations } from '../clients/agent-client'



/**
 * 唯一的真实数据源由主进程 durable 会话存储掌管（`.vela/agent-durable/`）。
 * 前端不再维护双轨写盘逻辑、防抖定时器或本地 agent-conversations.json 镜像。
 */

export async function loadProjectAgentConversations(): Promise<AgentConversationArchive> {
  try {
    const result = await agentListConversations()
    return {
      version: 1,
      activeConversationId: result.activeConversationId ?? null,
      conversations: result.conversations || [],
    }
  } catch (error) {
    logFailure('Agent', 'failed to load project conversations from native store', error)
    return { version: 1, activeConversationId: null, conversations: [] }
  }
}
