import { randomUUID } from 'node:crypto'
import fsp from 'node:fs/promises'
import path from 'node:path'

import { logFailure } from '../../../src/shared/fail-log'
import { DURABLE_INDEX_FILE, type DurableConversationRecord } from '../durable-conversation-store'
import {
  formatConversationIndexFile,
  parseConversationIndex,
  serializeConversationIndexRecord,
} from './index-schema'
import { SerialTaskQueue } from './serial-task-queue'
import { errorCode } from './value-guards'

export interface ConversationIndexRepositoryInit {
  durableRoot: string
  indexFile: string
  /** store 已关闭时 update 变为 no-op；未提供视为始终可写。 */
  isClosed?: () => boolean
}

/**
 * 侧车索引（`<durableRoot>/index.json`）的持久化仓储：
 * - 所有索引读写都通过同一个串行锁（`SerialTaskQueue`）执行，避免并发读改写互相覆盖；
 * - 每次操作先重读磁盘；缺失视为空索引，损坏的索引先备份为 `index.corrupt-<ts>.json` 再从空开始；
 * - 写盘走同目录临时文件 + rename 原子替换，成功后才替换内存快照；失败会清理临时文件并抛出。
 *
 * 锁只覆盖索引文件 I/O，不覆盖 transcript（JSONL）或旧会话文件操作；调用方（store）的
 * 变更队列负责把这些操作与索引提交串行化。
 */
export class ConversationIndexRepository {
  readonly durableRoot: string
  readonly indexFile: string
  private readonly isClosed: () => boolean
  private readonly lock = new SerialTaskQueue()
  private records: Map<string, DurableConversationRecord> | null = null

  constructor(init: ConversationIndexRepositoryInit) {
    this.durableRoot = init.durableRoot
    this.indexFile = init.indexFile
    this.isClosed = init.isClosed ?? (() => false)
  }

  /** 丢弃内存快照（store 关闭时调用）；下一次读取会重新从磁盘加载。 */
  reset(): void {
    this.records = null
  }

  /** 在索引锁内从磁盘重读并返回所有记录的副本；I/O/解析失败向上抛出。 */
  async readAll(): Promise<Map<string, DurableConversationRecord>> {
    return this.lock.run(async () => {
      await this.refreshLocked()
      return new Map(this.records ?? [])
    })
  }

  /**
   * 在索引锁内重读并读取一条记录。未找到、store 已关闭或读取失败时返回 undefined；
   * 读取失败会记录日志（与原 store 的容错语义一致）。
   */
  async read(conversationId: string): Promise<DurableConversationRecord | undefined> {
    if (this.isClosed()) return undefined
    try {
      return await this.lock.run(async () => {
        await this.refreshLocked()
        return this.records?.get(conversationId)
      })
    } catch (error) {
      logFailure('Agent', 'failed to read durable conversation record', error, { conversationId })
      return undefined
    }
  }

  /**
   * 在索引锁内重读-修改-写回一条记录；记录不存在、store 已关闭时返回 undefined，
   * 未变化时返回当前值且不写盘；写入失败向上抛出。
   */
  async update(
    conversationId: string,
    change: (record: DurableConversationRecord) => DurableConversationRecord | undefined,
  ): Promise<DurableConversationRecord | undefined> {
    if (this.isClosed()) return undefined
    return this.lock.run(async () => {
      await this.refreshLocked()
      const current = this.records?.get(conversationId)
      if (!current) return undefined
      const changed = change(current)
      if (!changed) return current
      const next = new Map(this.records ?? [])
      next.set(conversationId, serializeConversationIndexRecord(changed))
      await this.persistLocked(next)
      return this.records?.get(conversationId)
    })
  }

  /**
   * 原子插入一条新记录；同 id 记录已存在（其它 store 实例抢先创建）时不覆盖并返回已存在记录。
   * 写入失败向上抛出。
   */
  async insertIfAbsent(record: DurableConversationRecord): Promise<DurableConversationRecord> {
    return this.lock.run(async () => {
      await this.refreshLocked()
      const existing = this.records?.get(record.id)
      if (existing) return existing
      const next = new Map(this.records ?? [])
      next.set(record.id, serializeConversationIndexRecord(record))
      await this.persistLocked(next)
      return this.records?.get(record.id) ?? serializeConversationIndexRecord(record)
    })
  }

  /** 原子移除一条记录；记录不存在时不写盘。写入失败向上抛出。 */
  async removeIfPresent(conversationId: string): Promise<void> {
    await this.lock.run(async () => {
      await this.refreshLocked()
      const current = this.records?.get(conversationId)
      if (!current) return
      const next = new Map(this.records ?? [])
      next.delete(conversationId)
      await this.persistLocked(next)
    })
  }

  /** 在索引锁内从磁盘重读 `index.json`；缺失视为空索引，损坏的索引备份后从空开始。 */
  private async refreshLocked(): Promise<void> {
    let text: string
    try {
      text = await fsp.readFile(this.indexFile, 'utf8')
    } catch (error) {
      if (errorCode(error) === 'ENOENT') {
        this.records = new Map()
        return
      }
      throw error
    }
    try {
      const parsed = JSON.parse(text) as unknown
      this.records = parseConversationIndex(parsed, this.durableRoot)
    } catch (error) {
      logFailure('Agent', 'failed to parse durable conversation index', error, { indexFile: this.indexFile })
      const backup = path.join(this.durableRoot, `index.corrupt-${Date.now()}.json`)
      try {
        await fsp.rename(this.indexFile, backup)
      } catch {
        // Best-effort backup; the index will be recreated on the next write.
      }
      this.records = new Map()
    }
  }

  /** 原子写索引：临时文件 + rename，成功后再替换内存快照。 */
  private async persistLocked(records: Map<string, DurableConversationRecord>): Promise<void> {
    await fsp.mkdir(this.durableRoot, { recursive: true })
    const { text, saved } = formatConversationIndexFile(records.values())
    const tempFile = path.join(this.durableRoot, `.${DURABLE_INDEX_FILE}.${process.pid}.${randomUUID().slice(0, 8)}.tmp`)
    try {
      await fsp.writeFile(tempFile, text, 'utf8')
      await fsp.rename(tempFile, this.indexFile)
    } catch (error) {
      await fsp.rm(tempFile, { force: true }).catch(() => undefined)
      throw error
    }
    this.records = saved
  }
}
