import { describe, expect, it } from 'vitest'

import {
  patchGoogleSamplingPayload,
  patchOpenAIResponsesPayload,
  toPiSamplingParams,
} from '../../../../../electron/pi/pi-stream-options'

describe('toPiSamplingParams', () => {
  it('maps OpenAI reasoning effort and JSON response format', () => {
    expect(toPiSamplingParams({
      temperature: 0.7,
      maxTokens: 512,
      responseFormat: { type: 'json_object' },
      reasoning: { adapter: 'openai-reasoning-effort', reasoningEffort: 'medium' },
    })).toEqual({
      response_format: { type: 'json_object' },
      reasoning_effort: 'medium',
    })
  })

  it('maps DeepSeek V4 thinking on and off', () => {
    expect(toPiSamplingParams({
      temperature: 0.7,
      maxTokens: 512,
      reasoning: { adapter: 'deepseek-v4-thinking', thinking: 'disabled' },
    })).toEqual({ thinking: { type: 'disabled' } })
    expect(toPiSamplingParams({
      temperature: 0.7,
      maxTokens: 512,
      reasoning: { adapter: 'deepseek-v4-thinking', thinking: 'enabled', reasoningEffort: 'low' },
    })).toEqual({ thinking: { type: 'enabled' }, reasoning_effort: 'low' })
  })

  it('omits samplingParams when nothing extra is set', () => {
    expect(toPiSamplingParams({ temperature: 1, maxTokens: 256 })).toBeUndefined()
  })

  it('only maps Chat Completions fields when the channel uses the OpenAI-compatible protocol', () => {
    const params = {
      temperature: 0.7,
      maxTokens: 512,
      responseFormat: { type: 'json_object' as const },
      reasoning: { adapter: 'openai-reasoning-effort' as const, reasoningEffort: 'medium' as const },
    }
    expect(toPiSamplingParams(params, 'openai')).toEqual({
      response_format: { type: 'json_object' },
      reasoning_effort: 'medium',
    })
    expect(toPiSamplingParams(params, 'openai-responses')).toBeUndefined()
    expect(toPiSamplingParams(params, 'anthropic')).toBeUndefined()
    expect(toPiSamplingParams(params, 'gemini')).toBeUndefined()
  })
})

describe('patchOpenAIResponsesPayload', () => {
  it('writes Responses reasoning effort and JSON output format using native field names', () => {
    const payload = {
      model: 'gpt-5',
      input: [],
      reasoning: { effort: 'none', summary: 'auto' },
    }
    const patched = patchOpenAIResponsesPayload(payload, {
      temperature: 0.4,
      maxTokens: 4096,
      responseFormat: { type: 'json_object' },
      reasoning: { adapter: 'openai-reasoning-effort', reasoningEffort: 'high' },
    })

    expect(patched).toBe(payload)
    expect(payload).toEqual({
      model: 'gpt-5',
      input: [],
      reasoning: { effort: 'high', summary: 'auto' },
      text: { format: { type: 'json_object' } },
    })
    expect(payload).not.toHaveProperty('response_format')
    expect(payload).not.toHaveProperty('reasoning_effort')
  })

  it('does not translate reasoning directives that belong to another provider', () => {
    const payload = { model: 'gpt-5', input: [], text: { verbosity: 'low' } }
    patchOpenAIResponsesPayload(payload, {
      temperature: 0.4,
      maxTokens: 4096,
      reasoning: { adapter: 'deepseek-v4-thinking', thinking: 'enabled', reasoningEffort: 'high' },
    })

    expect(payload).toEqual({ model: 'gpt-5', input: [], text: { verbosity: 'low' } })
  })
})

describe('patchGoogleSamplingPayload', () => {
  it('writes temperature and an enabled thinking budget into the Google config', () => {
    const payload = {
      model: 'gemini-2.5-flash-lite',
      contents: [],
      config: { maxOutputTokens: 4096 },
    }
    const patched = patchGoogleSamplingPayload(payload, {
      temperature: 0.4,
      maxTokens: 4096,
      reasoning: { adapter: 'gemini-thinking-budget', thinkingBudget: 8192 },
    })

    expect(patched).toBe(payload)
    expect(payload.config).toEqual({
      maxOutputTokens: 4096,
      temperature: 0.4,
      thinkingConfig: { includeThoughts: true, thinkingBudget: 8192 },
    })
  })

  it('leaves thinking alone when the policy turns it off', () => {
    const payload = { model: 'gemini-2.5-flash-lite', contents: [], config: {} }
    patchGoogleSamplingPayload(payload, {
      temperature: undefined,
      maxTokens: 4096,
      reasoning: { adapter: 'gemini-thinking-budget', thinkingBudget: 0 },
    })
    expect(payload.config).toEqual({})
  })

  it('passes anything that is not a Google payload straight through', () => {
    const payload = { model: 'deepseek-chat', messages: [] }
    expect(patchGoogleSamplingPayload(payload, { temperature: 0.4, maxTokens: 512 })).toBe(payload)
    expect(patchGoogleSamplingPayload(undefined, { temperature: 0.4, maxTokens: 512 })).toBeUndefined()
  })

  // pi-ai 把“关闭思考”实现成 Gemini 3 Flash 的最低等级 MINIMAL，而 Google 接口上游
  // 直接返回 400："Thinking level MINIMAL is not supported for this model"。
  it('globally lifts deprecated MINIMAL thinking level to LOW across all Gemini models without regex', () => {
    for (const model of ['gemini-3.8-flash', 'gemini-3.8-flash-high', 'gemini-3.7-flash-low', 'gemini-3-flash', 'gemini-flash-latest']) {
      const payload = {
        model,
        contents: [],
        config: { thinkingConfig: { thinkingLevel: 'MINIMAL' } },
      }
      patchGoogleSamplingPayload(payload, { temperature: undefined, maxTokens: 4096 })
      expect(payload.config.thinkingConfig).toEqual({ thinkingLevel: 'LOW' })
    }
  })

  it('never touches a level the user picked explicitly', () => {
    const payload = {
      model: 'gemini-3.8-flash-high',
      contents: [],
      config: { thinkingConfig: { includeThoughts: true, thinkingLevel: 'HIGH' } },
    }
    patchGoogleSamplingPayload(payload, { temperature: undefined, maxTokens: 4096 })
    expect(payload.config.thinkingConfig).toEqual({ includeThoughts: true, thinkingLevel: 'HIGH' })
  })

})
