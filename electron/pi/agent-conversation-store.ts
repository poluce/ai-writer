import path from 'node:path'

import type { PersistedAgentConversation } from '../../src/shared/agent-conversation-archive'
import { logFailure } from '../../src/shared/fail-log'
import { DIR_VELA_INTERNAL } from '../../src/shared/project-paths'
import {
  DURABLE_INDEX_FILE,
  DURABLE_SESSIONS_DIR,
  DurableConversationSession,
  type DurableConversationRecord,
  type DurableConversationSessionHost,
} from './durable-conversation-store'
import {
  compareConversationsNewestFirst,
  hydrateConversationRecord,
} from './agent-conversation/conversation-hydration'
import { DurableConversationStorage } from './agent-conversation/conversation-storage'
import { ConversationIndexRepository } from './agent-conversation/durable-conversation-index'
import { buildLegacyMigrationInput, readLegacySessionData } from './agent-conversation/legacy-migration'
import { LegacySessionScanner, type LegacyFileCandidate } from './agent-conversation/legacy-session-sources'
import { SerialTaskQueue } from './agent-conversation/serial-task-queue'

export {
  AGENT_LANE_NAME,
  InMemoryPiSessionRepo,
  MemorySessionRepo,
  PiSession,
  PiSessionBranch,
  VELA_SESSION_CONFIG,
  laneConfig,
} from './agent-session-store'
export type {
  MemorySessionRepoOptions,
  PiSessionEntry,
  PiSessionFileHeader,
  PiSessionFindEntriesOptions,
  PiSessionFormat,
  PiSessionMetadata,
  SessionValueName,
} from './agent-session-store'
export {
  DURABLE_INDEX_FILE,
  DURABLE_INDEX_VERSION,
  DURABLE_SESSIONS_DIR,
  DurableConversationSession,
  chooseDurableStorageDirName,
  initializeDurableConversationStorage,
  readDurableConversationEntries,
  resolveDurableStorageDir,
  safeDurableStorageDirName,
} from './durable-conversation-store'
export type {
  DurableConversationMetadata,
  DurableConversationRecord,
  DurableConversationSessionHost,
  DurableConversationValues,
} from './durable-conversation-store'
export { durableEntriesToLegacyEntries, durableEntryToLegacyEntry, legacyEntriesToDurablePlans } from './durable-entry-mapping'
export type { DurableMessagePlan, LegacyModelHint } from './durable-entry-mapping'
export { foldEntriesToMessages } from './agent-conversation/entry-folding'
export type { DurableConversationIndexFile } from './agent-conversation/index-schema'

/** 旧会话文件所在的一级目录名（项目内 `.vela` 下）。 */
export const SESSIONS_DIR = 'agent-sessions'

export interface AgentConversationStoreRoot {
  /** 旧会话文件根目录（迁移来源；新会话不再写这里）。 */
  sessionsRoot: string
  /** 这个 store 服务的项目根；决定新会话元数据里的 cwd 与默认回退值。 */
  cwd: string
}

/**
 * 助手会话仓储服务（单一真实数据源）：跟着打开的项目走。
 *
 * 新会话不再由应用自己写 JSONL，而是每个会话一个 pi-durable JSONL 存储目录：
 * `<project>/.vela/agent-durable/<确定性目录名>/`；元数据（名称、配置值、时间、
 * 迁移来源）在 `<project>/.vela/agent-durable/index.json`。旧 v4 会话仍在
 * `<project>/.vela/agent-sessions/`，首次被列出/打开时自动导入 durable 存储；
 * 旧文件只读不改，迁移完成后记录在 `legacySources`，不会重复导入。
 *
 * 这个类是公开门面，只负责生命周期编排（打开/关闭/列出/重命名/删除/迁移时机与并发去重）；
 * 索引读写与锁在 `agent-conversation/durable-conversation-index.ts`，旧文件发现/清理在
 * `legacy-session-sources.ts`，旧格式到 durable 的规范化在 `legacy-migration.ts`，
 * 消息折叠与展示水合在 `entry-folding.ts` / `conversation-hydration.ts`。
 * durable 存储目录的创建/补建/删除与回滚在 `conversation-storage.ts`。
 */
export class AgentConversationStore {
  private readonly cwd: string
  private readonly durableRoot: string
  private readonly index: ConversationIndexRepository
  private readonly storage: DurableConversationStorage
  private readonly legacyScanner: LegacySessionScanner
  private readonly mutations = new SerialTaskQueue()
  private readonly opened = new Map<string, DurableConversationSession>()
  private readonly pendingOpens = new Map<string, Promise<DurableConversationSession | null>>()
  private readonly pendingMigrations = new Map<string, Promise<void>>()
  private closed = false

  /** 助手会话存档落在当前项目内，跟随书一起备份/删除。 */
  static forProject(projectPath: string): AgentConversationStore {
    return new AgentConversationStore({
      sessionsRoot: path.join(projectPath, DIR_VELA_INTERNAL, SESSIONS_DIR),
      cwd: projectPath,
    })
  }

  constructor(root: AgentConversationStoreRoot) {
    this.cwd = root.cwd
    const sessionsRoot = path.resolve(root.sessionsRoot)
    // durable 根是旧 sessionsRoot 的兄弟目录：`.vela/agent-sessions` -> `.vela/agent-durable`。
    this.durableRoot = path.join(path.dirname(sessionsRoot), DURABLE_SESSIONS_DIR)
    this.index = new ConversationIndexRepository({
      durableRoot: this.durableRoot,
      indexFile: path.join(this.durableRoot, DURABLE_INDEX_FILE),
      isClosed: () => this.closed,
    })
    this.storage = new DurableConversationStorage(this.durableRoot, this.index)
    this.legacyScanner = new LegacySessionScanner(sessionsRoot)
  }

  /**
   * 取这个对话的 durable 会话门面；`create` 为真时没有记录就新建 durable 记录与存储目录
   * （并在旧 v4 会话存在时优先迁移旧会话）。找不到（且不创建）或读写失败时返回 null。
   */
  open(conversationId: string, options: { create?: boolean } = {}): Promise<DurableConversationSession | null> {
    if (this.closed) return Promise.resolve(null)
    const cached = this.opened.get(conversationId)
    if (cached) {
      if (!cached.isClosed) return Promise.resolve(cached)
      this.opened.delete(conversationId)
    }
    const pending = this.pendingOpens.get(conversationId)
    if (pending) return pending
    const task = this.openUncached(conversationId, options.create ?? false)
    const tracked = task.finally(() => {
      this.pendingOpens.delete(conversationId)
    })
    this.pendingOpens.set(conversationId, tracked)
    return tracked
  }

  /**
   * 忘掉一个已关闭的会话门面，让下一次 `open` 重新从索引/磁盘读取。
   * 调用方应先 `session.close()`（管理器在关闭 AgentSession 后调用）。
   */
  forget(conversationId: string): void {
    this.opened.delete(conversationId)
  }

  /**
   * 删除会话：关闭并丢弃门面，移除 durable 存储目录与索引记录，并清理记录在案的
   * 旧 v4 来源文件（以及当前仍存在的同 id 旧文件），确保不会在下次 list 时复活。
   */
  async delete(conversationId: string): Promise<void> {
    if (this.closed) return
    const cached = this.opened.get(conversationId)
    if (cached) {
      this.opened.delete(conversationId)
      try {
        await cached.close()
      } catch (error) {
        logFailure('Agent', 'failed to close conversation session before delete', error, { conversationId })
      }
    }
    const pending = this.pendingOpens.get(conversationId)
    if (pending) {
      try {
        await pending
      } catch {
        // open() already reports/logs its own failures.
      }
      this.opened.delete(conversationId)
    }
    if (this.closed) return
    try {
      await this.mutations.run(async () => {
        if (this.closed) return
        const record = await this.index.read(conversationId)
        const currentLegacy = await this.legacyScanner.scanCandidatesFor(conversationId)
        const legacyPaths = new Set<string>()
        for (const source of record?.legacySources ?? []) legacyPaths.add(path.resolve(source))
        for (const candidate of currentLegacy) legacyPaths.add(candidate.filePath)

        // 1. 先删旧文件：即使随后索引写盘失败，下一次 list 也不会把已删除的旧会话重新导入。
        await this.legacyScanner.removeSources(legacyPaths, conversationId)

        // 2. 从侧车索引移除记录（原子写盘）。
        if (record) {
          await this.index.removeIfPresent(conversationId)
          // 3. 删除 durable 存储目录。
          await this.storage.remove(record, conversationId)
        }
      })
    } catch (error) {
      logFailure('Agent', 'failed to delete conversation session', error, { conversationId })
    }
  }

  async close(): Promise<void> {
    if (this.closed) return
    this.closed = true
    for (const session of this.opened.values()) {
      try {
        await session.close()
      } catch (error) {
        logFailure('Agent', 'failed to close conversation session', error)
      }
    }
    this.opened.clear()
    this.index.reset()
  }

  /**
   * 扫描并还原所有会话：先把尚未迁移的旧 v4 会话导入 durable，再读取每个 durable
   * 存储里的 root 会话条目并折叠成 UI 消息，按最后修改/发言时间倒序排列。
   * 个别坏会话只会被跳过，不影响其它会话。
   */
  async listConversations(): Promise<PersistedAgentConversation[]> {
    if (this.closed) return []
    try {
      const initial = await this.index.readAll()
      const legacyGroups = await this.legacyScanner.scanGroups()
      for (const [conversationId, candidates] of legacyGroups) {
        if (this.closed) break
        if (initial.has(conversationId)) continue
        try {
          await this.migrateLegacyIfNeeded(conversationId, candidates)
        } catch (error) {
          logFailure('Agent', 'failed to migrate legacy conversation session', error, { conversationId })
        }
      }

      const records = await this.index.readAll()
      const conversations: PersistedAgentConversation[] = []
      for (const record of records.values()) {
        if (this.closed) break
        try {
          conversations.push(await hydrateConversationRecord(this.durableRoot, record))
        } catch (error) {
          logFailure('Agent', 'failed to hydrate session', error, { conversationId: record.id })
        }
      }
      conversations.sort(compareConversationsNewestFirst)
      return conversations
    } catch (error) {
      logFailure('Agent', 'failed to scan conversation sessions', error)
      return []
    }
  }

  /** 获取单个会话的完整消息树；旧 v4 会话会先自动迁移。 */
  async getConversation(conversationId: string): Promise<PersistedAgentConversation | null> {
    if (this.closed) return null
    const session = await this.open(conversationId, { create: false })
    if (!session) return null
    try {
      const record = await this.index.read(conversationId)
      if (!record) return null
      return await hydrateConversationRecord(this.durableRoot, record)
    } catch (error) {
      logFailure('Agent', 'failed to hydrate conversation', error, { conversationId })
      return null
    }
  }

  /** 重命名会话：只更新侧车索引里的名称（同时刷新 modifiedAt）；未知会话返回 false。 */
  async renameConversation(conversationId: string, title: string): Promise<boolean> {
    if (this.closed) return false
    const session = await this.open(conversationId, { create: false })
    if (!session) return false
    try {
      await session.setName(title)
      return true
    } catch (error) {
      logFailure('Agent', 'failed to rename conversation session', error, { conversationId })
      return false
    }
  }

  // ---------------------------------------------------------------------------
  // 打开 / 创建 / 迁移（编排）
  // ---------------------------------------------------------------------------

  private async openUncached(conversationId: string, create: boolean): Promise<DurableConversationSession | null> {
    try {
      if (!create) {
        const existing = await this.index.read(conversationId)
        if (existing) return this.wrap(existing)
        await this.migrateLegacyIfNeeded(conversationId)
        const migrated = await this.index.read(conversationId)
        return migrated ? this.wrap(migrated) : null
      }

      const record = await this.mutations.run(async () => {
        if (this.closed) return undefined
        const existing = await this.index.read(conversationId)
        if (existing) {
          // 索引已有记录但存储目录被外部清掉时，补建空的 durable 存储（不覆盖已有数据）。
          await this.storage.ensurePresent(existing, conversationId)
          return existing
        }
        const candidates = await this.legacyScanner.scanCandidatesFor(conversationId)
        if (candidates.length > 0) return this.migrateLegacySession(conversationId, candidates)
        return this.storage.create(conversationId, [], {
          createdAt: Date.now(),
          modifiedAt: Date.now(),
          cwd: this.cwd,
        })
      })
      if (!record || this.closed) return null
      return this.wrap(record)
    } catch (error) {
      logFailure('Agent', 'failed to open conversation session', error, { conversationId })
      return null
    }
  }

  private wrap(record: DurableConversationRecord): DurableConversationSession {
    const existing = this.opened.get(record.id)
    if (existing && !existing.isClosed) return existing
    const host: DurableConversationSessionHost = {
      isStoreClosed: () => this.closed,
      readRecord: conversationId => this.index.read(conversationId),
      updateRecord: (conversationId, change) => this.index.update(conversationId, change),
    }
    const session = new DurableConversationSession({ record, durableRoot: this.durableRoot, host })
    this.opened.set(record.id, session)
    return session
  }

  /**
   * 迁移一个旧 v4 会话：只读解析旧文件，把消息规范化成 durable 条目一次性提交到新
   * 存储目录，最后写侧车索引（含 legacySources）。任何一步失败都不会留下索引记录，
   * 下次访问会清理未完成的目录后重试；成功后旧文件保持原样，不再重复导入。
   */
  private async migrateLegacyIfNeeded(
    conversationId: string,
    knownCandidates?: readonly LegacyFileCandidate[],
  ): Promise<void> {
    if (this.closed) return
    const pending = this.pendingMigrations.get(conversationId)
    if (pending) {
      await pending
      return
    }
    const task = this.mutations.run(async () => {
      if (this.closed) return
      const existing = await this.index.read(conversationId)
      if (existing) return
      const candidates = knownCandidates ?? await this.legacyScanner.scanCandidatesFor(conversationId)
      if (candidates.length === 0) return
      await this.migrateLegacySession(conversationId, candidates)
    })
    const tracked = task.finally(() => {
      this.pendingMigrations.delete(conversationId)
    })
    this.pendingMigrations.set(conversationId, tracked)
    await tracked
  }

  private async migrateLegacySession(
    conversationId: string,
    candidates: readonly LegacyFileCandidate[],
  ): Promise<DurableConversationRecord> {
    const sorted = this.legacyScanner.sortCandidates(candidates)
    const preferred = sorted[0]
    if (!preferred) {
      throw new Error(`No legacy conversation file to migrate for ${conversationId}`)
    }

    const legacy = await readLegacySessionData(preferred, this.cwd)
    const { plans, metadata } = buildLegacyMigrationInput(legacy, sorted.map(candidate => candidate.filePath))
    return this.storage.create(conversationId, plans, metadata)
  }
}
