import { describe, expect, it } from 'vitest'

import type { ModelProfile } from '../../../../../../src/shared/ipc-channels'
import type { ModelCapabilities } from '../../../../../../src/shared/provider-presets'
import {
  appendDiscoveredRows,
  appendEmptyRow,
  applyDiscoveredModelSelection,
  buildChannelSeed,
  commitRowCapacityDraft,
  discoveredChannelModelRow,
  emptyChannelModelRow,
  hasInvalidCapacityDraft,
  isValidChannelRow,
  normalizeRowTemperature,
  removeRowAt,
  rowOutputExceedsContextWindow,
  temperatureFromInput,
  updateRowAlias,
  updateRowCapacityDraft,
  updateRowModelName,
  updateRowTemperature,
} from '../../../../../../src/components/settings/generation-model-form/channel-draft'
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
  embeddingModels: ['text-embedding-3-small'],
  embeddingModelCapabilities: { 'text-embedding-3-small': embeddingCapabilities },
})

const siliconflowPreset = preset({
  provider: 'siliconflow',
  protocol: 'openai',
  baseUrl: 'https://api.siliconflow.cn/v1',
  models: [],
  embeddingModels: ['BAAI/bge-m3'],
  embeddingModelCapabilities: { 'BAAI/bge-m3': embeddingCapabilities },
})

const presets = [openaiPreset, siliconflowPreset]

const baseRow: ChannelModelRow = {
  id: 'row-1',
  modelName: 'model-a',
  name: '',
  temperature: 0.7,
  contextWindowTokens: 1000,
  maxOutputTokens: 500,
}

describe('channel seed derivation', () => {
  it('seeds rows from the current profile plus same-channel saved peers only', () => {
    const model = profile({
      id: 'model-a',
      name: 'My Alias',
      provider: 'openai',
      protocol: 'openai',
      modelName: 'gpt-4o',
      channelName: '  Primary  ',
      apiKey: 'key',
      baseUrl: 'https://Api.OpenAI.com/v1/',
      temperature: 0.4,
      maxTokens: 9000,
      purposes: ['generation'],
    })
    const peerOne = profile({
      id: 'peer-1',
      name: 'gpt-4o-mini',
      provider: 'openai',
      protocol: 'openai',
      modelName: 'gpt-4o-mini',
      channelName: 'Primary',
      apiKey: 'key',
      baseUrl: 'https://api.openai.com/v1',
      temperature: 0.8,
      maxTokens: 4096,
      purposes: ['generation'],
    })
    const peerTwo = profile({
      id: 'peer-2',
      name: 'Friendly Name',
      provider: 'openai',
      protocol: 'openai',
      modelName: 'custom-model',
      channelName: 'Peer Channel',
      apiKey: 'key',
      baseUrl: 'https://api.openai.com/v1',
      temperature: 0.2,
      maxTokens: 5000,
      capabilities: {
        contextWindowTokens: 32_000,
        maxOutputTokens: 2000,
        reasoning: true,
        structuredOutput: false,
        usage: true,
      },
      purposes: ['generation'],
    })
    const matchingFields = {
      provider: 'openai' as const,
      protocol: 'openai' as const,
      apiKey: 'key',
      baseUrl: 'https://api.openai.com/v1',
      purposes: ['generation'] as ModelProfile['purposes'],
    }
    const nonPeers = [
      profile({ ...matchingFields, id: 'model-a', modelName: 'duplicate' }),
      profile({ ...matchingFields, id: 'other-provider', provider: 'gemini', modelName: 'other-model' }),
      profile({ ...matchingFields, id: 'other-protocol', protocol: 'gemini', modelName: 'other-model' }),
      profile({ ...matchingFields, id: 'other-url', baseUrl: 'https://other.invalid/v1', modelName: 'other-model' }),
      profile({ ...matchingFields, id: 'other-key', apiKey: 'other-key', modelName: 'other-model' }),
      profile({ ...matchingFields, id: 'blank-model', modelName: '   ' }),
    ]

    const seed = buildChannelSeed({
      model,
      existingModels: [model, peerOne, peerTwo, ...nonPeers],
      presets,
    })

    expect(seed.initialChannelName).toBe('Primary')
    expect(seed.initialChannelProfiles.map((candidate) => candidate.id)).toEqual([
      'model-a',
      'peer-1',
      'peer-2',
    ])
    expect(Array.from(seed.initialModelIds)).toEqual(['model-a', 'peer-1', 'peer-2'])
    expect(seed.initialRows).toEqual([
      {
        id: 'model-a',
        modelName: 'gpt-4o',
        name: 'My Alias',
        temperature: 0.4,
        contextWindowTokens: 128_000,
        maxOutputTokens: 9000,
      },
      {
        id: 'peer-1',
        modelName: 'gpt-4o-mini',
        name: '',
        temperature: 0.8,
        contextWindowTokens: null,
        maxOutputTokens: 4096,
      },
      {
        id: 'peer-2',
        modelName: 'custom-model',
        name: 'Friendly Name',
        temperature: 0.2,
        contextWindowTokens: 32_000,
        maxOutputTokens: 2000,
      },
    ])
  })

  it('falls back to a peer channel name, then a differing display name, then empty', () => {
    const peerWithChannel = profile({
      id: 'peer',
      name: 'peer-model',
      provider: 'openai',
      protocol: 'openai',
      modelName: 'peer-model',
      channelName: '  Peer Channel  ',
      apiKey: 'key',
      baseUrl: 'https://api.openai.com/v1',
    })
    const matchingModel = profile({
      id: 'model-b',
      name: 'Display Name',
      provider: 'openai',
      protocol: 'openai',
      modelName: 'gpt-4o',
      channelName: undefined,
      apiKey: 'key',
      baseUrl: 'https://api.openai.com/v1',
    })
    const withPeer = buildChannelSeed({
      model: matchingModel,
      existingModels: [matchingModel, peerWithChannel],
      presets,
    })
    expect(withPeer.initialChannelName).toBe('Peer Channel')
    expect(withPeer.initialRows[0]).toMatchObject({ id: 'model-b', name: 'Display Name' })
    expect(withPeer.initialRows[1]).toMatchObject({ id: 'peer', name: '' })

    const titledModel = profile({
      id: 'model-title',
      name: ' Friendly Title ',
      provider: 'custom',
      modelName: 'model-id',
      channelName: undefined,
    })
    const titled = buildChannelSeed({ model: titledModel, existingModels: [], presets: [] })
    expect(titled.initialChannelName).toBe('Friendly Title')
    // The display name became the channel title, so it is not duplicated as an alias.
    expect(titled.initialRows[0]).toMatchObject({ name: '', temperature: 0.7 })

    const sameName = buildChannelSeed({
      model: profile({ id: 'same-name', name: 'model-id', modelName: 'model-id', channelName: undefined }),
      existingModels: [],
      presets: [],
    })
    expect(sameName.initialChannelName).toBe('')

    const blankName = buildChannelSeed({
      model: profile({ id: 'blank-name', name: '', modelName: 'model-id', channelName: undefined }),
      existingModels: [],
      presets: [],
    })
    expect(blankName.initialChannelName).toBe('')
  })

  it('excludes a profile with a blank model id from peers while keeping display-name fallback', () => {
    const model = profile({
      id: 'draft',
      name: 'Display Name',
      modelName: '   ',
      channelName: undefined,
    })
    const seed = buildChannelSeed({ model, existingModels: [model], presets: [] })
    expect(seed.initialChannelProfiles).toEqual([])
    expect(seed.initialModelIds.size).toBe(0)
    expect(seed.initialRows).toEqual([])
    expect(seed.initialChannelName).toBe('Display Name')
  })

  it('uses embedding capabilities only for embedding purposes and keeps profile maxTokens precedence', () => {
    const embeddingModel = profile({
      id: 'emb-1',
      name: 'SiliconFlow BAAI/bge-m3',
      provider: 'siliconflow',
      protocol: 'openai',
      modelName: 'BAAI/bge-m3',
      channelName: undefined,
      temperature: 0.7,
      maxTokens: 4096,
      purposes: ['embedding'],
    })
    const embeddingSeed = buildChannelSeed({
      model: embeddingModel,
      existingModels: [embeddingModel],
      presets,
    })
    expect(embeddingSeed.initialChannelName).toBe('SiliconFlow BAAI/bge-m3')
    expect(embeddingSeed.initialRows).toEqual([{
      id: 'emb-1',
      modelName: 'BAAI/bge-m3',
      name: '',
      temperature: 0.7,
      contextWindowTokens: 8192,
      maxOutputTokens: 4096,
    }])

    const generationModel = { ...embeddingModel, purposes: ['generation'] as const }
    const generationSeed = buildChannelSeed({
      model: profile({ ...generationModel, purposes: ['generation'] }),
      existingModels: [],
      presets,
    })
    expect(generationSeed.initialRows[0]).toMatchObject({
      contextWindowTokens: null,
      maxOutputTokens: 4096,
    })
  })
})

describe('channel row factories and reducers', () => {
  it('creates default rows for manual and discovered additions', () => {
    expect(emptyChannelModelRow('new-row')).toEqual({
      id: 'new-row',
      modelName: '',
      name: '',
      temperature: 0.7,
      contextWindowTokens: null,
      maxOutputTokens: 4096,
    })
    expect(discoveredChannelModelRow('new-row', 'model-a')).toEqual({
      id: 'new-row',
      modelName: 'model-a',
      name: 'model-a',
    })
    expect(discoveredChannelModelRow('new-row', 'model-a')).not.toHaveProperty('temperature')
    expect(isValidChannelRow(baseRow)).toBe(true)
    expect(isValidChannelRow({ ...baseRow, modelName: '  model-a  ' })).toBe(true)
    expect(isValidChannelRow({ ...baseRow, modelName: '' })).toBe(false)
    expect(isValidChannelRow({ ...baseRow, modelName: '   ' })).toBe(false)
  })

  it('fills capacities from preset capabilities when editing a model id, only for truthy preset values', () => {
    const rows: ChannelModelRow[] = [
      { ...baseRow, contextWindowDraft: '1K', maxOutputDraft: '500' },
      { ...baseRow, id: 'row-2', modelName: 'other', contextWindowTokens: null, maxOutputTokens: 4096 },
    ]
    const updated = updateRowModelName(rows, 0, 'gpt-4o', gptCapabilities)
    expect(updated[0]).toEqual({
      ...rows[0],
      modelName: 'gpt-4o',
      contextWindowTokens: 128_000,
      maxOutputTokens: 16_000,
    })
    expect(updated[1]).toBe(rows[1])
    expect(rows[0].modelName).toBe('model-a')

    const partialCaps: ModelCapabilities = {
      contextWindowTokens: null,
      maxOutputTokens: 0,
      reasoning: false,
      structuredOutput: false,
      usage: false,
    }
    const unchanged = updateRowModelName(rows, 0, 'unknown-model', partialCaps)
    expect(unchanged[0]).toEqual({ ...rows[0], modelName: 'unknown-model' })

    const noCaps = updateRowModelName(rows, 0, 'unknown-model', undefined)
    expect(noCaps[0]).toEqual({ ...rows[0], modelName: 'unknown-model' })
  })

  it('updates row aliases without touching sibling rows', () => {
    const rows: ChannelModelRow[] = [baseRow, { ...baseRow, id: 'row-2', name: 'Other' }]
    const updated = updateRowAlias(rows, 0, 'Primary alias')
    expect(updated[0]).toEqual({ ...baseRow, name: 'Primary alias' })
    expect(updated[1]).toBe(rows[1])
    expect(rows[0].name).toBe('')
  })

  it('parses temperature input, keeps zero, and falls back to 0.7 when empty or unparsable on blur', () => {
    expect(temperatureFromInput('')).toBe(0.7)
    expect(temperatureFromInput('0.35')).toBe(0.35)
    expect(temperatureFromInput('0')).toBe(0)
    expect(Number.isNaN(temperatureFromInput('abc'))).toBe(true)

    const rows: ChannelModelRow[] = [baseRow, { ...baseRow, id: 'row-2' }]
    expect(updateRowTemperature(rows, 0, '0.35')[0].temperature).toBe(0.35)
    expect(updateRowTemperature(rows, 0, '0')[0].temperature).toBe(0)
    expect(updateRowTemperature(rows, 0, '')[0].temperature).toBe(0.7)
    expect(Number.isNaN(updateRowTemperature(rows, 0, 'abc')[0].temperature)).toBe(true)
    expect(updateRowTemperature(rows, 0, '0.35')[1]).toBe(rows[1])
    expect(rows[0].temperature).toBe(0.7)

    const invalidRows: ChannelModelRow[] = [
      { ...baseRow, temperature: Number.NaN },
      { ...baseRow, id: 'row-valid', temperature: 0.3 },
      { ...baseRow, id: 'row-missing', temperature: undefined },
      { ...baseRow, id: 'row-zero', temperature: 0 },
    ]
    const normalized = normalizeRowTemperature(invalidRows, 0)
    expect(normalized[0]).toEqual({ ...invalidRows[0], temperature: 0.7 })
    expect(normalizeRowTemperature(invalidRows, 1)).toBe(invalidRows)
    expect(normalizeRowTemperature(invalidRows, 2)[2].temperature).toBe(0.7)
    expect(normalizeRowTemperature(invalidRows, 3)).toBe(invalidRows)
    expect(normalizeRowTemperature(invalidRows, 9)).toBe(invalidRows)
  })

  it('tracks context-window drafts separately from parsed tokens', () => {
    const parsed = updateRowCapacityDraft([baseRow], 0, 'contextWindow', '256K')
    expect(parsed[0]).toEqual({
      ...baseRow,
      contextWindowDraft: '256K',
      contextWindowTokens: 256_000,
    })

    const invalid = updateRowCapacityDraft([baseRow], 0, 'contextWindow', '64KB')
    expect(invalid[0]).toEqual({ ...baseRow, contextWindowDraft: '64KB' })
    expect(invalid[0].contextWindowTokens).toBe(1000)

    const blank = updateRowCapacityDraft([baseRow], 0, 'contextWindow', '')
    expect(blank[0]).toEqual({ ...baseRow, contextWindowDraft: '', contextWindowTokens: null })

    const sibling = { ...baseRow, id: 'row-2' }
    expect(updateRowCapacityDraft([baseRow, sibling], 0, 'contextWindow', '1M')[1]).toBe(sibling)
  })

  it('tracks max-output drafts separately from parsed tokens and clears to undefined on blank', () => {
    const parsed = updateRowCapacityDraft([baseRow], 0, 'maxOutput', '64K')
    expect(parsed[0]).toEqual({
      ...baseRow,
      maxOutputDraft: '64K',
      maxOutputTokens: 64_000,
    })

    const invalid = updateRowCapacityDraft([baseRow], 0, 'maxOutput', 'abc')
    expect(invalid[0]).toEqual({ ...baseRow, maxOutputDraft: 'abc' })
    expect(invalid[0].maxOutputTokens).toBe(500)

    const blank = updateRowCapacityDraft([baseRow], 0, 'maxOutput', '')
    expect(blank[0]).toMatchObject({
      id: 'row-1',
      modelName: 'model-a',
      name: '',
      temperature: 0.7,
      maxOutputDraft: '',
    })
    expect(blank[0].maxOutputTokens).toBeUndefined()
    expect(blank[0]).not.toHaveProperty('contextWindowDraft')
  })

  it('commits valid capacity drafts on blur and keeps invalid or fractional drafts visible', () => {
    const contextDraft = updateRowCapacityDraft([baseRow], 0, 'contextWindow', '256K')
    const committed = commitRowCapacityDraft(contextDraft, 0, 'contextWindow')
    expect(committed[0].contextWindowDraft).toBeUndefined()
    expect(committed[0].contextWindowTokens).toBe(256_000)
    expect(committed[0].maxOutputTokens).toBe(500)

    const blankContext = updateRowCapacityDraft([baseRow], 0, 'contextWindow', '')
    expect(commitRowCapacityDraft(blankContext, 0, 'contextWindow')[0].contextWindowTokens).toBeNull()

    const invalidContext = updateRowCapacityDraft([baseRow], 0, 'contextWindow', '64KB')
    expect(commitRowCapacityDraft(invalidContext, 0, 'contextWindow')).toBe(invalidContext)
    expect(invalidContext[0].contextWindowDraft).toBe('64KB')

    const fractional = updateRowCapacityDraft([baseRow], 0, 'contextWindow', '1.5')
    expect(fractional[0].contextWindowTokens).toBe(1.5)
    expect(commitRowCapacityDraft(fractional, 0, 'contextWindow')).toBe(fractional)

    const zero = updateRowCapacityDraft([baseRow], 0, 'contextWindow', '0')
    expect(commitRowCapacityDraft(zero, 0, 'contextWindow')).toBe(zero)

    const maxDraft = updateRowCapacityDraft([baseRow], 0, 'maxOutput', '64K')
    const committedMax = commitRowCapacityDraft(maxDraft, 0, 'maxOutput')
    expect(committedMax[0].maxOutputDraft).toBeUndefined()
    expect(committedMax[0].maxOutputTokens).toBe(64_000)

    const blankMax = updateRowCapacityDraft([baseRow], 0, 'maxOutput', '')
    const committedBlankMax = commitRowCapacityDraft(blankMax, 0, 'maxOutput')
    expect(committedBlankMax[0].maxOutputDraft).toBeUndefined()
    expect(committedBlankMax[0].maxOutputTokens).toBeUndefined()

    const invalidMax = updateRowCapacityDraft([baseRow], 0, 'maxOutput', 'bad')
    expect(commitRowCapacityDraft(invalidMax, 0, 'maxOutput')).toBe(invalidMax)
    expect(invalidMax[0].maxOutputDraft).toBe('bad')

    const noDraftRows = [baseRow]
    expect(commitRowCapacityDraft(noDraftRows, 0, 'contextWindow')).toBe(noDraftRows)
    expect(commitRowCapacityDraft(noDraftRows, 0, 'maxOutput')).toBe(noDraftRows)
    expect(commitRowCapacityDraft(noDraftRows, 9, 'contextWindow')).toBe(noDraftRows)
  })

  it('detects invalid capacity drafts and context-window overflow without blocking', () => {
    expect(hasInvalidCapacityDraft([baseRow])).toBe(false)
    expect(hasInvalidCapacityDraft([
      baseRow,
      { ...baseRow, id: 'invalid-context', contextWindowDraft: '64KB' },
    ])).toBe(true)
    expect(hasInvalidCapacityDraft([{ ...baseRow, maxOutputDraft: '0' }])).toBe(true)
    expect(hasInvalidCapacityDraft([{ ...baseRow, maxOutputDraft: '1.5' }])).toBe(true)
    expect(hasInvalidCapacityDraft([{ ...baseRow, contextWindowDraft: '  ' }])).toBe(false)

    expect(rowOutputExceedsContextWindow({
      ...baseRow,
      contextWindowTokens: 8192,
      maxOutputTokens: 8192,
    })).toBe(true)
    expect(rowOutputExceedsContextWindow({
      ...baseRow,
      contextWindowTokens: 8192,
      maxOutputTokens: 9000,
    })).toBe(true)
    expect(rowOutputExceedsContextWindow({
      ...baseRow,
      contextWindowTokens: 8192,
      maxOutputTokens: 4096,
    })).toBe(false)
    expect(rowOutputExceedsContextWindow({
      ...baseRow,
      contextWindowTokens: null,
      maxOutputTokens: 4096,
    })).toBe(false)
    expect(rowOutputExceedsContextWindow({
      ...baseRow,
      contextWindowTokens: 8192,
      maxOutputTokens: undefined,
    })).toBe(false)
    expect(rowOutputExceedsContextWindow({
      ...baseRow,
      contextWindowTokens: 0,
      maxOutputTokens: 4096,
    })).toBe(false)
  })

  it('removes rows, appends empty rows and appends discovered rows while skipping existing ids', () => {
    const rows: ChannelModelRow[] = [
      baseRow,
      { ...baseRow, id: 'row-2', modelName: 'model-b' },
    ]
    expect(removeRowAt(rows, 0)).toEqual([rows[1]])
    expect(rows).toHaveLength(2)

    const appendedEmpty = appendEmptyRow(rows, 'added-row')
    expect(appendedEmpty).toEqual([
      ...rows,
      {
        id: 'added-row',
        modelName: '',
        name: '',
        temperature: 0.7,
        contextWindowTokens: null,
        maxOutputTokens: 4096,
      },
    ])
    expect(appendedEmpty[0]).toBe(rows[0])
    expect(rows).toHaveLength(2)

    let sequence = 0
    const createId = () => `generated-${++sequence}`
    const discoveredRows = appendDiscoveredRows(
      rows,
      ['model-a', 'new-a', 'new-b'],
      createId,
    )
    expect(discoveredRows).toEqual([
      ...rows,
      { id: 'generated-1', modelName: 'new-a', name: 'new-a' },
      { id: 'generated-2', modelName: 'new-b', name: 'new-b' },
    ])
    expect(sequence).toBe(2)
    expect(appendDiscoveredRows(rows, [], createId)).not.toBe(rows)
    expect(appendDiscoveredRows(rows, [], createId)).toEqual(rows)
  })
})

describe('discovered endpoint model quick-fill', () => {
  const model = profile({
    id: 'model-1',
    name: 'Old Name',
    modelName: 'old-model',
    temperature: 0.4,
    maxTokens: 2048,
    capabilities: {
      contextWindowTokens: 64_000,
      maxOutputTokens: 2048,
      reasoning: false,
      structuredOutput: false,
      usage: false,
    },
  })
  const presetCaps: ModelCapabilities = {
    contextWindowTokens: 100_000,
    maxOutputTokens: 8000,
    reasoning: true,
    structuredOutput: true,
    usage: true,
  }

  function idFactory() {
    let sequence = 0
    return () => {
      sequence += 1
      return `generated-${sequence}`
    }
  }

  it('replaces an empty or single-row channel with the selected model and capacity fallbacks', () => {
    const createId = idFactory()
    const fromEmpty = applyDiscoveredModelSelection({
      rows: [],
      model,
      value: 'new-model',
      presetCaps,
      createId,
    })
    expect(fromEmpty).toEqual([{
      id: 'model-1',
      modelName: 'new-model',
      name: '',
      temperature: 0.4,
      contextWindowTokens: 64_000,
      maxOutputTokens: 2048,
    }])

    const current: ChannelModelRow = {
      id: 'row-1',
      modelName: 'old-row-model',
      name: 'Alias',
      temperature: 0,
      contextWindowTokens: 32_000,
      maxOutputTokens: 2000,
      contextWindowDraft: 'draft',
      maxOutputDraft: 'draft',
    }
    const fromExisting = applyDiscoveredModelSelection({
      rows: [current],
      model,
      value: 'new-model',
      presetCaps,
      createId,
    })
    expect(fromExisting).toEqual([{
      id: 'row-1',
      modelName: 'new-model',
      name: 'Alias',
      temperature: 0,
      contextWindowTokens: 32_000,
      maxOutputTokens: 2000,
    }])
    expect(fromExisting[0]).not.toHaveProperty('contextWindowDraft')
    expect(fromExisting[0]).not.toHaveProperty('maxOutputDraft')
    expect(createId()).toBe('generated-1')
  })

  it('fills missing single-row identity and capacity from the model or preset', () => {
    const bareModel = profile({
      id: 'model-b',
      modelName: 'old-model',
      temperature: 0.4,
      maxTokens: 2048,
      capabilities: undefined,
    })
    const fallbackRow: ChannelModelRow = {
      id: '',
      modelName: 'old-row-model',
      name: '',
      temperature: undefined,
      contextWindowTokens: undefined,
      maxOutputTokens: undefined,
    }
    const result = applyDiscoveredModelSelection({
      rows: [fallbackRow],
      model: bareModel,
      value: 'new-model',
      presetCaps,
      createId: idFactory(),
    })
    expect(result).toEqual([{
      id: 'model-b',
      modelName: 'new-model',
      name: '',
      temperature: 0.4,
      contextWindowTokens: 100_000,
      maxOutputTokens: 2048,
    }])

    const fromEmptyBare = applyDiscoveredModelSelection({
      rows: [],
      model: bareModel,
      value: 'new-model',
      presetCaps: undefined,
      createId: idFactory(),
    })
    expect(fromEmptyBare).toEqual([{
      id: 'model-b',
      modelName: 'new-model',
      name: '',
      temperature: 0.4,
      contextWindowTokens: null,
      maxOutputTokens: 2048,
    }])
  })

  it('fills the first blank row of a multi-model channel and keeps existing row values and drafts', () => {
    const rows: ChannelModelRow[] = [
      { id: 'row-a', modelName: 'model-a', name: 'A', temperature: 0.7, contextWindowTokens: 32_000, maxOutputTokens: 4000 },
      {
        id: 'row-empty',
        modelName: '  ',
        name: 'Empty Alias',
        temperature: 0.3,
        contextWindowTokens: null,
        maxOutputTokens: undefined,
        contextWindowDraft: 'draft-context',
        maxOutputDraft: 'draft-max',
      },
      { id: 'row-c', modelName: 'model-c', name: '', temperature: 0.7 },
    ]
    const result = applyDiscoveredModelSelection({
      rows,
      model,
      value: 'new-model',
      presetCaps,
      createId: idFactory(),
    })
    expect(result[0]).toBe(rows[0])
    expect(result[1]).toEqual({
      ...rows[1],
      modelName: 'new-model',
      contextWindowTokens: 100_000,
      maxOutputTokens: 8000,
    })
    expect(result[2]).toBe(rows[2])
    expect(result[1].contextWindowDraft).toBe('draft-context')
    expect(result[1].maxOutputDraft).toBe('draft-max')

    const valuedRows: ChannelModelRow[] = [
      { id: 'row-a', modelName: 'model-a', name: '', temperature: 0.7 },
      { id: 'row-empty', modelName: '', name: '', temperature: 0.7, contextWindowTokens: 16_000, maxOutputTokens: 2000 },
    ]
    const preserved = applyDiscoveredModelSelection({
      rows: valuedRows,
      model,
      value: 'new-model',
      presetCaps,
      createId: idFactory(),
    })
    expect(preserved[1]).toMatchObject({ contextWindowTokens: 16_000, maxOutputTokens: 2000 })
  })

  it('skips duplicate model ids and appends a new row when no blank row exists', () => {
    const rows: ChannelModelRow[] = [
      { id: 'row-a', modelName: 'model-a', name: '', temperature: 0.7 },
      { id: 'row-b', modelName: 'model-b', name: '', temperature: 0.7 },
    ]
    const duplicate = applyDiscoveredModelSelection({
      rows,
      model,
      value: 'model-b',
      presetCaps,
      createId: idFactory(),
    })
    expect(duplicate).toBe(rows)

    const createId = idFactory()
    const appended = applyDiscoveredModelSelection({
      rows,
      model,
      value: 'new-model',
      presetCaps,
      createId,
    })
    expect(appended).toHaveLength(3)
    expect(appended[0]).toBe(rows[0])
    expect(appended[1]).toBe(rows[1])
    expect(appended[2]).toEqual({
      id: 'generated-1',
      modelName: 'new-model',
      name: '',
      temperature: 0.7,
      contextWindowTokens: 100_000,
      maxOutputTokens: 8000,
    })

    const appendedWithoutPreset = applyDiscoveredModelSelection({
      rows,
      model,
      value: 'another-model',
      presetCaps: undefined,
      createId: idFactory(),
    })
    expect(appendedWithoutPreset[2]).toEqual({
      id: 'generated-1',
      modelName: 'another-model',
      name: '',
      temperature: 0.7,
      contextWindowTokens: null,
      maxOutputTokens: 4096,
    })
  })
})
