import type { FileWriteCommitState, ProjectSessionContext } from './ipc-channels'
import type { ToolArtifact } from './agent-artifacts'
import type { AssistantThinkingLevel } from './agent-runtime'
import type { AssistantType } from './agent-conversation-archive'

/** Renderer tool-call card. Richer than the main-process PiToolCallInfo stream. */
export interface ToolCallInfo {
  id: string
  toolName: string
  arguments: Record<string, unknown>
  status: 'pending' | 'running' | 'completed' | 'failed' | 'result_unknown' | 'waiting_confirm'
  result?: string
  /** Pi 工具返回的结构化 details（产物卡片等渲染派生用）。 */
  details?: unknown
  error?: string
  commitState?: FileWriteCommitState
  source?: string
  projectSession?: ProjectSessionContext | null
}

export interface ConfigImpactBlueprintProposal {
  readonly name: 'propose_chapter_blueprint'
  readonly arguments: Record<string, unknown>
}

export type AgentMode = 'planning' | 'fast'

export interface AgentMessage {
  id: string
  role: 'user' | 'assistant' | 'system'
  content: string
  createdAt: number
  streaming?: boolean
  toolCalls?: ToolCallInfo[]
  artifacts?: ToolArtifact[]
}

export interface AgentConversation {
  id: string
  title: string
  messages: AgentMessage[]
  createdAt: number
  updatedAt: number
  mode: AgentMode
  modelId: string | null
  thinkingLevel: AssistantThinkingLevel | null
  assistantType?: AssistantType
}
