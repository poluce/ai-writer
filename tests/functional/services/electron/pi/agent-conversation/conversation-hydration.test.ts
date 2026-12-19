import os from 'node:os'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

import type { DurableConversationRecord } from '../../../../../../electron/pi/durable-conversation-store'
import type { PersistedAgentMessage } from '../../../../../../src/shared/agent-conversation-archive'
import {
  buildConversationView,
  compareConversationsNewestFirst,
  deriveConversationTitle,
  hydrateConversationRecord,
  resolveConversationUpdatedAt,
} from '../../../../../../electron/pi/agent-conversation/conversation-hydration'

function message(
  id: string,
  role: PersistedAgentMessage['role'],
  content: string,
  createdAt: number,
): PersistedAgentMessage {
  return { id, role, content, createdAt }
}

function record(overrides: Partial<DurableConversationRecord> = {}): DurableConversationRecord {
  return {
    id: 'conv-1',
    storageDir: 'conv-1',
    createdAt: 1000,
    modifiedAt: 2000,
    ...overrides,
  }
}

describe('deriveConversationTitle', () => {
  it('keeps an explicit non-blank name as-is, even when messages exist', () => {
    const messages = [message('u1', 'user', '首条作者消息', 100)]
    expect(deriveConversationTitle('自定义新标题', messages)).toBe('自定义新标题')
    expect(deriveConversationTitle('  保留两侧空格的标题  ', messages)).toBe('  保留两侧空格的标题  ')
  })

  it('derives a whitespace-collapsed title from the first user bubble when the name is missing or blank', () => {
    const messages = [
      message('a1', 'assistant', '先说话的是助手', 10),
      message('u1', 'user', '  多  行\n空白\t标题  ', 20),
      message('u2', 'user', '后来的用户消息', 30),
    ]
    expect(deriveConversationTitle(undefined, messages)).toBe('多 行 空白 标题')
    expect(deriveConversationTitle('', messages)).toBe('多 行 空白 标题')
    expect(deriveConversationTitle('   \t ', messages)).toBe('多 行 空白 标题')
  })

  it('truncates derived titles longer than 24 characters and appends an ellipsis', () => {
    const exact = '字'.repeat(24)
    const longer = '字'.repeat(25)
    expect(deriveConversationTitle(undefined, [message('u1', 'user', exact, 1)])).toBe(exact)
    expect(deriveConversationTitle(undefined, [message('u1', 'user', longer, 1)])).toBe(`${'字'.repeat(24)}…`)
  })

  it('falls back to 新对话 without a usable first user bubble', () => {
    expect(deriveConversationTitle(undefined, [])).toBe('新对话')
    expect(deriveConversationTitle('  ', [])).toBe('新对话')
    expect(deriveConversationTitle(undefined, [message('a1', 'assistant', '只有助手', 1)])).toBe('新对话')
    // 与旧实现一致：只看第一条 user 气泡；它若为空，不再向后寻找其它 user 消息。
    expect(deriveConversationTitle(undefined, [
      message('u1', 'user', '   ', 1),
      message('u2', 'user', '后面的有效消息', 2),
    ])).toBe('新对话')
  })
})

describe('resolveConversationUpdatedAt', () => {
  it('uses the maximum of index modifiedAt, the createdAt fallback and the last bubble time', () => {
    const last = message('a1', 'assistant', '最新', 3000)
    expect(resolveConversationUpdatedAt({ modifiedAt: 5000 }, 2000, [last])).toBe(5000)
    expect(resolveConversationUpdatedAt({ modifiedAt: 0 }, 2000, [last])).toBe(3000)
    expect(resolveConversationUpdatedAt({ modifiedAt: 1000 }, 2000, [last])).toBe(3000)
    expect(resolveConversationUpdatedAt({ modifiedAt: 1000 }, 2000, [])).toBe(2000)
    expect(resolveConversationUpdatedAt({ modifiedAt: 4000 }, 2000, [last])).toBe(4000)
  })

  it('only considers the last bubble time, matching the original hydration contract', () => {
    const messages = [
      message('old-future', 'user', '较早但时间更晚', 9000),
      message('last', 'assistant', '最后一条', 1000),
    ]
    expect(resolveConversationUpdatedAt({ modifiedAt: 2000 }, 2000, messages)).toBe(2000)
  })
})

describe('compareConversationsNewestFirst', () => {
  it('orders by updatedAt desc, then createdAt desc, then id asc', () => {
    const items = [
      { id: 'b', updatedAt: 100, createdAt: 10 },
      { id: 'a', updatedAt: 100, createdAt: 10 },
      { id: 'c', updatedAt: 100, createdAt: 20 },
      { id: 'd', updatedAt: 200, createdAt: 1 },
      { id: 'e', updatedAt: 100, createdAt: 10 },
    ]
    expect([...items].sort(compareConversationsNewestFirst).map(item => item.id)).toEqual(['d', 'c', 'a', 'b', 'e'])
    expect(compareConversationsNewestFirst(items[0], items[0])).toBe(0)
  })
})

describe('buildConversationView', () => {
  it('projects record fields, resolved session config and assistant type into the interface shape', () => {
    const messages = [
      message('u1', 'user', '你好', 4000),
      message('a1', 'assistant', '回复', 5000),
    ]
    const source = record({
      id: 'architect-1',
      name: '显式标题',
      values: {
        vela: { 'session-config': { modelId: 'prof-x', thinkingLevel: 'high', assistantType: 'writer' } },
      },
    })

    const view = buildConversationView(source, messages)
    expect(view).toEqual({
      id: 'architect-1',
      title: '显式标题',
      messages,
      createdAt: 1000,
      updatedAt: 5000,
      mode: 'planning',
      modelId: 'prof-x',
      thinkingLevel: 'high',
      assistantType: 'writer',
    })
    expect(view.messages).toBe(messages)
  })

  it('lets an injected config override record values and derives assistantType from the id when unset', () => {
    const view = buildConversationView(
      record({ id: 'review-7', name: undefined, values: undefined }),
      [message('u1', 'user', '  待审的  文本  ', 3000)],
      { config: { modelId: 'prof-override', thinkingLevel: 'off' } },
    )
    expect(view).toMatchObject({
      id: 'review-7',
      title: '待审的 文本',
      modelId: 'prof-override',
      thinkingLevel: 'off',
      assistantType: 'review',
    })
    expect(view.assistantType).toBe('review')
  })

  it('derives assistantType from known conversation id prefixes or falls back to general', () => {
    const config = { modelId: null, thinkingLevel: null }
    expect(buildConversationView(record({ id: 'blueprint-1', values: undefined }), [], { config }).assistantType)
      .toBe('blueprint')
    expect(buildConversationView(record({ id: 'writer-1', values: undefined }), [], { config }).assistantType)
      .toBe('writer')
    expect(buildConversationView(record({ id: 'plain-id', values: undefined }), [], { config }).assistantType)
      .toBe('general')
  })

  it('uses the injected clock only when createdAt is falsy, without overriding other timestamps', () => {
    const messages = [message('u1', 'user', '标题', 500)]
    const config = { modelId: null, thinkingLevel: null }

    const fallbackClock = buildConversationView(
      record({ createdAt: 0, modifiedAt: 0, name: undefined }),
      messages,
      { config, now: 123_456 },
    )
    expect(fallbackClock.createdAt).toBe(123_456)
    expect(fallbackClock.updatedAt).toBe(123_456)

    const modifiedWins = buildConversationView(
      record({ createdAt: 0, modifiedAt: 999_999, name: undefined }),
      messages,
      { config, now: 123_456 },
    )
    expect(modifiedWins.createdAt).toBe(123_456)
    expect(modifiedWins.updatedAt).toBe(999_999)
  })
})

describe('hydrateConversationRecord', () => {
  it('returns an empty default conversation when the durable storage directory is missing or unsafe', async () => {
    const durableRoot = path.resolve(os.tmpdir(), 'vela-conversation-hydration-missing-root')
    const missing = await hydrateConversationRecord(durableRoot, record())
    expect(missing).toEqual({
      id: 'conv-1',
      title: '新对话',
      messages: [],
      createdAt: 1000,
      updatedAt: 2000,
      mode: 'planning',
      modelId: null,
      thinkingLevel: null,
      assistantType: 'general',
    })

    const escaped = await hydrateConversationRecord(durableRoot, record({ storageDir: path.join('..', 'outside'), name: '带名字' }))
    expect(escaped.messages).toEqual([])
    expect(escaped.title).toBe('带名字')
    expect(escaped.updatedAt).toBe(2000)
  })
})
