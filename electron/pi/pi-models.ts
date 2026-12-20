import {
  createModels,
  createProvider,
  type Model,
  type Models,
} from '@earendil-works/pi-ai'
import { googleGenerativeAIApi } from '@earendil-works/pi-ai/api/google-generative-ai.lazy'
import { openAICompletionsApi } from '@earendil-works/pi-ai/api/openai-completions.lazy'
import { openAIResponsesApi } from '@earendil-works/pi-ai/api/openai-responses.lazy'
import { anthropicMessagesApi } from '@earendil-works/pi-ai/api/anthropic-messages.lazy'

import type { ModelProfile } from '../../src/shared/ipc-channels'
import { assertGenerationModelSupportsTools } from '../../src/shared/tool-calling-gate'

export function resolveGeminiBaseUrl(baseUrl: string): string {
  const trimmed = baseUrl.replace(/\/+$/, '')
  if (/\/v\d+[a-z]*$/i.test(trimmed)) return trimmed
  return `${trimmed}/v1beta`
}

/**
 * Anthropic SDK 会在 baseURL 后追加 /v1/messages；用户填写带 /v1 的地址时
 * 去掉尾部版本路径，避免请求变成 /v1/v1/messages。
 */
export function resolveAnthropicBaseUrl(baseUrl: string): string {
  return baseUrl.trim().replace(/\/+$/u, '').replace(/\/v1$/iu, '')
}

/** Zeroed cost table — the app keeps its own `llm_calls` accounting. */
const ZERO_COST = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }

/**
 * The pi-ai chat APIs this app streams through. Kept as a union instead of
 * `Model<string>` so a runtime can only be built for an API the app supports.
 */
export type PiChatApi =
  | 'google-generative-ai'
  | 'openai-completions'
  | 'openai-responses'
  | 'anthropic-messages'

export type PiChatModel =
  | Model<'google-generative-ai'>
  | Model<'openai-completions'>
  | Model<'openai-responses'>
  | Model<'anthropic-messages'>

export interface PiModelRuntime {
  /** Provider collection holding exactly the one runtime model. */
  models: Models
  /** The pi-ai model object the app streams through. */
  model: PiChatModel
}

/**
 * Map one persisted `ModelProfile` to a pi-ai `Models` collection.
 *
 * P0 findings baked in:
 * - Gemini: the Google adapter clears `@google/genai` `apiVersion` whenever
 *   `model.baseUrl` is set, so the base URL must already end in `/v1beta`.
 * - OpenAI-compatible and OpenAI Responses: straight passthrough of the profile
 *   base URL. The stored URL is the API base (for official OpenAI it includes
 *   `/v1`), and each adapter appends its own endpoint path.
 * - Anthropic Messages: the SDK appends `/v1/messages`, so a trailing `/v1`
 *   on the stored base URL is removed before handing it to the adapter.
 *
 * The API key is supplied through the provider's `apiKey.resolve()` so the
 * renderer never touches it; the profile stays the sole key source.
 *
 */
export function createPiModels(profile: ModelProfile): PiModelRuntime {
  assertGenerationModelSupportsTools(profile)
  const protocol = (() => {
    switch (profile.protocol) {
      case 'gemini':
        return {
          api: 'google-generative-ai' as const,
          baseUrl: resolveGeminiBaseUrl(profile.baseUrl),
          streams: googleGenerativeAIApi(),
        }
      case 'anthropic':
        return {
          api: 'anthropic-messages' as const,
          baseUrl: resolveAnthropicBaseUrl(profile.baseUrl),
          streams: anthropicMessagesApi(),
        }
      case 'openai-responses':
        return {
          api: 'openai-responses' as const,
          baseUrl: profile.baseUrl,
          streams: openAIResponsesApi(),
        }
      case 'openai':
      default:
        return {
          api: 'openai-completions' as const,
          baseUrl: profile.baseUrl,
          streams: openAICompletionsApi(),
        }
    }
  })()

  const piModel: PiChatModel = {
    id: profile.modelName,
    name: profile.modelName,
    api: protocol.api,
    provider: profile.provider,
    baseUrl: protocol.baseUrl,
    reasoning: profile.capabilities?.reasoning ?? false,
    input: ['text'],
    cost: ZERO_COST,
    contextWindow: profile.capabilities?.contextWindowTokens ?? 1_000_000,
    maxTokens: profile.capabilities?.maxOutputTokens ?? profile.maxTokens,
  }

  const provider = createProvider({
    id: profile.provider,
    baseUrl: protocol.baseUrl,
    auth: {
      apiKey: {
        name: `${profile.provider} API key`,
        resolve: async () => ({ auth: { apiKey: profile.apiKey } }),
      },
    },
    models: [piModel],
    api: protocol.streams,
  })

  const models = createModels()
  models.setProvider(provider)
  return { models, model: piModel }
}
