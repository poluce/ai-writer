import {
  clampThinkingLevel,
  getSupportedThinkingLevels,
  type Api,
  type Model,
  type ModelThinkingLevel,
} from '@earendil-works/pi-ai'

import type { ResolvedGenerationParameters } from '../llm/generation-parameter-policy'

/**
 * 委托 @earendil-works/pi-ai 原生 clampThinkingLevel 对思考等级进行安全收敛。
 */
export function clampModelThinkingLevel<TApi extends Api = Api>(
  model: Model<TApi>,
  level: ModelThinkingLevel,
): ModelThinkingLevel {
  return clampThinkingLevel(model, level)
}

export { getSupportedThinkingLevels }

/**
 * Map product generation parameters onto pi-ai `StreamOptions.samplingParams`.
 *
 * Only the OpenAI-compatible adapters merge `samplingParams` into the request
 * body (last, so they override the named fields); the Google adapter never
 * reads them — see `patchGoogleSamplingPayload` for that side.
 */
export function toPiSamplingParams(
  params: ResolvedGenerationParameters,
): Record<string, unknown> | undefined {
  const sampling: Record<string, unknown> = {}
  if (params.responseFormat) sampling.response_format = params.responseFormat
  if (params.reasoning?.adapter === 'openai-reasoning-effort') {
    sampling.reasoning_effort = params.reasoning.reasoningEffort
  } else if (params.reasoning?.adapter === 'deepseek-v4-thinking') {
    sampling.thinking = { type: params.reasoning.thinking }
    if (params.reasoning.thinking === 'enabled') {
      sampling.reasoning_effort = params.reasoning.reasoningEffort
    }
  } else if (params.reasoning?.adapter === 'gemini-thinking-budget') {
    sampling.thinkingConfig = { thinkingBudget: params.reasoning.thinkingBudget }
  }
  return Object.keys(sampling).length > 0 ? sampling : undefined
}

/**
 * Apply the resolved parameters to a Google adapter payload.
 *
 * pi-ai's Google adapter builds `{ model, contents, config }` and only honors
 * `StreamOptions.temperature`; `samplingParams` (and therefore the whole
 * Gemini reasoning directive) are dropped. The workflow/single-shot track
 * therefore patches the payload before sending. The pi-durable assistant
 * session no longer applies product-side temperature or thinking budgets and
 * relies on pi-durable/pi-ai defaults. Anything without a `config` object
 * (every other adapter) is returned as is.
 */
export function patchGoogleSamplingPayload(
  payload: unknown,
  params: ResolvedGenerationParameters,
): unknown {
  if (!payload || typeof payload !== 'object') return payload
  const request = payload as { model?: unknown; config?: unknown }
  if (!request.config || typeof request.config !== 'object') return payload
  const config = request.config as Record<string, unknown>
  if (params.temperature !== undefined) config.temperature = params.temperature
  const reasoning = params.reasoning
  if (
    reasoning?.adapter === 'gemini-thinking-budget'
    && reasoning.thinkingBudget > 0
  ) {
    config.thinkingConfig = {
      includeThoughts: true,
      thinkingBudget: reasoning.thinkingBudget,
    }
  }
  repairMinimalThinkingLevel(config)
  return payload
}

/**
 * 把 Google API 已废弃且上游报错的 MINIMAL 安全降级为 LOW。
 *
 * 彻底移除基于版本号的正则嗅探：只要 payload 携带了上游不接受的 MINIMAL，
 * 统一全局安全降级为 LOW。用户显式选取的等级（LOW/MEDIUM/HIGH）或预算不受影响。
 */
function repairMinimalThinkingLevel(config: Record<string, unknown>): void {
  const thinking = config.thinkingConfig
  if (!thinking || typeof thinking !== 'object') return
  const record = thinking as { thinkingLevel?: unknown }
  if (record.thinkingLevel !== 'MINIMAL') return
  config.thinkingConfig = { ...record, thinkingLevel: 'LOW' }
}
