import { describe, expect, it } from 'vitest'

import type { PiSessionEntry } from '../../../../../../electron/pi/agent-conversation/session-entry'
import { foldEntriesToMessages } from '../../../../../../electron/pi/agent-conversation/entry-folding'

type RawMessage = Record<string, unknown>

function entry(
  id: string,
  seq: number | undefined,
  timestamp: number,
  message: RawMessage,
): PiSessionEntry {
  return {
    id,
    type: 'message',
    message: message as unknown as PiSessionEntry['message'],
    timestamp,
    ...(seq !== undefined ? { seq } : {}),
  }
}

const WRAPPED_AUTHOR_MESSAGE = [
  '<system_context>',
  '应用状态：当前小说项目已打开',
  '</system_context>',
  '',
  '<user_message>',
  '把开头改得更紧张',
  '</user_message>',
].join('\n')

describe('foldEntriesToMessages', () => {
  it('folds a user turn, assistant text and tool call, and its tool result into bubbles', () => {
    const folded = foldEntriesToMessages([
      entry('e-1', 1, 1000, { role: 'user', content: [{ type: 'text', text: '写大纲' }], timestamp: 1000 }),
      entry('e-2', 2, 1100, {
        role: 'assistant',
        content: [
          { type: 'text', text: '正在处理' },
          { type: 'toolCall', id: 'call-1', name: 'novel_config', arguments: { field: 'title' } },
        ],
        timestamp: 1100,
      }),
      entry('e-3', 3, 1200, {
        role: 'toolResult',
        toolCallId: 'call-1',
        toolName: 'novel_config',
        content: [{ type: 'text', text: '已保' }, { type: 'text', text: '存' }],
        details: { saved: true },
        isError: false,
        timestamp: 1200,
      }),
    ])

    expect(folded).toEqual([
      { id: 'e-1', role: 'user', content: '写大纲', createdAt: 1000 },
      {
        id: 'e-2',
        role: 'assistant',
        content: '正在处理',
        createdAt: 1100,
        toolCalls: [{
          id: 'call-1',
          toolName: 'novel_config',
          arguments: { field: 'title' },
          status: 'completed',
          result: '已保存',
          details: { saved: true },
          error: undefined,
          source: 'builtin',
        }],
      },
    ])
  })

  it('maps errored mcp results to failed tool calls and leaves unmatched calls completed without a result', () => {
    const folded = foldEntriesToMessages([
      entry('u-1', 1, 10, { role: 'user', content: '查资料', timestamp: 10 }),
      entry('a-1', 2, 20, {
        role: 'assistant',
        content: [
          { type: 'toolCall', id: 'mcp-1', name: 'mcp__search__find', arguments: undefined },
          { type: 'toolCall', id: 'pending-1', name: 'read_file' },
        ],
      }),
      // 回执即使出现在 assistant 条目之后，也会先被第一遍扫描收集。
      entry('t-1', 3, 30, {
        role: 'tool',
        toolCallId: 'mcp-1',
        toolName: 'mcp__search__find',
        content: '找不到资源',
        isError: true,
        details: { code: 'NOT_FOUND' },
      }),
    ])

    expect(folded).toHaveLength(2)
    const toolCalls = folded[1].toolCalls as Array<Record<string, unknown>>
    expect(toolCalls).toHaveLength(2)
    expect(toolCalls[0]).toEqual({
      id: 'mcp-1',
      toolName: 'mcp__search__find',
      arguments: {},
      status: 'failed',
      result: '找不到资源',
      details: { code: 'NOT_FOUND' },
      error: '找不到资源',
      source: 'mcp',
    })
    expect(toolCalls[1]).toEqual({
      id: 'pending-1',
      toolName: 'read_file',
      arguments: {},
      status: 'completed',
      result: undefined,
      details: undefined,
      error: undefined,
      source: 'builtin',
    })
  })

  it('merges consecutive assistant entries into one bubble and resets the merge on user messages', () => {
    const folded = foldEntriesToMessages([
      entry('u-1', 1, 100, { role: 'user', content: '帮我改稿', timestamp: 100 }),
      entry('a-1', 2, 110, {
        role: 'assistant',
        content: [
          { type: 'text', text: '先看大纲' },
          { type: 'toolCall', id: 'c1', name: 'novel_config', arguments: { field: 'title' } },
        ],
        timestamp: 110,
      }),
      entry('t-1', 3, 120, { role: 'toolResult', toolCallId: 'c1', content: 'ok' }),
      entry('a-2', 4, 130, {
        role: 'assistant',
        content: [
          { type: 'text', text: '大纲没问题' },
          { type: 'toolCall', id: 'c2', name: 'read_file', arguments: { path: 'x' } },
        ],
        timestamp: 130,
      }),
      entry('a-3', 5, 140, { role: 'assistant', content: [{ type: 'text', text: '改好了' }] }),
      entry('u-2', 6, 150, { role: 'user', content: '谢谢', timestamp: 150 }),
      entry('a-4', 7, 160, {
        role: 'assistant',
        content: [{ type: 'text', text: '第二回合' }],
        timestamp: 160,
      }),
    ])

    expect(folded.map(m => m.role)).toEqual(['user', 'assistant', 'user', 'assistant'])
    expect(folded[1]).toMatchObject({ id: 'a-1', content: '先看大纲\n\n大纲没问题\n\n改好了', createdAt: 110 })
    const toolCalls = folded[1].toolCalls as Array<Record<string, unknown>>
    expect(toolCalls.map(call => call.id)).toEqual(['c1', 'c2'])
    expect(toolCalls[0]).toMatchObject({ status: 'completed', result: 'ok' })
    expect(folded[3]).toMatchObject({ id: 'a-4', content: '第二回合', createdAt: 160 })
    expect(folded[3].toolCalls).toBeUndefined()
  })

  it('turns an assistant turn whose first entry has no text into a single bubble without a leading separator', () => {
    const folded = foldEntriesToMessages([
      entry('a-1', 1, 100, {
        role: 'assistant',
        content: [{ type: 'toolCall', id: 'c1', name: 'novel_config', arguments: {} }],
        timestamp: 100,
      }),
      entry('t-1', 2, 110, { role: 'toolResult', toolCallId: 'c1', content: 'ok' }),
      entry('a-2', 3, 120, { role: 'assistant', content: [{ type: 'text', text: '最终答复' }], timestamp: 120 }),
    ])

    expect(folded).toHaveLength(1)
    expect(folded[0]).toMatchObject({ id: 'a-1', content: '最终答复' })
    expect(folded[0].toolCalls).toHaveLength(1)
  })

  it('accepts string content for user and assistant messages and strips the app context envelope', () => {
    const folded = foldEntriesToMessages([
      entry('u-1', 1, 10, { role: 'user', content: WRAPPED_AUTHOR_MESSAGE, timestamp: 10 }),
      entry('a-1', 2, 20, { role: 'assistant', content: '收到', timestamp: 20 }),
    ])

    expect(folded).toHaveLength(2)
    expect(folded[0].content).toBe('把开头改得更紧张')
    expect(folded[1].content).toBe('收到')
  })

  it('sorts by seq first, then timestamp when seq is missing or tied, without mutating the input', () => {
    const input: PiSessionEntry[] = [
      entry('c', 3, 100, { role: 'user', content: [{ type: 'text', text: '第三句' }] }),
      entry('b', 2, 500, { role: 'user', content: [{ type: 'text', text: '第二句' }] }),
      entry('a', 1, 900, { role: 'user', content: [{ type: 'text', text: '第一句' }] }),
    ]
    const snapshot = input.map(item => item.id)

    const folded = foldEntriesToMessages(input)
    expect(folded.map(m => m.content)).toEqual(['第一句', '第二句', '第三句'])
    expect(input.map(item => item.id)).toEqual(snapshot)

    const withoutSeq = foldEntriesToMessages([
      entry('late', undefined, 300, { role: 'user', content: '晚' }),
      entry('early', undefined, 100, { role: 'user', content: '早' }),
      entry('tie-b', undefined, 200, { role: 'user', content: '并列 b' }),
      entry('tie-a', undefined, 200, { role: 'user', content: '并列 a' }),
    ])
    // 时间戳相同时保留入参相对顺序（Array.prototype.sort 稳定）。
    expect(withoutSeq.map(m => m.content)).toEqual(['早', '并列 b', '并列 a', '晚'])
  })

  it('skips non-message entries and missing timestamps fall back to the message timestamp or the clock', () => {
    const before = Date.now()
    const folded = foldEntriesToMessages([
      { id: 'raw', type: 'custom', timestamp: 50 } as unknown as PiSessionEntry,
      entry('u-1', 1, 0, { role: 'user', content: '用消息时间', timestamp: 1234 }),
      entry('a-1', 2, 0, { role: 'assistant', content: [{ type: 'text', text: '用当前时间' }] }),
      entry('u-2', 3, 2000, { role: 'user', content: ['忽略', { type: 'text', text: '数组文本' }] }),
    ])
    const after = Date.now()

    expect(folded.map(m => m.id)).toEqual(['u-1', 'a-1', 'u-2'])
    expect(folded[0].createdAt).toBe(1234)
    expect(folded[1].createdAt).toBeGreaterThanOrEqual(before)
    expect(folded[1].createdAt).toBeLessThanOrEqual(after)
    // 非文本 part 被跳过，其余 text part 按顺序拼接。
    expect(folded[2].content).toBe('数组文本')
  })
})
