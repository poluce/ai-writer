/**
 * agent 领域 IPC 频道/类型契约。
 *
 * 由 src/shared/ipc-channels.ts 聚合导出，保持 channel 名、参数与返回值类型不变。
 */
import type { AgentPromptHistoryTurn, AssistantType } from '../agent-conversation-archive'
import type { AgentEditorSnapshot, PiAgentEvent, RendererAction, RendererActionResult } from '../agent-events'
import type { AssistantPromptBlockView } from '../agent-prompt'
import type { AssistantThinkingLevel } from '../agent-runtime'
import type { AgentSkillCatalogEntry } from '../agent-skills'
import type { AgentTurnRefusalCode } from '../agent-turn-refusal'

export interface AgentChannels {
  'agent:prompt': {
    args: [
      conversationId: string,
      input: string,
      modelId?: string,
      editorSnapshot?: AgentEditorSnapshot,
      history?: AgentPromptHistoryTurn[],
      skills?: AgentSkillCatalogEntry[],
      /** 会话级思考等级；缺省表示不指定（Pi 默认的 off）。 */
      thinkingLevel?: AssistantThinkingLevel,
      /** 执行模式：'plan'（审查/计划）| 'writing'（全自动写作） */
      executionMode?: 'plan' | 'writing',
      /** 助手类型：'general'（通用写作助手）| 'architect'（架构助手）| 'blueprint'（章节蓝图助手）| 'review'（审稿助手） */
      assistantType?: AssistantType,
    ]
    /** `code` 只在主进程主动拒绝这一轮时给出（见 shared/agent-turn-refusal）。 */
    return: { success: boolean; error?: string; code?: AgentTurnRefusalCode }
  }
  'agent:confirm': {
    args: [conversationId: string, toolCallId: string, confirmed: boolean]
    return: { success: boolean }
  }
  'agent:abort': {
    args: [conversationId: string]
    return: { success: boolean }
  }
  /** 当前回合仍在进行时，把作者的新要求作为引导插入，不中止工具调用。 */
  'agent:steer': {
    args: [conversationId: string, input: string]
    return: { success: boolean; error?: string }
  }
  'agent:discard-session': {
    args: [conversationId: string]
    return: { success: boolean }
  }
  /** 原生会话列表：由主进程直接从底层 .jsonl 扫描还原 */
  'agent:list-conversations': {
    args: []
    return: {
      success: boolean
      conversations: import('../agent-conversation-archive').PersistedAgentConversation[]
      activeConversationId: string | null
      error?: string
    }
  }
  /** 原生会话重命名：直接固化到 session.setName */
  'agent:rename-conversation': {
    args: [conversationId: string, title: string]
    return: { success: boolean; error?: string }
  }
  'agent:system-prompt': {
    args: [skills?: AgentSkillCatalogEntry[], assistantType?: AssistantType]
    return: {
      success: boolean
      prompt?: string
      /** 按块拆解，供设置页的最终提示词预览。 */
      blocks?: AssistantPromptBlockView[]
      error?: string
    }
  }
  'agent:renderer-action-result': {
    args: [requestId: string, result: RendererActionResult]
    return: { success: boolean }
  }
}

export interface AgentStreamEvents {
  'agent:event': { conversationId: string; event: PiAgentEvent }
  'agent:renderer-action': { action: RendererAction; requestId?: string }
  'agent:conversations-updated': { conversationId?: string }
}
