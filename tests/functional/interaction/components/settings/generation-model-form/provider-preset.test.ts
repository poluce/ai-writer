import { describe, expect, it } from 'vitest'

import type { ModelCapabilities } from '../../../../../../src/shared/provider-presets'
import {
  applyProviderSelection,
  capabilitiesForPresetModel,
  findProviderPreset,
} from '../../../../../../src/components/settings/generation-model-form/provider-preset'
import { preset, profile } from './fixtures'

const gptCapabilities: ModelCapabilities = {
  contextWindowTokens: 128_000,
  maxOutputTokens: 16_000,
  reasoning: false,
  structuredOutput: true,
  usage: true,
  toolCalling: true,
}

const embeddingCapabilities: ModelCapabilities = {
  contextWindowTokens: 8192,
  maxOutputTokens: 1024,
  reasoning: false,
  structuredOutput: false,
  usage: false,
}

const presets = [
  preset({
    provider: 'openai',
    protocol: 'openai',
    baseUrl: 'https://api.openai.com',
    models: [
      { name: 'gpt-4o', maxTokens: 8192, capabilities: gptCapabilities },
      { name: 'gpt-4o-mini', maxTokens: 4096 },
    ],
    embeddingModels: ['text-embedding-3-small'],
    embeddingModelCapabilities: { 'text-embedding-3-small': embeddingCapabilities },
  }),
  preset({
    provider: 'gemini',
    protocol: 'gemini',
    baseUrl: 'https://generativelanguage.googleapis.com',
    models: [{ name: 'gemini-pro', maxTokens: 2048 }],
  }),
  preset({
    provider: 'siliconflow',
    protocol: 'openai',
    baseUrl: 'https://api.siliconflow.cn/v1',
    models: [],
    embeddingModels: ['BAAI/bge-m3'],
    embeddingModelCapabilities: { 'BAAI/bge-m3': embeddingCapabilities },
  }),
]

describe('provider preset helpers', () => {
  it('finds presets by provider id', () => {
    expect(findProviderPreset(presets, 'openai')?.baseUrl).toBe('https://api.openai.com')
    expect(findProviderPreset(presets, 'missing')).toBeUndefined()
  })

  it('resolves generation and embedding preset capabilities from separate catalog slots', () => {
    expect(capabilitiesForPresetModel(presets, 'openai', 'gpt-4o', false)).toEqual(gptCapabilities)
    expect(capabilitiesForPresetModel(presets, 'openai', 'gpt-4o-mini', false)).toBeUndefined()
    expect(capabilitiesForPresetModel(presets, 'openai', 'unknown', false)).toBeUndefined()
    expect(capabilitiesForPresetModel(presets, 'siliconflow', 'BAAI/bge-m3', true)).toEqual(embeddingCapabilities)
    expect(capabilitiesForPresetModel(presets, 'siliconflow', 'BAAI/bge-m3', false)).toBeUndefined()
    expect(capabilitiesForPresetModel(presets, 'openai', 'text-embedding-3-small', true)).toEqual(embeddingCapabilities)
    expect(capabilitiesForPresetModel(presets, 'unknown', 'anything', true)).toBeUndefined()
  })

  it('fills protocol, endpoint, first model and capabilities when switching provider', () => {
    const model = profile({
      provider: 'custom',
      protocol: 'gemini',
      baseUrl: 'https://old.invalid/v1',
      modelName: 'old-model',
      name: 'Old Name',
      channelName: 'Primary',
      apiKey: 'stored-key',
      temperature: 0.3,
      maxTokens: 2048,
      capabilities: { ...embeddingCapabilities },
      purposes: ['generation'],
    })

    const switched = applyProviderSelection(model, 'openai', presets, false)

    expect(switched).toEqual({
      ...model,
      provider: 'openai',
      protocol: 'openai',
      baseUrl: 'https://api.openai.com',
      modelName: 'gpt-4o',
      maxTokens: 16_000,
      capabilities: { ...gptCapabilities },
    })
    expect(switched.capabilities).not.toBe(gptCapabilities)
    expect(switched.capabilities).not.toBe(model.capabilities)
    expect(model.provider).toBe('custom')
    expect(model.modelName).toBe('old-model')
  })

  it('falls back to the first model maxTokens or 4096 when capabilities are absent', () => {
    const model = profile({
      provider: 'openai',
      modelName: 'gpt-4o',
      maxTokens: 8192,
      capabilities: { ...gptCapabilities },
    })

    const switched = applyProviderSelection(model, 'gemini', presets, false)

    expect(switched.provider).toBe('gemini')
    expect(switched.protocol).toBe('gemini')
    expect(switched.baseUrl).toBe('https://generativelanguage.googleapis.com')
    expect(switched.modelName).toBe('gemini-pro')
    expect(switched.maxTokens).toBe(2048)
    expect(switched.capabilities).toBeUndefined()
    expect(model.capabilities).toEqual(gptCapabilities)
  })

  it('falls back to openai protocol, empty endpoint/model and 4096 for providers without a preset', () => {
    const model = profile({
      provider: 'openai',
      modelName: 'gpt-4o',
      maxTokens: 16_000,
      capabilities: { ...gptCapabilities },
    })

    const switched = applyProviderSelection(model, 'custom', presets, false)

    expect(switched).toMatchObject({
      provider: 'custom',
      protocol: 'openai',
      baseUrl: '',
      modelName: '',
      maxTokens: 4096,
      capabilities: undefined,
      apiKey: model.apiKey,
      name: model.name,
      purposes: model.purposes,
    })
    expect(switched.capabilities).toBeUndefined()
  })

  it('uses embedding models and their capabilities when editing an embedding profile', () => {
    const model = profile({
      provider: 'custom',
      modelName: 'old-embedding',
      maxTokens: 4096,
      capabilities: { ...gptCapabilities },
      purposes: ['embedding'],
    })

    const switched = applyProviderSelection(model, 'siliconflow', presets, true)

    expect(switched).toEqual({
      ...model,
      provider: 'siliconflow',
      protocol: 'openai',
      baseUrl: 'https://api.siliconflow.cn/v1',
      modelName: 'BAAI/bge-m3',
      maxTokens: 1024,
      capabilities: { ...embeddingCapabilities },
    })
    expect(switched.capabilities).not.toBe(embeddingCapabilities)
  })

  it('clears embedding selection when the target provider has no embedding models', () => {
    const model = profile({
      provider: 'siliconflow',
      modelName: 'BAAI/bge-m3',
      maxTokens: 1024,
      capabilities: { ...embeddingCapabilities },
      purposes: ['embedding'],
    })

    const switched = applyProviderSelection(model, 'gemini', presets, true)

    expect(switched.provider).toBe('gemini')
    expect(switched.protocol).toBe('gemini')
    expect(switched.baseUrl).toBe('https://generativelanguage.googleapis.com')
    expect(switched.modelName).toBe('')
    expect(switched.maxTokens).toBe(4096)
    expect(switched.capabilities).toBeUndefined()
  })
})
