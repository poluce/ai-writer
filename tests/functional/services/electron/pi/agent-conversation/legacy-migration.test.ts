import { describe, expect, it, vi } from 'vitest'

import type { PiSessionEntry } from '../../../../../../electron/pi/agent-session-store'
import type { DurableMessagePlan } from '../../../../../../electron/pi/durable-entry-mapping'
import {
  buildLegacyMigrationInput,
  type LegacySessionData,
} from '../../../../../../electron/pi/agent-conversation/legacy-migration'
import { normalizeModelProfiles } from '../../../../../../src/shared/model-profile'

const profiles = normalizeModelProfiles([
  { id: 'prof-gemini-pro', name: 'Gemini Pro', provider: 'gemini', modelName: 'gemini-2.5-pro' },
  { id: 'prof-legacy', name: 'Legacy Profile', provider: 'openai', modelName: 'legacy-model' },
])

const configDeps = { loadModelProfiles: () => profiles }

function legacyEntry(id: string, seq: number, timestamp: number, message: Record<string, unknown>): PiSessionEntry {
  return {
    id,
    type: 'message',
    seq,
    timestamp,
    message: message as unknown as PiSessionEntry['message'],
  }
}

function snapshot(overrides: Partial<LegacySessionData> = {}): LegacySessionData {
  return {
    entries: [],
    createdAt: 1_700_000_000_000,
    modifiedAt: 1_700_000_050_000,
    cwd: '/project',
    ...overrides,
  }
}

function assistantsOf(plans: readonly DurableMessagePlan[]) {
  return plans.filter((plan): plan is Extract<DurableMessagePlan, { kind: 'assistant' }> => plan.kind === 'assistant')
}

describe('buildLegacyMigrationInput', () => {
  it('normalizes old entries in seq order and builds vela-authoritative metadata for the durable index', () => {
    const loadModelProfiles = vi.fn(() => profiles)
    const velaValue = {
      modelId: 'prof-review',
      modelName: 'gemini-3.8-flash-high',
      thinkingLevel: 'medium',
      assistantType: 'writer',
      customFlag: true,
    }
    const laneValue = {
      model: { provider: 'gemini', modelId: 'gemini-3.8-flash-high' },
      thinkingLevel: 'high',
      activeToolNames: ['read'],
    }
    const input = snapshot({
      // 故意乱序，验证仍按 seq 归一。
      entries: [
        legacyEntry('e-4', 13, 1_700_000_030_000, { role: 'assistant', content: [{ type: 'text', text: '审稿完成。' }] }),
        legacyEntry('e-1', 7, 1_700_000_010_000, { role: 'user', content: [{ type: 'text', text: '帮我审查第一章。' }] }),
        legacyEntry('e-3', 12, 1_700_000_025_000, {
          role: 'toolResult',
          toolCallId: 'c1',
          toolName: 'novel_config',
          content: '设置已读取',
          isError: false,
        }),
        legacyEntry('e-2', 11, 1_700_000_020_000, {
          role: 'assistant',
          content: [
            { type: 'text', text: '好的，我先读取第一章。' },
            { type: 'toolCall', id: 'c1', name: 'novel_config', arguments: { chapter: 1 } },
          ],
        }),
      ],
      name: '旧审稿会话',
      velaValue,
      laneValue,
    })
    const sources = ['/legacy/a.jsonl', '/legacy/b.jsonl']

    const { plans, metadata } = buildLegacyMigrationInput(input, sources, { loadModelProfiles })

    expect(loadModelProfiles).not.toHaveBeenCalled()
    expect(plans.map(plan => plan.kind)).toEqual(['user', 'assistant', 'toolResult', 'assistant'])
    expect(plans[0].kind === 'user' && plans[0].message).toMatchObject({
      role: 'user',
      content: [{ type: 'text', text: '帮我审查第一章。' }],
      timestamp: 1_700_000_010_000,
    })
    expect(plans[2].kind === 'toolResult' && plans[2].message).toMatchObject({
      role: 'toolResult',
      toolCallId: 'c1',
      toolName: 'novel_config',
      content: [{ type: 'text', text: '设置已读取' }],
      isError: false,
      timestamp: 1_700_000_025_000,
    })

    const assistants = assistantsOf(plans)
    expect(assistants).toHaveLength(2)
    expect(assistants[0].message).toMatchObject({
      role: 'assistant',
      api: 'legacy',
      provider: 'gemini',
      model: 'gemini-3.8-flash-high',
      stopReason: 'toolUse',
      timestamp: 1_700_000_020_000,
    })
    expect(assistants[1].message).toMatchObject({
      role: 'assistant',
      api: 'legacy',
      provider: 'gemini',
      model: 'gemini-3.8-flash-high',
      stopReason: 'stop',
      timestamp: 1_700_000_030_000,
    })

    expect(metadata).toEqual({
      createdAt: 1_700_000_000_000,
      modifiedAt: 1_700_000_050_000,
      cwd: '/project',
      name: '旧审稿会话',
      values: {
        vela: {
          'session-config': {
            modelId: 'prof-review',
            modelName: 'gemini-3.8-flash-high',
            thinkingLevel: 'medium',
            assistantType: 'writer',
            customFlag: true,
          },
        },
      },
      legacySources: sources,
    })
    // 原始 vela 值不被改写；写入的 session-config 是独立克隆。
    expect(velaValue).toEqual({
      modelId: 'prof-review',
      modelName: 'gemini-3.8-flash-high',
      thinkingLevel: 'medium',
      assistantType: 'writer',
      customFlag: true,
    })
    expect(metadata.values?.vela?.['session-config']).not.toBe(velaValue)
    expect(metadata.legacySources).not.toBe(sources)
    // lane 配置不进入最终 vela 快照，只作为回退/模型提示来源。
    expect(metadata.values?.['pi.lane.config']).toBeUndefined()
  })

  it('falls back to lane config and maps a provider modelName through the injected profiles', () => {
    const loadModelProfiles = vi.fn(() => profiles)
    const input = snapshot({
      entries: [
        legacyEntry('e-1', 1, 1_700_000_000_500, { role: 'user', content: '规划故事架构' }),
        legacyEntry('e-2', 2, 1_700_000_000_900, { role: 'assistant', content: '好的' }),
      ],
      laneValue: {
        model: { provider: 'google', modelId: 'gemini-2.5-pro' },
        thinkingLevel: 'high',
      },
    })

    const { plans, metadata } = buildLegacyMigrationInput(input, ['/legacy/one.jsonl'], { loadModelProfiles })

    expect(loadModelProfiles).toHaveBeenCalledTimes(1)
    expect(metadata).toEqual({
      createdAt: 1_700_000_000_000,
      modifiedAt: 1_700_000_050_000,
      cwd: '/project',
      values: { vela: { 'session-config': { modelId: 'prof-gemini-pro', thinkingLevel: 'high' } } },
      legacySources: ['/legacy/one.jsonl'],
    })
    expect('name' in metadata).toBe(false)
    // 旧 lane 的原始 provider/model 仍作为旧 assistant 消息的元数据提示。
    expect(assistantsOf(plans)[0].message).toMatchObject({ provider: 'google', model: 'gemini-2.5-pro' })
  })

  it('keeps the vela config snapshot and uses it as the assistant model hint when lane config is absent', () => {
    const loadModelProfiles = vi.fn(() => profiles)
    const input = snapshot({
      entries: [
        // 条目自身没有时间戳 -> 回退会话 createdAt；消息自带的 timestamp 仍优先于回退值。
        legacyEntry('e-1', 1, 0, { role: 'user', content: '旧消息' }),
        legacyEntry('e-2', 2, 0, { role: 'assistant', content: '旧回复', timestamp: 1_700_000_000_123 }),
      ],
      velaValue: {
        modelId: 'prof-legacy',
        modelName: 'legacy-model',
        thinkingLevel: 'low',
        assistantType: 'general',
      },
    })

    const { plans, metadata } = buildLegacyMigrationInput(input, ['/legacy/only.jsonl'], { loadModelProfiles })

    expect(loadModelProfiles).not.toHaveBeenCalled()
    expect(metadata.values).toEqual({
      vela: {
        'session-config': {
          modelId: 'prof-legacy',
          modelName: 'legacy-model',
          thinkingLevel: 'low',
          assistantType: 'general',
        },
      },
    })
    expect(plans[0].message.timestamp).toBe(1_700_000_000_000)
    expect(assistantsOf(plans)[0].message).toMatchObject({
      provider: 'legacy',
      model: 'legacy-model',
      timestamp: 1_700_000_000_123,
    })
  })

  it('omits empty names and undefined values, and only copies non-empty resolved config into vela', () => {
    const emptyName = buildLegacyMigrationInput(snapshot({ name: '' }), [])
    expect('name' in emptyName.metadata).toBe(false)
    expect('values' in emptyName.metadata).toBe(false)
    expect(emptyName.metadata.legacySources).toEqual([])
    expect(emptyName.plans).toEqual([])

    const whitespaceName = buildLegacyMigrationInput(snapshot({ name: '  ' }), [])
    expect(whitespaceName.metadata.name).toBe('  ')

    const laneThinkingOnly = buildLegacyMigrationInput(snapshot({
      laneValue: { thinkingLevel: 'low' },
    }), ['/legacy/x.jsonl'], configDeps)
    expect(laneThinkingOnly.metadata.values).toEqual({
      vela: { 'session-config': { thinkingLevel: 'low' } },
    })

    // vela 里的非对象值被忽略；lane 的 model 映射失败时保留原始 modelId。
    const rawFallback = buildLegacyMigrationInput(snapshot({
      velaValue: 'not-a-record',
      laneValue: { model: { provider: 'gemini', modelId: 'unmapped-model' }, thinkingLevel: 'off' },
    }), ['/legacy/y.jsonl'], { loadModelProfiles: () => { throw new Error('models unavailable') } })
    expect(rawFallback.metadata.values).toEqual({
      vela: { 'session-config': { modelId: 'unmapped-model', thinkingLevel: 'off' } },
    })
    expect(rawFallback.metadata.legacySources).toEqual(['/legacy/y.jsonl'])
  })

  it('ignores invalid vela enum values for resolution while preserving the raw vela snapshot', () => {
    const { metadata } = buildLegacyMigrationInput(snapshot({
      velaValue: {
        modelId: 'prof-x',
        thinkingLevel: 'max',
        assistantType: 'invalid-type',
      },
    }), [])
    expect(metadata.values?.vela?.['session-config']).toEqual({
      modelId: 'prof-x',
      thinkingLevel: 'max',
      assistantType: 'invalid-type',
    })
  })
})
