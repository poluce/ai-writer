import type { AgentMessage } from '@earendil-works/pi-agent-core'
import type { AssistantMessage, ToolResultMessage, UserMessage } from '@earendil-works/pi-ai'
import type { EntryRecord } from '@earendil-works/pi-durable'

import type { PiSessionEntry } from './agent-conversation/session-entry'

/**
 * pi-durable 会话条目与界面折叠条目之间的映射。
 *
 * durable 的 `pi.user` / `pi.assistant` / `pi.tool-result` 条目先还原成
 * `PiSessionEntry`（`foldEntriesToMessages` 消费的形状），再交给折叠逻辑生成 UI 气泡。
 * `pi.system`、`pi.compaction`、`pi.reset` 等非展示条目会被忽略。
 */
export type DurableMessagePlan =
  | { readonly kind: 'user'; readonly message: UserMessage }
  | { readonly kind: 'assistant'; readonly message: AssistantMessage }
  | { readonly kind: 'toolResult'; readonly message: ToolResultMessage }

const DURABLE_MESSAGE_KINDS = new Map<string, 'user' | 'assistant' | 'toolResult'>([
  ['pi.user', 'user'],
  ['pi.assistant', 'assistant'],
  ['pi.tool-result', 'toolResult'],
])

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function finiteNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

/**
 * durable 条目 -> 折叠用的 `PiSessionEntry`。仅保留消息类条目；id 取 durable 条目的数字 id 的
 * 十进制字符串，seq 使用读取顺序（即 durable 的提交顺序）。`fallbackTimestamp` 用于
 * 消息自身缺少 timestamp 的数据（取会话 createdAt）。
 */
export function durableEntryToSessionEntry(
  entry: EntryRecord,
  fallbackTimestamp = 0,
  seq = 0,
): PiSessionEntry | null {
  const expectedRole = DURABLE_MESSAGE_KINDS.get(entry.kind)
  if (!expectedRole) return null
  const message = Array.isArray(entry.model) ? entry.model[0] : undefined
  if (!isRecord(message) || message.role !== expectedRole) return null
  const timestamp = finiteNumber(message.timestamp) ?? fallbackTimestamp
  return {
    id: String(entry.id),
    type: 'message',
    message: message as unknown as AgentMessage,
    timestamp,
    seq,
  }
}

export function durableEntriesToSessionEntries(
  entries: readonly EntryRecord[],
  fallbackTimestamp = 0,
): PiSessionEntry[] {
  const mapped: PiSessionEntry[] = []
  for (const entry of entries) {
    const mappedEntry = durableEntryToSessionEntry(entry, fallbackTimestamp, mapped.length)
    if (mappedEntry) mapped.push(mappedEntry)
  }
  return mapped
}
