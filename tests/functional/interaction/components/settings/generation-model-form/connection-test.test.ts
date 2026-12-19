import { describe, expect, it } from 'vitest'

import type { ModelCapabilities } from '../../../../../../src/shared/provider-presets'
import {
  buildConnectionTestRequest,
  summarizeConnectionTestResults,
} from '../../../../../../src/components/settings/generation-model-form/connection-test'
import { profile } from './fixtures'

const capabilities: ModelCapabilities = {
  contextWindowTokens: 128_000,
  maxOutputTokens: 16_000,
  reasoning: true,
  structuredOutput: false,
  usage: true,
  toolCalling: false,
  reasoningAdapter: 'deepseek-v4-thinking',
}

describe('connection test request mapping', () => {
  it('overrides the channel profile with trimmed row identity, sampling and capability data', () => {
    const model = profile({
      id: 'model-1',
      modelName: 'old-model',
      name: 'Old Name',
      channelName: 'Primary',
      temperature: 0.4,
      maxTokens: 4096,
      capabilities,
    })
    const row = {
      id: 'row-1',
      modelName: '  new-model  ',
      name: '  Row Alias  ',
      temperature: 0.35,
      contextWindowTokens: 32_000,
      maxOutputTokens: 8000,
    }

    const request = buildConnectionTestRequest(model, row)

    expect(request).toEqual({
      ...model,
      modelName: 'new-model',
      name: 'Row Alias',
      temperature: 0.35,
      maxTokens: 8000,
      capabilities: {
        reasoning: true,
        structuredOutput: false,
        usage: true,
        toolCalling: false,
        reasoningAdapter: 'deepseek-v4-thinking',
        contextWindowTokens: 32_000,
        maxOutputTokens: 8000,
      },
    })
    expect(model.modelName).toBe('old-model')
    expect(model.capabilities).toBe(capabilities)
  })

  it('falls back to the model id as alias, 0.7 temperature, 4096 max tokens and null context', () => {
    const model = profile({
      id: 'model-2',
      name: 'Original Name',
      modelName: 'old-model',
      temperature: 0.4,
      maxTokens: 4096,
      capabilities: undefined,
    })
    const row = {
      id: 'row-2',
      modelName: '  target-model  ',
      name: '   ',
      temperature: undefined,
      contextWindowTokens: undefined,
      maxOutputTokens: undefined,
    }

    const request = buildConnectionTestRequest(model, row)

    expect(request.modelName).toBe('target-model')
    expect(request.name).toBe('target-model')
    expect(request.temperature).toBe(0.7)
    expect(request.maxTokens).toBe(4096)
    expect(request.capabilities).toEqual({
      reasoning: false,
      structuredOutput: false,
      usage: false,
      contextWindowTokens: null,
      maxOutputTokens: 4096,
    })
    expect(request.capabilities).not.toHaveProperty('toolCalling')
    expect(request.capabilities).not.toHaveProperty('reasoningAdapter')
  })

  it('keeps a zero row temperature and explicit null context for the test request', () => {
    const model = profile({
      id: 'model-3',
      temperature: 0.4,
      capabilities: { ...capabilities, toolCalling: undefined, reasoningAdapter: undefined },
    })
    const request = buildConnectionTestRequest(model, {
      id: 'row-3',
      modelName: 'model-3',
      name: 'Custom Alias',
      temperature: 0,
      contextWindowTokens: null,
      maxOutputTokens: 8000,
    })
    expect(request.name).toBe('Custom Alias')
    expect(request.temperature).toBe(0)
    expect(request.capabilities).toMatchObject({
      reasoning: true,
      structuredOutput: false,
      usage: true,
      contextWindowTokens: null,
      maxOutputTokens: 8000,
    })
  })
})

describe('connection test summary', () => {
  it('classifies all-passed, partial and all-failed results', () => {
    expect(summarizeConnectionTestResults([true, true, true])).toEqual({
      passedCount: 3,
      failedCount: 0,
      totalCount: 3,
      outcome: 'all-passed',
    })
    expect(summarizeConnectionTestResults([true, false, true])).toEqual({
      passedCount: 2,
      failedCount: 1,
      totalCount: 3,
      outcome: 'partial',
    })
    expect(summarizeConnectionTestResults([false, false])).toEqual({
      passedCount: 0,
      failedCount: 2,
      totalCount: 2,
      outcome: 'all-failed',
    })
    expect(summarizeConnectionTestResults([false])).toEqual({
      passedCount: 0,
      failedCount: 1,
      totalCount: 1,
      outcome: 'all-failed',
    })
    expect(summarizeConnectionTestResults([])).toEqual({
      passedCount: 0,
      failedCount: 0,
      totalCount: 0,
      outcome: 'all-passed',
    })
  })
})
