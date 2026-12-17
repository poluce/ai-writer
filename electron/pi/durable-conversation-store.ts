import { createHash } from 'node:crypto'
import fsp from 'node:fs/promises'
import path from 'node:path'

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context'
import { createModels } from '@earendil-works/pi-ai'
import {
  AssistantEntry,
  Harness,
  ROOT_CONVERSATION_ID,
  ToolResultEntry,
  UserEntry,
  createRegistry,
  type Cursor,
  type EntryRecord,
} from '@earendil-works/pi-durable'
import { openNodeJsonlStorage } from '@earendil-works/pi-durable/storage/jsonl/node'

import type { DurableMessagePlan } from './durable-entry-mapping'

/** 每个 Vela 会话独立一目录的 durable 存储根（`.vela/agent-durable`）。 */
export const DURABLE_SESSIONS_DIR = 'agent-durable'

/** 侧车元数据索引的文件名与版本。 */
export const DURABLE_INDEX_FILE = 'index.json'
export const DURABLE_INDEX_VERSION = 1

/** `{ [namespace]: { [key]: value } }`，与旧 Pi harness 的 Value 地址模型对应。 */
export type DurableConversationValues = Record<string, Record<string, unknown>>

/**
 * 侧车索引里每个 Vela 会话的元数据记录。transcript 条目全部在 `storageDir` 指向的
 * pi-durable JSONL 存储里，索引只保存名称、配置值、时间与迁移来源。
 */
export interface DurableConversationRecord {
  id: string
  /** 会话存储目录；相对 durable 根目录的目录名（也兼容绝对路径）。 */
  storageDir: string
  createdAt: number
  modifiedAt: number
  cwd?: string
  name?: string
  values?: DurableConversationValues
  /** 迁移来源的旧 v4 会话文件（绝对路径）；删除时一并清理，避免重新导入。 */
  legacySources?: string[]
}

export interface DurableConversationMetadata {
  id: string
  createdAt: number
  modifiedAt?: number
  cwd?: string
}

/** `DurableConversationSession` 与所属 store 之间的窄接口。 */
export interface DurableConversationSessionHost {
  isStoreClosed(): boolean
  readRecord(conversationId: string): Promise<DurableConversationRecord | undefined>
  updateRecord(
    conversationId: string,
    change: (record: DurableConversationRecord) => DurableConversationRecord | undefined,
  ): Promise<DurableConversationRecord | undefined>
}

export interface DurableConversationSessionInit {
  readonly record: DurableConversationRecord
  readonly durableRoot: string
  readonly host: DurableConversationSessionHost
}

const WINDOWS_RESERVED_NAME = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i

function shortHash(value: string): string {
  return createHash('sha256').update(value).digest('hex').slice(0, 12)
}

/**
 * 从 Vela 会话 id 推导确定性的安全目录名：
 * - 普通 id（字母数字、`-`、`_`）原样作为目录名；
 * - 路径分隔符、Windows 保留字符、控制字符做百分号编码；
 * - 末尾的点编码为 `%2E`（Windows 不允许目录以点结尾）；
 * - 过长时截断并附加 id 的短哈希；Windows 保留设备名加 `_` 前缀。
 */
export function safeDurableStorageDirName(conversationId: string): string {
  let encoded: string
  try {
    encoded = encodeURIComponent(conversationId)
  } catch {
    encoded = Buffer.from(conversationId, 'utf8').toString('hex')
  }
  encoded = encoded.replace(/\*/g, '%2A')
  encoded = encoded.replace(/\.+$/, match => '%2E'.repeat(match.length))
  if (!encoded) encoded = '_conversation'
  if (WINDOWS_RESERVED_NAME.test(encoded)) encoded = `_${encoded}`
  if (encoded.length > 120) encoded = `${encoded.slice(0, 96)}-${shortHash(conversationId)}`
  return encoded
}

/**
 * 把索引里的 storageDir 解析为 durable 根目录内的绝对路径；越界或非法时返回 null。
 * 相对目录名按 durableRoot 解析，也兼容旧索引里记录的绝对路径。
 */
export function resolveDurableStorageDir(durableRoot: string, storageDir: string): string | null {
  if (!storageDir || storageDir.includes('\0')) return null
  const root = path.resolve(durableRoot)
  const candidate = path.isAbsolute(storageDir) ? path.resolve(storageDir) : path.resolve(root, storageDir)
  const relative = path.relative(root, candidate)
  if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) return null
  return candidate
}

/**
 * 生成一个未被索引中其它会话占用的存储目录名。常规情况下就是
 * `safeDurableStorageDirName(id)`；大小写不敏感重名（Windows）时附加 id 短哈希。
 */
export function chooseDurableStorageDirName(
  conversationId: string,
  records: Iterable<Pick<DurableConversationRecord, 'storageDir'>>,
): string {
  const used = new Set<string>()
  for (const record of records) used.add(record.storageDir.toLowerCase())
  const base = safeDurableStorageDirName(conversationId)
  if (!used.has(base.toLowerCase())) return base
  const hashed = `${base.slice(0, 96)}-${shortHash(conversationId)}`
  if (!used.has(hashed.toLowerCase())) return hashed
  for (let suffix = 2; suffix < 10_000; suffix += 1) {
    const candidate = `${hashed}-${suffix}`
    if (!used.has(candidate.toLowerCase())) return candidate
  }
  throw new Error(`Cannot allocate a durable storage directory for conversation ${conversationId}`)
}

function nextModifiedAt(record: DurableConversationRecord, now: number = Date.now()): number {
  return Math.max(now, record.modifiedAt ?? 0, record.createdAt ?? 0)
}

function withNamespaceValue(
  values: DurableConversationValues,
  namespace: string,
  bucket: Record<string, unknown> | undefined,
): DurableConversationValues {
  const entries = Object.entries(values).filter(([key]) => key !== namespace)
  if (bucket && Object.keys(bucket).length > 0) entries.push([namespace, bucket])
  return Object.fromEntries(entries) as DurableConversationValues
}

function lookupValue(
  values: DurableConversationValues | undefined,
  name: { namespace: string; key: string },
): { found: true; value: unknown } | { found: false } {
  if (!values || !Object.prototype.hasOwnProperty.call(values, name.namespace)) return { found: false }
  const bucket = values[name.namespace]
  if (!bucket || typeof bucket !== 'object' || Array.isArray(bucket)) return { found: false }
  if (!Object.prototype.hasOwnProperty.call(bucket, name.key)) return { found: false }
  return { found: true, value: bucket[name.key] }
}

/**
 * 一个 Vela 会话的 durable 存储门面（`AgentConversationStore.open()` 返回并缓存的对象）。
 *
 * 它本身不持有 Harness：名称与配置值只读写侧车索引，transcript 由调用方用
 * `storageDir` 打开自己的 pi-durable 存储/Harness 读写。`close()` 幂等；
 * 关闭后或所属 store 关闭后的写入为 no-op（不会复活已删除的记录）。
 */
export class DurableConversationSession {
  /** Vela 会话 id。 */
  readonly id: string
  /** 该会话的 pi-durable JSONL 存储目录（绝对路径）。 */
  readonly storageDir: string
  private readonly host: DurableConversationSessionHost
  private last: DurableConversationRecord
  private closed = false

  constructor(init: DurableConversationSessionInit) {
    const storageDir = resolveDurableStorageDir(init.durableRoot, init.record.storageDir)
    if (!storageDir) {
      throw new Error(`Invalid durable conversation storage dir: ${init.record.storageDir}`)
    }
    this.id = init.record.id
    this.storageDir = storageDir
    this.host = init.host
    this.last = init.record
  }

  get isClosed(): boolean {
    return this.closed
  }

  get metadata(): DurableConversationMetadata {
    return {
      id: this.last.id,
      createdAt: this.last.createdAt,
      ...(this.last.modifiedAt !== undefined ? { modifiedAt: this.last.modifiedAt } : {}),
      ...(this.last.cwd !== undefined ? { cwd: this.last.cwd } : {}),
    }
  }

  async getName(context?: unknown): Promise<string | undefined> {
    void context
    const record = await this.host.readRecord(this.id)
    if (record) {
      this.last = record
      return record.name
    }
    return this.last.name
  }

  async setName(name: string, context?: unknown): Promise<void> {
    void context
    if (this.closed || this.host.isStoreClosed()) return
    const updated = await this.host.updateRecord(this.id, record => ({
      ...record,
      name,
      modifiedAt: nextModifiedAt(record),
    }))
    if (updated) this.last = updated
  }

  async getValue<T = unknown>(
    name: { namespace: string; key: string },
    context?: unknown,
  ): Promise<{ value: T } | undefined> {
    void context
    const live = await this.host.readRecord(this.id)
    if (live) this.last = live
    const found = lookupValue((live ?? this.last).values, name)
    return found.found ? { value: found.value as T } : undefined
  }

  async setValue<T = unknown>(
    name: { namespace: string; key: string },
    value: T,
    context?: unknown,
  ): Promise<void> {
    void context
    if (this.closed || this.host.isStoreClosed()) return
    const updated = await this.host.updateRecord(this.id, record => {
      const bucket: Record<string, unknown> = { ...(record.values?.[name.namespace] ?? {}) }
      if (value === undefined) {
        delete bucket[name.key]
      } else {
        Object.defineProperty(bucket, name.key, {
          value,
          enumerable: true,
          configurable: true,
          writable: true,
        })
      }
      const values = withNamespaceValue(record.values ?? {}, name.namespace, bucket)
      const next: DurableConversationRecord = {
        ...record,
        modifiedAt: nextModifiedAt(record),
      }
      if (Object.keys(values).length > 0) next.values = values
      else delete next.values
      return next
    })
    if (updated) this.last = updated
  }

  async close(context?: unknown): Promise<void> {
    void context
    this.closed = true
  }
}

/**
 * 只读读取一个 durable 会话的所有根会话条目（提交顺序，最早在前）。
 * 目录不存在、尚未创建根会话或读取失败时返回空数组，绝不写盘。
 */
export async function readDurableConversationEntries(storageDir: string): Promise<EntryRecord[]> {
  let stat: Awaited<ReturnType<typeof fsp.stat>>
  try {
    stat = await fsp.stat(storageDir)
  } catch {
    return []
  }
  if (!stat.isDirectory()) return []

  // readOnly 的 JSONL 打开不会截断/修复文件，可与另一个持写锁的 Harness 并存。
  const storage = await openNodeJsonlStorage(storageDir, BACKGROUND_CONTEXT, { readOnly: true })
  try {
    const harness = await Harness.open(
      storage,
      { models: createModels(), registry: createRegistry(), readOnly: true },
      BACKGROUND_CONTEXT,
    )
    try {
      // 只读 Harness 上 `root()` 会在根会话不存在时尝试写入并抛 ReadOnlySession；
      // 因此这里用 `conversation(ROOT_CONVERSATION_ID)` 纯查询。
      const conversation = await harness.conversation(ROOT_CONVERSATION_ID, BACKGROUND_CONTEXT)
      if (!conversation) return []
      const entries: EntryRecord[] = []
      let cursor: Cursor | undefined
      for (let pageIndex = 0; pageIndex < 100_000; pageIndex += 1) {
        const page = await conversation.entries({ order: 'ascending' }, 1000, cursor, BACKGROUND_CONTEXT)
        entries.push(...page.items)
        if (!page.next) break
        cursor = page.next
      }
      return entries
    } finally {
      await harness.close(BACKGROUND_CONTEXT).catch(() => undefined)
    }
  } finally {
    await storage.close(BACKGROUND_CONTEXT).catch(() => undefined)
  }
}

/**
 * 初始化一个会话的 pi-durable JSONL 存储：创建根会话，并把迁移来的旧消息作为一个
 * 原子提交追加进去。调用方负责选择目录（以及清理同名的孤儿目录）。
 */
export async function initializeDurableConversationStorage(
  storageDir: string,
  plans: readonly DurableMessagePlan[] = [],
): Promise<void> {
  await fsp.mkdir(storageDir, { recursive: true })
  const storage = await openNodeJsonlStorage(storageDir, BACKGROUND_CONTEXT)
  try {
    const harness = await Harness.open(
      storage,
      { models: createModels(), registry: createRegistry() },
      BACKGROUND_CONTEXT,
    )
    try {
      const conversation = await harness.root(BACKGROUND_CONTEXT)
      if (plans.length > 0) {
        await conversation.commit(async tx => {
          for (const plan of plans) {
            if (plan.kind === 'user') {
              await tx.appendEntry(UserEntry, conversation.id, { model: [plan.message] })
            } else if (plan.kind === 'assistant') {
              await tx.appendEntry(AssistantEntry, conversation.id, { model: [plan.message] })
            } else {
              await tx.appendEntry(ToolResultEntry, conversation.id, {
                model: [plan.message],
                data: { diagnostics: [] },
              })
            }
          }
        }, BACKGROUND_CONTEXT)
      }
    } finally {
      await harness.close(BACKGROUND_CONTEXT).catch(() => undefined)
    }
  } finally {
    await storage.close(BACKGROUND_CONTEXT).catch(() => undefined)
  }
}
