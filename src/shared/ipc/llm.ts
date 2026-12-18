/**
 * llm 领域 IPC 频道/类型契约。
 *
 * 由 src/shared/ipc-channels.ts 聚合导出，保持 channel 名、参数与返回值类型不变。
 */
import type { LLMFinishReason, LLMRequest, ModelProfile, TokenUsage } from '../domain-data'
import type { CreativeStrategy } from '../reasoning-types'

export interface DiscoveredModel {
  /** Provider-owned model identifier exactly as returned by the list API. */
  id: string
  /** Provider-owned display name, falling back to the identifier. */
  name: string
  /** Value that can be saved in ModelProfile.modelName. */
  value: string
}

export type ModelDiscoveryErrorCode =
  | 'auth'
  | 'unsupported'
  | 'network'
  | 'invalid_response'
  | 'empty'

export type ModelDiscoveryResult =
  | { success: true; models: DiscoveredModel[] }
  | { success: false; errorCode: ModelDiscoveryErrorCode }

export type ModelDiscoveryRequest = Pick<
  ModelProfile,
  'provider' | 'protocol' | 'baseUrl' | 'apiKey'
>

export interface LLMChannels {
  'llm:generate-stream': {
    args: [requestId: string, request: LLMRequest]
    return: { requestId: string; started: boolean; error?: string }
  }
  'llm:cancel': {
    args: [requestId: string]
    return: { success: boolean }
  }
  'llm:list-models': {
    args: []
    return: ModelProfile[]
  }
  'llm:discover-models': {
    /** Discovery uses the current settings form without persisting it first. */
    args: [request: ModelDiscoveryRequest]
    return: ModelDiscoveryResult
  }
  'llm:save-model': {
    args: [model: ModelProfile]
    return: { success: boolean }
  }
  'llm:delete-model': {
    args: [modelId: string]
    return: {
      success: boolean
      error?: string
      defaultModelId?: string | null
      defaultEmbeddingModelId?: string | null
    }
  }
  'llm:set-default-model': {
    args: [modelId: string | null]
    return: { success: boolean; error?: string }
  }
  'llm:get-default-model': {
    args: []
    return: string | null
  }
  'llm:set-default-embedding-model': {
    args: [modelId: string | null]
    return: { success: boolean; error?: string }
  }
  'llm:get-default-embedding-model': {
    args: []
    return: string | null
  }
  'llm:test-connection': {
    args: [model: ModelProfile, creativeStrategy?: CreativeStrategy]
    return: { success: boolean; error?: string }
  }
}

export interface LLMStreamEvents {
  'llm:stream-done': {
    requestId: string
    fullText: string
    artifact?: Record<string, unknown>
    usage?: TokenUsage
    /** Main-process-normalized completion state. Missing provider values become `unknown`. */
    finishReason: LLMFinishReason
  }
  'llm:stream-error': { requestId: string; error: string }
}
