import type { AgentMessage } from '@earendil-works/pi-agent-core'
import type { AssistantMessage, StopReason, ToolResultMessage, Usage, UserMessage } from '@earendil-works/pi-ai'
import type { EntryRecord } from '@earendil-works/pi-durable'

import type { PiSessionEntry } from './agent-session-store'

/**
 * pi-durable 会话条目与 Vela 旧会话条目之间的双向映射。
 *
 * 读取方向：durable 的 `pi.user` / `pi.assistant` / `pi.tool-result` 条目先还原成旧的
 * `PiSessionEntry`（`foldEntriesToMessages` 消费的形状），再交给既有的折叠逻辑生成 UI 气泡。
 * `pi.system`、`pi.compaction`、`pi.reset` 等非展示条目会被忽略。
 *
 * 迁移方向：旧 v4 JSONL 里的 user / assistant / toolResult 消息被规范化为 pi-ai 的
 * 完整消息形状（补齐旧文件缺失的 assistant 元数据），再以对应的 durable 条目类型提交。
 */
export type DurableMessagePlan =
  | { readonly kind: 'user'; readonly message: UserMessage }
  | { readonly kind: 'assistant'; readonly message: AssistantMessage }
  | { readonly kind: 'toolResult'; readonly message: ToolResultMessage }

/** 旧会话配置里能提供给缺失 assistant 元数据的最小模型提示。 */
export interface LegacyModelHint {
  readonly provider?: string
  readonly modelId?: string
}

const DURABLE_MESSAGE_KINDS = new Map<string, 'user' | 'assistant' | 'toolResult'>([
  ['pi.user', 'user'],
  ['pi.assistant', 'assistant'],
  ['pi.tool-result', 'toolResult'],
])

const STOP_REASONS: readonly StopReason[] = [
  'pending',
  'stop',
  'length',
  'toolUse',
  'error',
  'aborted',
  'deferred',
]

/** 走查时忽略的 durable 条目 kind（保留常量便于测试与文档引用）。 */
export const NON_MESSAGE_DURABLE_ENTRY_KINDS = ['pi.system', 'pi.compaction', 'pi.reset'] as const

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function finiteNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

function nonEmptyString(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined
}

function finiteOrZero(value: unknown): number {
  return finiteNumber(value) ?? 0
}

function compareLegacyEntries(a: PiSessionEntry, b: PiSessionEntry): number {
  if (typeof a.seq === 'number' && typeof b.seq === 'number' && a.seq !== b.seq) {
    return a.seq - b.seq
  }
  return (a.timestamp || 0) - (b.timestamp || 0)
}

/**
 * durable 条目 -> 旧 `PiSessionEntry`。仅保留消息类条目；id 取 durable 条目的数字 id 的
 * 十进制字符串，seq 使用读取顺序（即 durable 的提交顺序）。`fallbackTimestamp` 用于
 * 消息自身缺少 timestamp 的老数据（取会话 createdAt）。
 */
export function durableEntryToLegacyEntry(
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

export function durableEntriesToLegacyEntries(
  entries: readonly EntryRecord[],
  fallbackTimestamp = 0,
): PiSessionEntry[] {
  const mapped: PiSessionEntry[] = []
  for (const entry of entries) {
    const legacy = durableEntryToLegacyEntry(entry, fallbackTimestamp, mapped.length)
    if (legacy) mapped.push(legacy)
  }
  return mapped
}

function normalizeContentParts(content: unknown): Array<Record<string, unknown>> {
  const rawParts: unknown[] = Array.isArray(content)
    ? content
    : typeof content === 'string'
      ? (content ? [{ type: 'text', text: content }] : [])
      : []
  const parts: Array<Record<string, unknown>> = []
  for (const raw of rawParts) {
    if (!isRecord(raw)) continue
    if (raw.type === 'text' && typeof raw.text === 'string') {
      parts.push({ ...raw, type: 'text', text: raw.text })
      continue
    }
    if (raw.type === 'image' && typeof raw.data === 'string' && typeof raw.mimeType === 'string') {
      parts.push({ ...raw, type: 'image', data: raw.data, mimeType: raw.mimeType })
      continue
    }
    // 个别旧记录没有 type 字段，但有可展示的 text。
    if (typeof raw.text === 'string') {
      parts.push({ type: 'text', text: raw.text })
    }
  }
  return parts
}

function normalizeUserContent(content: unknown): UserMessage['content'] {
  if (typeof content === 'string') return content
  return normalizeContentParts(content) as unknown as UserMessage['content']
}

function normalizeAssistantParts(content: unknown): Array<Record<string, unknown>> {
  const rawParts: unknown[] = Array.isArray(content)
    ? content
    : typeof content === 'string'
      ? [{ type: 'text', text: content }]
      : []
  const parts: Array<Record<string, unknown>> = []
  for (const raw of rawParts) {
    if (!isRecord(raw)) continue
    if (raw.type === 'text') {
      if (typeof raw.text === 'string') parts.push({ ...raw, type: 'text', text: raw.text })
      continue
    }
    if (raw.type === 'thinking') {
      if (typeof raw.thinking === 'string') parts.push({ ...raw, type: 'thinking', thinking: raw.thinking })
      continue
    }
    if (raw.type === 'toolCall') {
      parts.push({
        ...raw,
        type: 'toolCall',
        id: typeof raw.id === 'string' ? raw.id : String(raw.id ?? ''),
        name: typeof raw.name === 'string' ? raw.name : String(raw.name ?? ''),
        arguments: isRecord(raw.arguments) ? raw.arguments : {},
      })
    }
  }
  return parts
}

function normalizeUsage(raw: unknown): Usage {
  const usage = isRecord(raw) ? raw : {}
  const cost = isRecord(usage.cost) ? usage.cost : {}
  const input = finiteOrZero(usage.input)
  const output = finiteOrZero(usage.output)
  const cacheRead = finiteOrZero(usage.cacheRead)
  const cacheWrite = finiteOrZero(usage.cacheWrite)
  const normalized: Usage = {
    input,
    output,
    cacheRead,
    cacheWrite,
    totalTokens: finiteNumber(usage.totalTokens) ?? input + output + cacheRead + cacheWrite,
    cost: {
      input: finiteOrZero(cost.input),
      output: finiteOrZero(cost.output),
      cacheRead: finiteOrZero(cost.cacheRead),
      cacheWrite: finiteOrZero(cost.cacheWrite),
      total: finiteOrZero(cost.total),
    },
  }
  const reasoning = finiteNumber(usage.reasoning)
  if (reasoning !== undefined) normalized.reasoning = reasoning
  const imageOutput = finiteNumber(usage.imageOutput)
  if (imageOutput !== undefined) normalized.imageOutput = imageOutput
  const cacheWrite1h = finiteNumber(usage.cacheWrite1h)
  if (cacheWrite1h !== undefined) normalized.cacheWrite1h = cacheWrite1h
  if (typeof cost.totalFromProvider === 'boolean') normalized.cost.totalFromProvider = cost.totalFromProvider
  return normalized
}

function normalizeStopReason(value: unknown, fallback: StopReason): StopReason {
  return typeof value === 'string' && (STOP_REASONS as readonly string[]).includes(value)
    ? (value as StopReason)
    : fallback
}

/**
 * 旧 assistant 消息 -> pi-ai `AssistantMessage`。旧 v4 文件里常常只有 `role` / `content` /
 * `timestamp`，这里补齐 durable 模型上下文需要的 `api` / `provider` / `model` / `usage` /
 * `stopReason`；已存在的有效字段原样保留。
 */
export function normalizeLegacyAssistantMessage(
  raw: Record<string, unknown>,
  timestamp: number,
  hint?: LegacyModelHint,
): AssistantMessage {
  const content = normalizeAssistantParts(raw.content)
  const provider = nonEmptyString(raw.provider) ?? nonEmptyString(hint?.provider) ?? 'legacy'
  const model = nonEmptyString(raw.model) ?? nonEmptyString(hint?.modelId) ?? 'unknown'
  const api = nonEmptyString(raw.api) ?? 'legacy'
  const stopReason = normalizeStopReason(
    raw.stopReason,
    content.some(part => part.type === 'toolCall') ? 'toolUse' : 'stop',
  )
  return {
    ...raw,
    role: 'assistant',
    content: content as unknown as AssistantMessage['content'],
    api,
    provider,
    model,
    usage: normalizeUsage(raw.usage),
    stopReason,
    timestamp,
  } as unknown as AssistantMessage
}

function normalizeLegacyUserMessage(raw: Record<string, unknown>, timestamp: number): UserMessage {
  return {
    ...raw,
    role: 'user',
    content: normalizeUserContent(raw.content),
    timestamp,
  } as unknown as UserMessage
}

function normalizeLegacyToolResultMessage(raw: Record<string, unknown>, timestamp: number): ToolResultMessage {
  return {
    ...raw,
    role: 'toolResult',
    toolCallId: typeof raw.toolCallId === 'string' ? raw.toolCallId : String(raw.toolCallId ?? ''),
    toolName: typeof raw.toolName === 'string' ? raw.toolName : '',
    content: normalizeContentParts(raw.content) as unknown as ToolResultMessage['content'],
    isError: raw.isError === true,
    timestamp,
  } as unknown as ToolResultMessage
}

function legacyRoleOf(raw: Record<string, unknown>): 'user' | 'assistant' | 'toolResult' | null {
  if (raw.role === 'user') return 'user'
  if (raw.role === 'assistant') return 'assistant'
  if (raw.role === 'toolResult' || raw.role === 'tool') return 'toolResult'
  return null
}

/**
 * 旧 `PiSessionEntry[]`（任意顺序）-> 可按时间顺序提交到 durable 的条目计划。
 * 旧 loader 已按 seq 排序；这里再按同一口径（seq 优先，其次 timestamp）稳定排序。
 */
export function legacyEntriesToDurablePlans(
  entries: readonly PiSessionEntry[],
  options: { fallbackTimestamp?: number; modelHint?: LegacyModelHint } = {},
): DurableMessagePlan[] {
  const fallbackTimestamp = finiteNumber(options.fallbackTimestamp) ?? 0
  const sorted = [...entries].sort(compareLegacyEntries)
  const plans: DurableMessagePlan[] = []
  for (const entry of sorted) {
    if (!entry || entry.type !== 'message') continue
    const raw = isRecord(entry.message) ? (entry.message as unknown as Record<string, unknown>) : null
    if (!raw) continue
    const role = legacyRoleOf(raw)
    if (!role) continue
    const entryTimestamp = finiteNumber(entry.timestamp)
    const timestamp = entryTimestamp !== undefined && entryTimestamp > 0
      ? entryTimestamp
      : (finiteNumber(raw.timestamp) ?? fallbackTimestamp)
    if (role === 'user') {
      plans.push({ kind: 'user', message: normalizeLegacyUserMessage(raw, timestamp) })
    } else if (role === 'assistant') {
      plans.push({
        kind: 'assistant',
        message: normalizeLegacyAssistantMessage(raw, timestamp, options.modelHint),
      })
    } else {
      plans.push({ kind: 'toolResult', message: normalizeLegacyToolResultMessage(raw, timestamp) })
    }
  }
  return plans
}

/** 从旧会话的 `vela/session-config` 与 `pi.lane.config/main` 值里提取模型提示。 */
export function legacyModelHintFromConfig(velaConfig: unknown, laneConfigValue: unknown): LegacyModelHint | undefined {
  const vela = isRecord(velaConfig) ? velaConfig : undefined
  const lane = isRecord(laneConfigValue) ? laneConfigValue : undefined
  const laneModel = lane && isRecord(lane.model) ? lane.model : undefined
  const provider = nonEmptyString(laneModel?.provider)
  const modelId = nonEmptyString(laneModel?.modelId)
    ?? nonEmptyString(vela?.modelName)
    ?? nonEmptyString(vela?.modelId)
  if (!provider && !modelId) return undefined
  return {
    ...(provider !== undefined ? { provider } : {}),
    ...(modelId !== undefined ? { modelId } : {}),
  }
}
