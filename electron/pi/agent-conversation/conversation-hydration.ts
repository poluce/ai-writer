import type { EntryRecord } from '@earendil-works/pi-durable'

import {
  assistantTypeFromConversationId,
  type PersistedAgentConversation,
  type PersistedAgentMessage,
} from '../../../src/shared/agent-conversation-archive'
import {
  readDurableConversationEntries,
  resolveDurableStorageDir,
  type DurableConversationRecord,
} from '../durable-conversation-store'
import { durableEntriesToSessionEntries } from '../durable-entry-mapping'
import { resolveConversationConfig, type ResolvedConversationConfig } from './conversation-config'
import { foldEntriesToMessages } from './entry-folding'

export interface ConversationViewOptions {
  /** 已解析的配置快照；省略时从 `record.values` 解析（纯数据，不读 transcript）。 */
  config?: ResolvedConversationConfig
  /** `record.createdAt` 缺失（为 0）时用于 created/updated 的时间基准；便于确定性测试。 */
  now?: number
}

/**
 * 会话标题：优先索引里显式保存的名称（非空白）；否则取第一条有内容的作者消息，
 * 折叠空白、截断到 24 个字符加省略号；都没有时回退“新对话”。
 */
export function deriveConversationTitle(name: string | undefined, messages: readonly PersistedAgentMessage[]): string {
  let title = name
  if (!title || !title.trim()) {
    const firstUserMsg = messages.find(m => m.role === 'user')
    if (firstUserMsg && firstUserMsg.content.trim()) {
      const clean = firstUserMsg.content.replace(/\s+/g, ' ').trim()
      title = clean.length > 24 ? `${clean.slice(0, 24)}…` : clean
    } else {
      title = '新对话'
    }
  }
  return title
}

/** 会话更新时间取索引 modifiedAt、createdAt 回退值与最后一条气泡时间的最大值。 */
export function resolveConversationUpdatedAt(
  record: Pick<DurableConversationRecord, 'modifiedAt'>,
  createdFallback: number,
  messages: readonly PersistedAgentMessage[],
): number {
  const lastMsgTime = messages.length > 0 ? messages[messages.length - 1].createdAt : 0
  return Math.max(record.modifiedAt || 0, createdFallback, lastMsgTime)
}

/** 列表展示顺序：更新时间倒序，其次创建时间倒序，最后 id 升序（保证确定性）。 */
export function compareConversationsNewestFirst(
  a: Pick<PersistedAgentConversation, 'updatedAt' | 'createdAt' | 'id'>,
  b: Pick<PersistedAgentConversation, 'updatedAt' | 'createdAt' | 'id'>,
): number {
  return (
    b.updatedAt - a.updatedAt
    || b.createdAt - a.createdAt
    || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
  )
}

/**
 * 把一条索引记录与已折叠好的气泡消息组合成前端展示的会话对象。
 * 纯函数：配置与“当前时间回退”均可注入，不访问磁盘。
 */
export function buildConversationView(
  record: DurableConversationRecord,
  messages: PersistedAgentMessage[],
  options: ConversationViewOptions = {},
): PersistedAgentConversation {
  const createdFallback = record.createdAt || (options.now ?? Date.now())
  const updatedAt = resolveConversationUpdatedAt(record, createdFallback, messages)
  const { modelId, thinkingLevel, assistantType: storedAssistantType } = options.config ?? resolveConversationConfig(record.values)
  const assistantType = storedAssistantType ?? assistantTypeFromConversationId(record.id)

  return {
    id: record.id,
    title: deriveConversationTitle(record.name, messages),
    messages,
    createdAt: createdFallback,
    updatedAt,
    mode: 'planning',
    modelId,
    thinkingLevel,
    assistantType,
  }
}

/**
 * 读取一个 durable 会话的根条目（只读、失败/缺失返回空）并投影成展示对象：
 * durable 条目先还原成折叠用的消息形状，再走既有折叠；pi.system / pi.compaction / pi.reset
 * 等非展示条目被忽略。存储目录缺失或非法时仍返回空消息的默认会话。
 */
export async function hydrateConversationRecord(
  durableRoot: string,
  record: DurableConversationRecord,
): Promise<PersistedAgentConversation> {
  let entries: EntryRecord[] = []
  const storageDir = resolveDurableStorageDir(durableRoot, record.storageDir)
  if (storageDir) {
    entries = await readDurableConversationEntries(storageDir)
  }
  const now = Date.now()
  const createdFallback = record.createdAt || now
  // durable 的 pi.user/pi.assistant/pi.tool-result 先还原成折叠用的消息形状，再走既有折叠逻辑；
  // 非展示条目在这里被忽略。
  const messages = foldEntriesToMessages(durableEntriesToSessionEntries(entries, createdFallback))
  return buildConversationView(record, messages, { now })
}
