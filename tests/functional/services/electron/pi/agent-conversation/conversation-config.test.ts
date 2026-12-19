import { describe, expect, it, vi } from 'vitest'

import type { DurableConversationValues } from '../../../../../../electron/pi/durable-conversation-store'
import {
  resolveConversationConfig,
  resolveConversationModelId,
} from '../../../../../../electron/pi/agent-conversation/conversation-config'
import { normalizeModelProfiles } from '../../../../../../src/shared/model-profile'

const profiles = normalizeModelProfiles([
  { id: 'prof-gemini-pro', name: 'Gemini Pro', provider: 'gemini', modelName: 'gemini-2.5-pro' },
  { id: 'prof-openai-mini', name: 'OpenAI Mini', provider: 'openai', modelName: 'gpt-mini' },
  { id: 'prof-shared-custom', name: 'Shared Custom', provider: 'custom', modelName: 'shared-name' },
  { id: 'prof-shared-gemini', name: 'Shared Gemini', provider: 'gemini', modelName: 'shared-name' },
  { id: 'prof-id-only', name: 'ID Only', provider: 'openai', modelName: 'other-model' },
])

function valuesWith(parts: { vela?: unknown; lane?: unknown }): DurableConversationValues {
  const values: DurableConversationValues = {}
  if (parts.vela !== undefined) values.vela = { 'session-config': parts.vela }
  if (parts.lane !== undefined) values['pi.lane.config'] = { main: parts.lane }
  return values
}

describe('resolveConversationConfig', () => {
  it('prefers the authoritative vela session-config snapshot over legacy lane config', () => {
    const loadModelProfiles = vi.fn(() => profiles)
    const resolved = resolveConversationConfig(valuesWith({
      vela: {
        modelId: 'prof-authoritative',
        modelName: 'some-model',
        thinkingLevel: 'high',
        assistantType: 'writer',
      },
      lane: {
        model: { provider: 'gemini', modelId: 'gemini-2.5-pro' },
        thinkingLevel: 'low',
      },
    }), { loadModelProfiles })

    expect(resolved).toEqual({
      modelId: 'prof-authoritative',
      thinkingLevel: 'high',
      assistantType: 'writer',
    })
    expect(loadModelProfiles).not.toHaveBeenCalled()
  })

  it('falls back to legacy lane values only for the fields missing from vela config', () => {
    const loadModelProfiles = vi.fn(() => profiles)
    const lane = {
      model: { provider: 'gemini', modelId: 'gemini-2.5-pro' },
      thinkingLevel: 'low',
    }

    // vela 只给了 modelId：思考等级回退 lane，但权威 modelId 不做 provider 映射。
    expect(resolveConversationConfig(valuesWith({
      vela: { modelId: 'prof-vela' },
      lane,
    }), { loadModelProfiles })).toEqual({ modelId: 'prof-vela', thinkingLevel: 'low' })
    expect(loadModelProfiles).not.toHaveBeenCalled()

    // vela 只给了 thinkingLevel：模型从 lane 回退并做 provider 映射。
    expect(resolveConversationConfig(valuesWith({
      vela: { thinkingLevel: 'medium' },
      lane,
    }), { loadModelProfiles })).toEqual({ modelId: 'prof-gemini-pro', thinkingLevel: 'medium' })
    expect(loadModelProfiles).toHaveBeenCalledTimes(1)
  })

  it('maps a legacy lane modelName to a profile id and keeps unknown raw ids unchanged', () => {
    const loadModelProfiles = vi.fn(() => profiles)

    expect(resolveConversationConfig(valuesWith({
      lane: { model: { provider: 'gemini', modelId: 'gemini-2.5-pro' }, thinkingLevel: 'high' },
    }), { loadModelProfiles })).toEqual({ modelId: 'prof-gemini-pro', thinkingLevel: 'high' })

    // 找不到 provider 精确匹配时忽略 provider 按 modelName 宽松匹配。
    expect(resolveConversationConfig(valuesWith({
      lane: { model: { provider: 'openai', modelId: 'gemini-2.5-pro' }, thinkingLevel: 'low' },
    }), { loadModelProfiles })).toEqual({ modelId: 'prof-gemini-pro', thinkingLevel: 'low' })

    // 完全不认识的 provider 模型名原样保留。
    expect(resolveConversationConfig(valuesWith({
      lane: { model: { provider: 'openai', modelId: 'unknown-model' }, thinkingLevel: 'off' },
    }), { loadModelProfiles })).toEqual({ modelId: 'unknown-model', thinkingLevel: 'off' })
  })

  it('selects the matching provider profile when several profiles share a modelName', () => {
    const deps = { loadModelProfiles: () => profiles }
    const resolveFor = (provider: string | undefined, modelId = 'shared-name') => resolveConversationConfig(valuesWith({
      lane: { model: { ...(provider !== undefined ? { provider } : {}), modelId }, thinkingLevel: 'low' },
    }), deps)

    expect(resolveFor('gemini').modelId).toBe('prof-shared-gemini')
    expect(resolveFor('custom').modelId).toBe('prof-shared-custom')
    // 无 provider 匹配时回退到档案顺序里的第一个同名模型。
    expect(resolveFor('openai').modelId).toBe('prof-shared-custom')
    expect(resolveFor(undefined).modelId).toBe('prof-shared-custom')
  })

  it('matches profile ids exactly before considering modelName, and exposes the pure matcher', () => {
    expect(resolveConversationModelId('prof-id-only', 'gemini', profiles)).toBe('prof-id-only')
    expect(resolveConversationModelId('gemini-2.5-pro', 'gemini', profiles)).toBe('prof-gemini-pro')
    expect(resolveConversationModelId('gemini-2.5-pro', 'openai', profiles)).toBe('prof-gemini-pro')
    expect(resolveConversationModelId('missing', undefined, profiles)).toBe('missing')
    expect(resolveConversationModelId('gpt-mini', undefined, [])).toBe('gpt-mini')
  })

  it('keeps the raw model id when the model profile source fails to load', () => {
    const resolved = resolveConversationConfig(valuesWith({
      lane: { model: { provider: 'gemini', modelId: 'gemini-2.5-pro' }, thinkingLevel: 'high' },
    }), { loadModelProfiles: () => { throw new Error('models.json unavailable') } })
    expect(resolved).toEqual({ modelId: 'gemini-2.5-pro', thinkingLevel: 'high' })
  })

  it('returns defaults for missing or malformed config values and ignores invalid enum values', () => {
    expect(resolveConversationConfig(undefined)).toEqual({ modelId: null, thinkingLevel: null })
    expect(Object.prototype.hasOwnProperty.call(resolveConversationConfig(undefined), 'assistantType')).toBe(false)

    expect(resolveConversationConfig(valuesWith({
      vela: { modelId: '', thinkingLevel: 'xhigh', assistantType: 'not-a-type' },
      lane: { model: { provider: 42, modelId: 'unknown-model' }, thinkingLevel: 'minimal' },
    }), { loadModelProfiles: () => profiles })).toEqual({
      modelId: 'unknown-model',
      thinkingLevel: null,
    })

    // 非记录形状的 bucket 被忽略，不抛出。
    expect(resolveConversationConfig({
      vela: { 'session-config': 'broken' },
      'pi.lane.config': { main: 'broken' },
    }, { loadModelProfiles: () => profiles })).toEqual({ modelId: null, thinkingLevel: null })
  })
})
