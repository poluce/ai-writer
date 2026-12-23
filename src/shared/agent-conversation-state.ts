import type { ToolCallInfo } from './agent-ui-types'
import type { ToolArtifact } from './agent-artifacts'
import type { CreationTaskKey } from './ipc-channels'
import {
  assistantTypeFromConversationId,
  type AssistantType,
  type PersistedAgentConversation,
} from './agent-conversation-archive'
import type { AgentConversation } from './agent-ui-types'

export type ActiveConversationField =
  | 'activeConversationId'
  | 'activeArchitectConversationId'
  | 'activeBlueprintConversationId'
  | 'activeWriterConversationId'
  | 'activeReviewConversationId'

export type HistoryVisibleField =
  | 'showHistory'
  | 'showArchitectHistory'
  | 'showBlueprintHistory'
  | 'showWriterHistory'
  | 'showReviewHistory'

export const ACTIVE_CONVERSATION_FIELD: Record<AssistantType, ActiveConversationField> = {
  general: 'activeConversationId',
  architect: 'activeArchitectConversationId',
  blueprint: 'activeBlueprintConversationId',
  writer: 'activeWriterConversationId',
  review: 'activeReviewConversationId',
}

export const HISTORY_VISIBLE_FIELD: Record<AssistantType, HistoryVisibleField> = {
  general: 'showHistory',
  architect: 'showArchitectHistory',
  blueprint: 'showBlueprintHistory',
  writer: 'showWriterHistory',
  review: 'showReviewHistory',
}

export const DEFAULT_CONVERSATION_TITLES: Record<AssistantType, readonly [string, string]> = {
  general: ['新对话', 'New conversation'],
  architect: ['新架构推演', 'New architecture discussion'],
  blueprint: ['新章节蓝图推演', 'New chapter blueprint'],
  writer: ['新写作会话', 'New writing session'],
  review: ['审稿对话', 'New review'],
}

export function assistantTaskKey(type: AssistantType): CreationTaskKey {
  if (type === 'review') return 'review'
  if (type === 'writer') return 'drafting'
  if (type === 'architect' || type === 'blueprint') return 'planning'
  return 'assistant'
}

export function activeConversationPatch(
  type: AssistantType,
  conversationId: string | null,
): Partial<Record<ActiveConversationField, string | null> & Record<HistoryVisibleField, boolean>> {
  switch (type) {
    case 'architect':
      return { activeArchitectConversationId: conversationId, showArchitectHistory: false }
    case 'blueprint':
      return { activeBlueprintConversationId: conversationId, showBlueprintHistory: false }
    case 'writer':
      return { activeWriterConversationId: conversationId, showWriterHistory: false }
    case 'review':
      return { activeReviewConversationId: conversationId, showReviewHistory: false }
    case 'general':
      return { activeConversationId: conversationId, showHistory: false }
  }
}

export function historyVisiblePatch(
  type: AssistantType,
  show: boolean,
): Partial<Record<HistoryVisibleField, boolean>> {
  switch (type) {
    case 'architect':
      return { showArchitectHistory: show }
    case 'blueprint':
      return { showBlueprintHistory: show }
    case 'writer':
      return { showWriterHistory: show }
    case 'review':
      return { showReviewHistory: show }
    case 'general':
      return { showHistory: show }
  }
}

export const genId = () => crypto.randomUUID()

export function fromPersistedConversation(
  conversation: PersistedAgentConversation,
): AgentConversation {
  return {
    id: conversation.id,
    title: conversation.title,
    createdAt: conversation.createdAt,
    updatedAt: conversation.updatedAt,
    mode: conversation.mode,
    modelId: conversation.modelId,
    thinkingLevel: conversation.thinkingLevel ?? null,
    assistantType: conversation.assistantType ?? assistantTypeFromConversationId(conversation.id),
    messages: conversation.messages.map(message => ({
      id: message.id,
      role: message.role,
      content: message.content,
      createdAt: message.createdAt,
      toolCalls: Array.isArray(message.toolCalls) ? message.toolCalls as ToolCallInfo[] : undefined,
      artifacts: Array.isArray(message.artifacts) ? message.artifacts as ToolArtifact[] : undefined,
    })),
  }
}

export const generateTitle = (content: string): string => {
  const cleaned = content.replace(/\s+/g, ' ').trim()
  return cleaned.length > 24 ? cleaned.slice(0, 24) + '…' : cleaned
}
