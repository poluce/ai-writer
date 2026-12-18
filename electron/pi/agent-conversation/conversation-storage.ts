import fsp from 'node:fs/promises'

import { logFailure } from '../../../src/shared/fail-log'
import {
  chooseDurableStorageDirName,
  initializeDurableConversationStorage,
  resolveDurableStorageDir,
  type DurableConversationRecord,
} from '../durable-conversation-store'
import type { DurableMessagePlan } from '../durable-entry-mapping'
import { createDurableConversationRecord, type RecordCreationMetadata } from './conversation-record'
import type { ConversationIndexRepository } from './durable-conversation-index'

async function pathExists(target: string): Promise<boolean> {
  try {
    await fsp.stat(target)
    return true
  } catch {
    return false
  }
}

/**
 * durable 会话存储目录（`<durableRoot>/<storageDir>/`）的供给边界：
 * - `ensurePresent`：索引已有记录但目录被外部清掉时，补建空的 durable 存储（不覆盖已有数据）；
 * - `create`：清掉同名无主目录、初始化 JSONL 存储并写入索引记录；任何一步失败都回滚目录，
 *   保证不会留下未登记的半成品，也不会覆盖其它 store 实例抢先写入的同 id 记录；
 * - `remove`：删除会话时尽力清理存储目录，失败只记录日志（索引记录已先行移除）。
 *
 * 目录分配/索引提交的串行化由调用方（store 的变更队列）与索引仓储自己的锁负责。
 */
export class DurableConversationStorage {
  constructor(
    private readonly durableRoot: string,
    private readonly index: Pick<ConversationIndexRepository, 'readAll' | 'insertIfAbsent'>,
  ) {}

  /** 索引里已有记录但存储目录缺失时补建空的根会话；失败只记录日志，不抛出。 */
  async ensurePresent(record: DurableConversationRecord, conversationId: string): Promise<void> {
    const storageDir = resolveDurableStorageDir(this.durableRoot, record.storageDir)
    if (!storageDir || await pathExists(storageDir)) return
    try {
      await initializeDurableConversationStorage(storageDir)
    } catch (error) {
      logFailure('Agent', 'failed to recreate durable conversation storage', error, { conversationId })
    }
  }

  /**
   * 创建 durable 存储（清掉同名无主目录后重新初始化），再写入索引记录。
   * 索引写失败时回滚目录，保证不会留下未登记的半成品。
   */
  async create(
    conversationId: string,
    plans: readonly DurableMessagePlan[],
    metadata: RecordCreationMetadata,
  ): Promise<DurableConversationRecord> {
    const snapshot = await this.index.readAll()
    const storageDir = chooseDurableStorageDirName(conversationId, snapshot.values())
    const absoluteDir = resolveDurableStorageDir(this.durableRoot, storageDir)
    if (!absoluteDir) {
      throw new Error(`Cannot resolve durable storage directory for conversation ${conversationId}`)
    }
    // 索引里没有任何记录引用这个名字；同名目录只可能是上次崩溃留下的孤儿或大小写冲突外的残留。
    await fsp.rm(absoluteDir, { recursive: true, force: true })
    try {
      await initializeDurableConversationStorage(absoluteDir, plans)
    } catch (error) {
      await fsp.rm(absoluteDir, { recursive: true, force: true }).catch(() => undefined)
      throw error
    }

    const record = createDurableConversationRecord(conversationId, storageDir, metadata)
    try {
      const saved = await this.index.insertIfAbsent(record)
      if (saved.storageDir !== storageDir) {
        // 另一个 store 实例抢先创建了同 id 记录；丢弃我们刚建的无主目录。
        await fsp.rm(absoluteDir, { recursive: true, force: true }).catch(() => undefined)
      }
      return saved
    } catch (error) {
      await fsp.rm(absoluteDir, { recursive: true, force: true }).catch(() => undefined)
      throw error
    }
  }

  /** 删除 durable 存储目录；非法/越界的 storageDir 不解析，失败只记录日志。 */
  async remove(record: DurableConversationRecord, conversationId: string): Promise<void> {
    const storageDir = resolveDurableStorageDir(this.durableRoot, record.storageDir)
    if (!storageDir) return
    try {
      await fsp.rm(storageDir, { recursive: true, force: true })
    } catch (error) {
      logFailure('Agent', 'failed to remove durable conversation storage', error, { conversationId, storageDir })
    }
  }
}
