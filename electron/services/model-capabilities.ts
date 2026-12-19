import { getBuiltinModel, getBuiltinProviders } from '@earendil-works/pi-ai/providers/all'

import type { ModelCapabilities } from '../../src/shared/provider-presets'

/**
 * Query @earendil-works/pi-ai built-in model registry to resolve real capabilities
 * for models that may not be in the static local BUILTIN_PRESETS dictionary.
 */
export function resolvePiAiModelCapabilities(
  modelName: string,
  provider?: string,
): ModelCapabilities | undefined {
  const trimmed = modelName.trim()
  if (!trimmed) return undefined

  const queryModel = getBuiltinModel as (
    prov: string,
    id: string,
  ) => { contextWindow?: number; maxTokens?: number; reasoning?: boolean } | undefined

  // 1. Direct provider match if provider exists in Pi-AI
  let piModel = provider ? queryModel(provider, trimmed) : undefined

  // 2. Search all Pi-AI providers
  if (!piModel) {
    for (const p of getBuiltinProviders()) {
      const candidate = queryModel(p, trimmed)
      if (candidate) {
        piModel = candidate
        break
      }
    }
  }

  // 3. Search case-insensitive
  if (!piModel) {
    const lower = trimmed.toLowerCase()
    for (const p of getBuiltinProviders()) {
      const candidate = queryModel(p, lower)
      if (candidate) {
        piModel = candidate
        break
      }
    }
  }

  // 4. Match stripped prefix (e.g. openrouter/model or provider/model)
  if (!piModel && trimmed.includes('/')) {
    const slug = trimmed.split('/').pop()!
    for (const p of getBuiltinProviders()) {
      const candidate = queryModel(p, slug)
      if (candidate) {
        piModel = candidate
        break
      }
    }
  }

  if (!piModel) return undefined

  return {
    contextWindowTokens: piModel.contextWindow ?? null,
    maxOutputTokens: piModel.maxTokens ?? 4096,
    reasoning: piModel.reasoning ?? false,
    structuredOutput: true,
    usage: true,
    toolCalling: true,
  }
}
