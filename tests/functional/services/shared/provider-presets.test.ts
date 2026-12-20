import { describe, expect, it } from 'vitest'

import {
  createProviderCatalog,
  resolveModelProfileReasoningMapping,
} from '../../../../src/shared/provider-presets'

describe('provider catalog', () => {
  it('publishes the official OpenAI API base including /v1 and the Anthropic Messages preset', () => {
    const catalog = createProviderCatalog()
    expect(catalog.find((preset) => preset.provider === 'openai')).toMatchObject({
      baseUrl: 'https://api.openai.com/v1',
      protocol: 'openai',
    })
    const anthropic = catalog.find((preset) => preset.provider === 'anthropic')
    expect(anthropic).toMatchObject({
      displayName: 'Anthropic',
      baseUrl: 'https://api.anthropic.com',
      protocol: 'anthropic',
    })
    expect(anthropic?.models).toContainEqual(expect.objectContaining({
      name: 'claude-sonnet-5-5',
      maxTokens: 128_000,
      capabilities: expect.objectContaining({
        reasoning: true,
        toolCalling: true,
      }),
    }))
  })

  it('exposes xAI Grok through its documented OpenAI-compatible preset', () => {
    const xai = createProviderCatalog().find((preset) => preset.provider === 'xai')

    expect(xai).toMatchObject({
      provider: 'xai',
      displayName: 'xAI(Grok)',
      baseUrl: 'https://api.x.ai/v1',
      protocol: 'openai',
    })
    expect(xai?.models).toContainEqual(expect.objectContaining({
      name: 'grok-4.5',
      maxTokens: 8192,
      capabilities: {
        contextWindowTokens: 500_000,
        maxOutputTokens: 8192,
        reasoning: true,
        structuredOutput: true,
        usage: true,
        toolCalling: true,
      },
      reasoningMapping: {
        adapter: 'openai-reasoning-effort',
        supportedEfforts: ['low', 'medium', 'high'],
        providerValues: { low: 'low', medium: 'medium', high: 'high' },
      },
    }))
  })

  it('resolves provider reasoning mapping only for an exact official provider, protocol and model', () => {
    const legacy = {
      provider: 'deepseek',
      protocol: 'openai',
      baseUrl: 'https://api.deepseek.com/',
      modelName: 'deepseek-v4-flash',
      maxTokens: 100_000,
      capabilities: null,
    }

    expect(resolveModelProfileReasoningMapping(legacy)).toEqual({
      adapter: 'deepseek-v4-thinking',
      supportedEfforts: ['off', 'low', 'high', 'max'],
      providerValues: { off: 'disabled', low: 'low', high: 'high', max: 'max' },
      requestAliases: { medium: 'high' },
    })
    expect(resolveModelProfileReasoningMapping({
      ...legacy,
      protocol: 'gemini',
    })).toBeUndefined()
    expect(resolveModelProfileReasoningMapping({
      provider: 'custom',
      protocol: 'openai',
      baseUrl: 'https://proxy.example.com/v1',
      modelName: 'my-custom-model',
    })).toBeUndefined()
  })

  it('publishes Gemini 2.5 Flash-Lite as one exact official capability fact', () => {
    const gemini = createProviderCatalog().find((preset) => preset.provider === 'gemini')

    expect(gemini).toMatchObject({
      baseUrl: 'https://generativelanguage.googleapis.com',
      protocol: 'gemini',
    })
    expect(gemini?.models).toContainEqual({
      name: 'gemini-2.5-flash-lite',
      maxTokens: 65_536,
      capabilities: {
        contextWindowTokens: 1_048_576,
        maxOutputTokens: 65_536,
        reasoning: true,
        structuredOutput: true,
        usage: true,
        toolCalling: true,
      },
      reasoningMapping: {
        adapter: 'gemini-thinking-budget',
        supportedEfforts: ['off', 'low', 'medium', 'high'],
        providerValues: { off: 0, low: 1_024, medium: 8_192, high: 24_576 },
      },
    })
  })
})
