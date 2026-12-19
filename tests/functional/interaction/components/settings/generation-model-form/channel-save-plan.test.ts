import { describe, expect, it } from 'vitest'

import type { ModelCapabilities } from '../../../../../../src/shared/provider-presets'
import { buildChannelSavePlan } from '../../../../../../src/components/settings/generation-model-form/channel-save-plan'
import type { ChannelModelRow } from '../../../../../../src/components/settings/generation-model-settings-shared'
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

const openaiPreset = preset({
  provider: 'openai',
  protocol: 'openai',
  baseUrl: 'https://api.openai.com',
  models: [
    { name: 'gpt-4o', maxTokens: 8192, capabilities: gptCapabilities },
    { name: 'gpt-4o-mini', maxTokens: 4096 },
  ],
})

const siliconflowPreset = preset({
  provider: 'siliconflow',
  protocol: 'openai',
  baseUrl: 'https://api.siliconflow.cn/v1',
  embeddingModels: ['BAAI/bge-m3'],
  embeddingModelCapabilities: { 'BAAI/bge-m3': embeddingCapabilities },
})

const presets = [openaiPreset, siliconflowPreset]

function expectSavePlan(plan: ReturnType<typeof buildChannelSavePlan>) {
  if (plan.kind !== 'save') throw new Error(`Expected save plan, received ${plan.kind}`)
  return plan
}

describe('channel explicit save plan', () => {
  it('rejects the save while any capacity draft is invalid', () => {
    const model = profile({ id: 'model-1', provider: 'openai', modelName: 'gpt-4o' })
    const contextPlan = buildChannelSavePlan({
      model,
      rows: [{
        id: 'model-1',
        modelName: 'gpt-4o',
        name: '',
        temperature: 0.7,
        contextWindowTokens: 128_000,
        contextWindowDraft: '64KB',
      }],
      channelName: '',
      initialModelIds: new Set(['model-1']),
      presets,
    })
    expect(contextPlan).toEqual({ kind: 'invalid-capacity' })

    const maxPlan = buildChannelSavePlan({
      model,
      rows: [{
        id: 'model-1',
        modelName: 'gpt-4o',
        name: '',
        temperature: 0.7,
        maxOutputTokens: 4096,
        maxOutputDraft: '1.5',
      }],
      channelName: '',
      initialModelIds: new Set(['model-1']),
      presets,
    })
    expect(maxPlan).toEqual({ kind: 'invalid-capacity' })
  })

  it('maps a single valid row to one profile, merging preset capabilities and row overrides', () => {
    const model = profile({
      id: 'model-1',
      name: 'Original Name',
      provider: 'openai',
      protocol: 'openai',
      modelName: 'gpt-4o',
      channelName: undefined,
      temperature: 0.4,
      maxTokens: 9000,
      purposes: ['generation'],
    })
    const plan = expectSavePlan(buildChannelSavePlan({
      model,
      rows: [{
        id: 'model-1',
        modelName: 'gpt-4o',
        name: ' Friendly ',
        temperature: 0.25,
        contextWindowTokens: 64_000,
        maxOutputTokens: 8000,
      }],
      channelName: 'Fallback Title',
      initialModelIds: new Set(['model-1']),
      presets,
    }))

    expect(plan.profiles).toEqual([{
      ...model,
      id: 'model-1',
      modelName: 'gpt-4o',
      name: 'Friendly',
      temperature: 0.25,
      maxTokens: 8000,
      capabilities: {
        reasoning: false,
        structuredOutput: true,
        usage: true,
        toolCalling: true,
        contextWindowTokens: 64_000,
        maxOutputTokens: 8000,
      },
    }])
    expect(plan.profiles[0].channelName).toBeUndefined()
    expect(plan.deletedIds).toEqual([])
  })

  it('maps every valid row for a multi-model channel with shared channel fields and per-row identity', () => {
    const model = profile({
      id: 'model-1',
      name: 'Original Name',
      provider: 'openai',
      protocol: 'openai',
      modelName: 'gpt-4o',
      channelName: 'Old Channel',
      apiKey: 'key-1',
      baseUrl: 'https://api.openai.com/v1',
      temperature: 0.4,
      maxTokens: 9000,
      purposes: ['generation'],
      capabilities: undefined,
    })
    const rows: ChannelModelRow[] = [
      {
        id: 'model-1',
        modelName: 'gpt-4o',
        name: '',
        temperature: undefined,
        contextWindowTokens: 200_000,
        maxOutputTokens: 12_000,
      },
      {
        id: 'row-b',
        modelName: 'gpt-4o-mini',
        name: ' Mini ',
        temperature: 0.1,
        contextWindowTokens: undefined,
        maxOutputTokens: undefined,
      },
      {
        id: 'row-c',
        modelName: ' custom-model ',
        name: '',
        temperature: 0.7,
        contextWindowTokens: null,
        maxOutputTokens: undefined,
      },
    ]
    const plan = expectSavePlan(buildChannelSavePlan({
      model,
      rows,
      channelName: '  New Channel  ',
      initialModelIds: new Set(['model-1', 'removed-peer']),
      presets,
    }))

    expect(plan.deletedIds).toEqual(['removed-peer'])
    expect(plan.profiles).toHaveLength(3)
    expect(plan.profiles[0]).toEqual({
      ...model,
      id: 'model-1',
      modelName: 'gpt-4o',
      name: 'gpt-4o',
      temperature: 0.4,
      maxTokens: 12_000,
      channelName: 'New Channel',
      capabilities: {
        reasoning: false,
        structuredOutput: true,
        usage: true,
        toolCalling: true,
        contextWindowTokens: 200_000,
        maxOutputTokens: 12_000,
      },
    })
    expect(plan.profiles[1]).toEqual({
      ...model,
      id: 'row-b',
      modelName: 'gpt-4o-mini',
      name: 'Mini',
      temperature: 0.1,
      maxTokens: 9000,
      channelName: 'New Channel',
    })
    expect(plan.profiles[2]).toEqual({
      ...model,
      id: 'row-c',
      modelName: 'custom-model',
      name: 'custom-model',
      temperature: 0.7,
      maxTokens: 9000,
      channelName: 'New Channel',
    })
    for (const saved of plan.profiles) {
      expect(saved.provider).toBe('openai')
      expect(saved.protocol).toBe('openai')
      expect(saved.apiKey).toBe('key-1')
      expect(saved.baseUrl).toBe('https://api.openai.com/v1')
      expect(saved.purposes).toEqual(['generation'])
    }
    expect(plan.profiles[0]).not.toBe(plan.profiles[1])
  })

  it('falls back to model maxTokens for output limits and merges preset over model capabilities', () => {
    const model = profile({
      id: 'model-1',
      provider: 'openai',
      protocol: 'openai',
      modelName: 'gpt-4o',
      channelName: undefined,
      temperature: 0.6,
      maxTokens: 4096,
      capabilities: {
        contextWindowTokens: 32_000,
        maxOutputTokens: 5000,
        reasoning: true,
        structuredOutput: false,
        usage: true,
        toolCalling: false,
        reasoningAdapter: 'openai-reasoning-effort',
      },
    })
    const plan = expectSavePlan(buildChannelSavePlan({
      model,
      rows: [{
        id: 'model-1',
        modelName: 'gpt-4o',
        name: '',
        temperature: undefined,
        contextWindowTokens: undefined,
        maxOutputTokens: undefined,
      }],
      channelName: '',
      initialModelIds: new Set(['model-1']),
      presets,
    }))

    expect(plan.profiles[0]).toEqual({
      ...model,
      id: 'model-1',
      modelName: 'gpt-4o',
      name: '',
      temperature: 0.6,
      maxTokens: 4096,
      capabilities: {
        reasoning: false,
        structuredOutput: true,
        usage: true,
        toolCalling: true,
        reasoningAdapter: 'openai-reasoning-effort',
        contextWindowTokens: 32_000,
        maxOutputTokens: 4096,
      },
    })
  })

  it('keeps zero temperature, preserves the model display name and omits absent capabilities', () => {
    const model = profile({
      id: 'model-1',
      name: 'Original Name',
      provider: 'openai',
      protocol: 'openai',
      modelName: 'gpt-4o-mini',
      channelName: undefined,
      temperature: 0.4,
      maxTokens: 4096,
    })
    const plan = expectSavePlan(buildChannelSavePlan({
      model,
      rows: [{
        id: 'model-1',
        modelName: 'gpt-4o-mini',
        name: '',
        temperature: 0,
        contextWindowTokens: undefined,
        maxOutputTokens: undefined,
      }],
      channelName: '',
      initialModelIds: new Set(['model-1']),
      presets,
    }))

    expect(plan.profiles).toEqual([{
      ...model,
      id: 'model-1',
      modelName: 'gpt-4o-mini',
      name: 'Original Name',
      temperature: 0,
      maxTokens: 4096,
    }])
    expect(plan.profiles[0]).not.toHaveProperty('capabilities')
    expect(plan.deletedIds).toEqual([])
  })

  it('keeps derived channel title behavior for single-model and multi-model channels', () => {
    const singleModel = profile({
      id: 'model-1',
      name: 'Original Name',
      provider: 'custom',
      modelName: 'custom-x',
      channelName: undefined,
      temperature: 0.7,
      maxTokens: 4096,
    })
    const singlePlan = expectSavePlan(buildChannelSavePlan({
      model: singleModel,
      rows: [{ id: 'model-1', modelName: 'custom-x', name: '', temperature: 0.7 }],
      channelName: 'Derived Title',
      initialModelIds: new Set(['model-1']),
      presets: [],
    }))
    expect(singlePlan.profiles[0]).toEqual({
      ...singleModel,
      id: 'model-1',
      modelName: 'custom-x',
      name: 'Original Name',
      temperature: 0.7,
      maxTokens: 4096,
    })
    expect(singlePlan.profiles[0].channelName).toBeUndefined()

    const multiModel = profile({
      ...singleModel,
      channelName: 'Old Channel',
    })
    const clearedNamePlan = expectSavePlan(buildChannelSavePlan({
      model: multiModel,
      rows: [{ id: 'model-1', modelName: 'custom-model', name: '', temperature: 0.7 }],
      channelName: '   ',
      initialModelIds: new Set(['model-1']),
      presets: [],
    }))
    expect(clearedNamePlan.profiles[0]).toMatchObject({
      id: 'model-1',
      modelName: 'custom-model',
      name: 'custom-model',
      channelName: 'Old Channel',
      temperature: 0.7,
    })

    const renamedPlan = expectSavePlan(buildChannelSavePlan({
      model: multiModel,
      rows: [{ id: 'model-1', modelName: 'custom-model', name: ' Friendly ', temperature: 0.7 }],
      channelName: '  Renamed  ',
      initialModelIds: new Set(['model-1']),
      presets: [],
    }))
    expect(renamedPlan.profiles[0]).toMatchObject({
      id: 'model-1',
      modelName: 'custom-model',
      name: 'Friendly',
      channelName: 'Renamed',
    })
  })

  it('saves an empty channel profile when every model row was removed', () => {
    const model = profile({
      id: 'model-1',
      name: 'Original Name',
      provider: 'custom',
      modelName: 'custom-model',
      channelName: 'Old Channel',
      temperature: 0.5,
      maxTokens: 6000,
      capabilities: {
        contextWindowTokens: 16_000,
        maxOutputTokens: 2000,
        reasoning: false,
        structuredOutput: false,
        usage: true,
      },
    })
    const plan = expectSavePlan(buildChannelSavePlan({
      model,
      rows: [],
      channelName: '  Renamed Channel  ',
      initialModelIds: new Set(['model-1', 'peer-1']),
      presets: [],
    }))
    expect(plan.profiles).toEqual([{
      ...model,
      id: 'model-1',
      name: 'Renamed Channel',
      channelName: 'Renamed Channel',
      modelName: '',
    }])
    expect(plan.deletedIds).toEqual(['peer-1'])

    const singleModel = profile({
      id: 'model-2',
      name: 'Display Name',
      provider: 'custom',
      modelName: 'custom-model',
      channelName: undefined,
      temperature: 0.7,
      maxTokens: 4096,
    })
    const singlePlan = expectSavePlan(buildChannelSavePlan({
      model: singleModel,
      rows: [],
      channelName: 'Display Name',
      initialModelIds: new Set(['model-2']),
      presets: [],
    }))
    expect(singlePlan.profiles).toHaveLength(1)
    expect(singlePlan.profiles[0]).toMatchObject({
      id: 'model-2',
      name: 'Display Name',
      modelName: '',
      temperature: 0.7,
      maxTokens: 4096,
    })
    expect(singlePlan.profiles[0].channelName).toBeUndefined()
    expect(singlePlan.deletedIds).toEqual([])

    const newChannel = profile({
      id: 'new-1',
      name: '',
      provider: 'custom',
      modelName: '',
      channelName: 'My Gateway',
      temperature: 0.7,
      maxTokens: 4096,
    })
    const newChannelPlan = expectSavePlan(buildChannelSavePlan({
      model: newChannel,
      rows: [{ id: 'blank-row', modelName: '   ', name: '', temperature: 0.7 }],
      channelName: 'My Gateway',
      initialModelIds: new Set(),
      presets: [],
    }))
    expect(newChannelPlan.profiles).toEqual([{
      ...newChannel,
      id: 'new-1',
      name: 'My Gateway',
      channelName: 'My Gateway',
      modelName: '',
    }])
    expect(newChannelPlan.deletedIds).toEqual([])
  })

  it('ignores blank rows and marks removed persisted rows as deleted', () => {
    const model = profile({
      id: 'model-1',
      name: 'Original Name',
      provider: 'custom',
      modelName: 'custom-model',
      channelName: undefined,
      temperature: 0.7,
      maxTokens: 4096,
    })
    const rows: ChannelModelRow[] = [
      { id: 'model-1', modelName: '   ', name: '', temperature: 0.7 },
      { id: 'new-blank', modelName: '', name: '', temperature: 0.7 },
      { id: 'peer-1', modelName: 'gpt-4o-mini', name: '', temperature: 0.7 },
    ]
    const plan = expectSavePlan(buildChannelSavePlan({
      model,
      rows,
      channelName: '',
      initialModelIds: new Set(['model-1', 'peer-1']),
      presets: [],
    }))
    expect(plan.deletedIds).toEqual(['model-1'])
    expect(plan.profiles).toEqual([{
      ...model,
      id: 'peer-1',
      modelName: 'gpt-4o-mini',
      name: 'Original Name',
      temperature: 0.7,
      maxTokens: 4096,
    }])
    expect(plan.profiles[0]).not.toHaveProperty('capabilities')
  })

  it('uses embedding preset capabilities for embedding profiles', () => {
    const model = profile({
      id: 'emb-1',
      name: 'SiliconFlow BAAI/bge-m3',
      provider: 'siliconflow',
      protocol: 'openai',
      modelName: 'BAAI/bge-m3',
      channelName: undefined,
      temperature: 0.7,
      maxTokens: 1024,
      purposes: ['embedding'],
      embeddingOptions: { chunkSize: 500, chunkOverlap: 50, batchSize: 50 },
      capabilities: undefined,
    })
    const plan = expectSavePlan(buildChannelSavePlan({
      model,
      rows: [{
        id: 'emb-1',
        modelName: 'BAAI/bge-m3',
        name: '',
        temperature: 0.7,
        contextWindowTokens: 8192,
        maxOutputTokens: undefined,
      }],
      channelName: '',
      initialModelIds: new Set(['emb-1']),
      presets,
    }))

    expect(plan.profiles).toEqual([{
      ...model,
      id: 'emb-1',
      modelName: 'BAAI/bge-m3',
      name: 'SiliconFlow BAAI/bge-m3',
      temperature: 0.7,
      maxTokens: 1024,
      capabilities: {
        reasoning: false,
        structuredOutput: false,
        usage: false,
        contextWindowTokens: 8192,
        maxOutputTokens: 1024,
      },
    }])
    expect(plan.deletedIds).toEqual([])
  })
})
