import { randomUUID } from 'node:crypto'
import fsp from 'node:fs/promises'
import path from 'node:path'

import type { EntryRecord } from '@earendil-works/pi-durable'

import { DIR_VELA_INTERNAL } from '../../src/shared/project-paths'
import { logFailure } from '../../src/shared/fail-log'
import { MODELS_CONFIG_PATH, readJsonFile } from '../utils/config-utils'
import { isAssistantThinkingLevel, type AssistantThinkingLevel } from '../../src/shared/agent-runtime'
import { normalizeModelProfiles } from '../../src/shared/model-profile'
import type {
  AssistantType,
  PersistedAgentConversation,
  PersistedAgentMessage,
} from '../../src/shared/agent-conversation-archive'
import { assistantTypeFromConversationId, isAssistantType } from '../../src/shared/agent-conversation-archive'
import { extractAuthorMessageText } from '../../src/services/agent/l1-context'
import {
  AGENT_LANE_NAME,
  PiSession,
  VELA_SESSION_CONFIG,
  laneConfig,
  listPiSessionFiles,
  readPiSessionFileHeader,
  type PiSessionEntry,
  type PiSessionFileHeader,
} from './agent-session-store'
import {
  DURABLE_INDEX_FILE,
  DURABLE_INDEX_VERSION,
  DURABLE_SESSIONS_DIR,
  DurableConversationSession,
  chooseDurableStorageDirName,
  initializeDurableConversationStorage,
  readDurableConversationEntries,
  resolveDurableStorageDir,
  type DurableConversationRecord,
  type DurableConversationSessionHost,
  type DurableConversationValues,
} from './durable-conversation-store'
import {
  durableEntriesToLegacyEntries,
  legacyEntriesToDurablePlans,
  legacyModelHintFromConfig,
  type DurableMessagePlan,
} from './durable-entry-mapping'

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

/** 旧会话文件所在的一级目录名（项目内 `.vela` 下）。 */
export const SESSIONS_DIR = 'agent-sessions'

export interface AgentConversationStoreRoot {
  /** 旧会话文件根目录（迁移来源；新会话不再写这里）。 */
  sessionsRoot: string
  /** 这个 store 服务的项目根；决定新会话元数据里的 cwd 与默认回退值。 */
  cwd: string
}

interface LegacyFileCandidate {
  filePath: string
  header: PiSessionFileHeader
}

/** 侧车索引文件（`<durableRoot>/index.json`）的磁盘形状。 */
export interface DurableConversationIndexFile {
  version: typeof DURABLE_INDEX_VERSION
  conversations: Record<string, DurableConversationRecord>
}

interface RecordCreationMetadata {
  createdAt: number
  modifiedAt: number
  cwd?: string
  name?: string
  values?: DurableConversationValues
  legacySources?: string[]
}

interface ResolvedConversationConfig {
  modelId: string | null
  thinkingLevel: AssistantThinkingLevel | null
  assistantType?: AssistantType
}

/**
 * 将底层原始 Entry 事件列表折叠转换为符合前端展示的气泡消息结构。
 * 严格保持时间升序（最早消息在前，最新消息在后）。
 */
export function foldEntriesToMessages(entries: readonly PiSessionEntry[]): PersistedAgentMessage[] {
  // 必须严格按序列号/时间戳升序排序，杜绝底层倒序扫描带来的错位
  const sortedEntries = [...entries].sort((a, b) => {
    if (typeof a.seq === 'number' && typeof b.seq === 'number' && a.seq !== b.seq) {
      return a.seq - b.seq
    }
    return (a.timestamp || 0) - (b.timestamp || 0)
  })

  const foldedMessages: PersistedAgentMessage[] = []
  let currentAssistant: PersistedAgentMessage | null = null
  const toolResultsById = new Map<string, { text: string; isError?: boolean; details?: unknown }>()

  // 1. 收集所有 toolResult / tool 回执
  for (const it of sortedEntries) {
    if (it.type !== 'message') continue
    const m = it.message as unknown as Record<string, unknown>
    if (m.role === 'toolResult' || m.role === 'tool') {
      const toolCallId = String(m.toolCallId ?? '')
      let resultText = ''
      const content = m.content
      if (Array.isArray(content)) {
        for (const p of content) {
          if (p && typeof p === 'object' && 'text' in p && typeof p.text === 'string') {
            resultText += p.text
          }
        }
      } else if (typeof content === 'string') {
        resultText = content
      }
      toolResultsById.set(toolCallId, {
        text: resultText,
        isError: Boolean(m.isError),
        details: m.details,
      })
    }
  }

  // 2. 遍历消息条目还原 user 与 assistant
  for (const it of sortedEntries) {
    if (it.type !== 'message') continue
    const m = it.message as unknown as Record<string, unknown>
    const role = m.role
    const ts = it.timestamp || (typeof m.timestamp === 'number' ? m.timestamp : Date.now())
    const eid = it.id

    if (role === 'user') {
      currentAssistant = null
      let userText = ''
      const content = m.content
      if (Array.isArray(content)) {
        for (const p of content) {
          if (p && typeof p === 'object' && 'text' in p && typeof p.text === 'string') {
            userText += p.text
          }
        }
      } else if (typeof content === 'string') {
        userText = content
      }
      // 存档里是带 <system_context> 的完整消息；聊天记录只展示作者原文。
      foldedMessages.push({
        id: eid,
        role: 'user',
        content: extractAuthorMessageText(userText),
        createdAt: ts,
      })
    } else if (role === 'assistant') {
      let assistantText = ''
      const toolCalls: Record<string, unknown>[] = []
      const content = m.content
      if (Array.isArray(content)) {
        for (const p of content) {
          if (!p || typeof p !== 'object') continue
          const part = p as Record<string, unknown>
          if (part.type === 'text' && typeof part.text === 'string') {
            assistantText += part.text
          } else if (part.type === 'toolCall') {
            const tcid = String(part.id ?? '')
            const tname = String(part.name ?? '')
            const targs = part.arguments as Record<string, unknown>
            const res = toolResultsById.get(tcid)
            toolCalls.push({
              id: tcid,
              toolName: tname,
              arguments: targs ?? {},
              status: res?.isError ? 'failed' : 'completed',
              result: res?.text,
              details: res?.details,
              error: res?.isError ? res.text : undefined,
              source: tname.startsWith('mcp__') ? 'mcp' : 'builtin',
            })
          }
        }
      } else if (typeof content === 'string') {
        assistantText = content
      }

      // 如果上一条也是同一个回合的 assistant 消息，合并文本与工具调用
      if (currentAssistant && foldedMessages.length > 0 && foldedMessages[foldedMessages.length - 1] === currentAssistant) {
        if (assistantText) {
          currentAssistant.content = currentAssistant.content
            ? `${currentAssistant.content}\n\n${assistantText}`
            : assistantText
        }
        if (toolCalls.length > 0) {
          const prevCalls = (currentAssistant.toolCalls as Record<string, unknown>[]) || []
          currentAssistant.toolCalls = [...prevCalls, ...toolCalls]
        }
      } else {
        currentAssistant = {
          id: eid,
          role: 'assistant',
          content: assistantText,
          createdAt: ts,
          ...(toolCalls.length > 0 ? { toolCalls } : {}),
        }
        foldedMessages.push(currentAssistant)
      }
    }
  }

  // 折叠顺序即初始排序（seq 优先，其次时间戳）：durable 条目的提交顺序是权威顺序，
  // 消息自带的 timestamp 可能因提供方时钟/测试桩略早于实际落盘时刻，不能再按 createdAt 重排。
  return foldedMessages
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function finiteNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

function errorCode(error: unknown): string | undefined {
  return isRecord(error) && typeof error.code === 'string' ? error.code : undefined
}

async function pathExists(target: string): Promise<boolean> {
  try {
    await fsp.stat(target)
    return true
  } catch {
    return false
  }
}

function parseIndexValues(value: unknown): DurableConversationValues | undefined {
  if (!isRecord(value)) return undefined
  const namespaces: Array<[string, Record<string, unknown>]> = []
  for (const [namespace, rawBucket] of Object.entries(value)) {
    if (!isRecord(rawBucket)) continue
    const bucket: Record<string, unknown> = {}
    for (const [key, bucketValue] of Object.entries(rawBucket)) {
      Object.defineProperty(bucket, key, {
        value: bucketValue,
        enumerable: true,
        configurable: true,
        writable: true,
      })
    }
    namespaces.push([namespace, bucket])
  }
  return namespaces.length > 0 ? (Object.fromEntries(namespaces) as DurableConversationValues) : undefined
}

function parseIndexRecord(value: unknown, durableRoot: string): DurableConversationRecord | undefined {
  if (!isRecord(value)) return undefined
  const id = typeof value.id === 'string' && value.id ? value.id : undefined
  const storageDir = typeof value.storageDir === 'string' && value.storageDir ? value.storageDir : undefined
  if (!id || !storageDir) return undefined
  if (!resolveDurableStorageDir(durableRoot, storageDir)) return undefined
  const createdAt = finiteNumber(value.createdAt)
  if (createdAt === undefined) return undefined
  const modifiedAt = Math.max(createdAt, finiteNumber(value.modifiedAt) ?? createdAt)
  const record: DurableConversationRecord = { id, storageDir, createdAt, modifiedAt }
  if (typeof value.cwd === 'string' && value.cwd) record.cwd = value.cwd
  if (typeof value.name === 'string') record.name = value.name
  const values = parseIndexValues(value.values)
  if (values) record.values = values
  if (Array.isArray(value.legacySources)) {
    const sources = value.legacySources.filter((source): source is string => typeof source === 'string' && source.length > 0)
    if (sources.length > 0) record.legacySources = sources
  }
  return record
}

function parseIndexFile(raw: unknown, durableRoot: string): Map<string, DurableConversationRecord> {
  if (!isRecord(raw) || raw.version !== DURABLE_INDEX_VERSION) {
    throw new Error('Unsupported durable conversation index version')
  }
  const conversations = raw.conversations
  const list: unknown[] = Array.isArray(conversations)
    ? conversations
    : isRecord(conversations)
      ? Object.values(conversations)
      : []
  if (!Array.isArray(conversations) && !isRecord(conversations)) {
    throw new Error('Invalid durable conversation index')
  }
  const records = new Map<string, DurableConversationRecord>()
  for (const item of list) {
    const record = parseIndexRecord(item, durableRoot)
    if (record) records.set(record.id, record)
  }
  return records
}

/** 只输出索引规范里的字段，并保持字段顺序稳定。 */
function serializeIndexRecord(record: DurableConversationRecord): DurableConversationRecord {
  return {
    id: record.id,
    storageDir: record.storageDir,
    createdAt: record.createdAt,
    modifiedAt: record.modifiedAt,
    ...(record.cwd !== undefined ? { cwd: record.cwd } : {}),
    ...(record.name !== undefined ? { name: record.name } : {}),
    ...(record.values !== undefined && Object.keys(record.values).length > 0 ? { values: record.values } : {}),
    ...(record.legacySources !== undefined && record.legacySources.length > 0 ? { legacySources: record.legacySources } : {}),
  }
}

/**
 * 从侧车 `values` 解析会话配置：优先 `vela/session-config`（权威快照），
 * 缺 modelId/thinkingLevel 时回退旧 `pi.lane.config/main`，并按旧逻辑用
 * `normalizeModelProfiles` 把 provider 的 modelName 映射回 Vela 的 ModelProfile.id。
 */
function resolveConversationConfig(values: DurableConversationValues | undefined): ResolvedConversationConfig {
  let modelId: string | null = null
  let thinkingLevel: AssistantThinkingLevel | null = null
  let storedAssistantType: AssistantType | undefined
  try {
    const velaBucket = values && Object.prototype.hasOwnProperty.call(values, 'vela') ? values.vela : undefined
    const velaVal = velaBucket && Object.prototype.hasOwnProperty.call(velaBucket, 'session-config')
      ? velaBucket['session-config']
      : undefined
    if (isRecord(velaVal)) {
      if (typeof velaVal.modelId === 'string' && velaVal.modelId) modelId = velaVal.modelId
      if (typeof velaVal.thinkingLevel === 'string' && isAssistantThinkingLevel(velaVal.thinkingLevel)) {
        thinkingLevel = velaVal.thinkingLevel
      }
      if (isAssistantType(velaVal.assistantType)) storedAssistantType = velaVal.assistantType
    }

    if (!modelId || !thinkingLevel) {
      const laneBucket = values && Object.prototype.hasOwnProperty.call(values, 'pi.lane.config')
        ? values['pi.lane.config']
        : undefined
      const laneVal = laneBucket && Object.prototype.hasOwnProperty.call(laneBucket, AGENT_LANE_NAME)
        ? laneBucket[AGENT_LANE_NAME]
        : undefined
      if (isRecord(laneVal)) {
        if (typeof laneVal.thinkingLevel === 'string' && isAssistantThinkingLevel(laneVal.thinkingLevel)) {
          if (!thinkingLevel) thinkingLevel = laneVal.thinkingLevel
        }
        const laneModel = isRecord(laneVal.model) ? laneVal.model : undefined
        if (!modelId && laneModel && typeof laneModel.modelId === 'string' && laneModel.modelId) {
          const rawModelId = laneModel.modelId
          const provider = typeof laneModel.provider === 'string' ? laneModel.provider : undefined
          let models: ReturnType<typeof normalizeModelProfiles> = []
          try {
            models = normalizeModelProfiles(readJsonFile<unknown[]>(MODELS_CONFIG_PATH, []))
          } catch {
            models = []
          }
          const matched = models.find(m => m.id === rawModelId)
            ?? models.find(m => m.modelName === rawModelId && (!provider || m.provider === provider))
            ?? models.find(m => m.modelName === rawModelId)
          modelId = matched ? matched.id : rawModelId
        }
      }
    }
  } catch {
    // 配置缺失或损坏时保持默认值；不影响会话本身展示。
  }
  return {
    modelId,
    thinkingLevel,
    ...(storedAssistantType !== undefined ? { assistantType: storedAssistantType } : {}),
  }
}

/**
 * 助手会话仓储服务（单一真实数据源）：跟着打开的项目走。
 *
 * 新会话不再由应用自己写 JSONL，而是每个会话一个 pi-durable JSONL 存储目录：
 * `<project>/.vela/agent-durable/<确定性目录名>/`；元数据（名称、配置值、时间、
 * 迁移来源）在 `<project>/.vela/agent-durable/index.json`。旧 v4 会话仍在
 * `<project>/.vela/agent-sessions/`，首次被列出/打开时自动导入 durable 存储；
 * 旧文件只读不改，迁移完成后记录在 `legacySources`，不会重复导入。
 */
export class AgentConversationStore {
  private readonly sessionsRoot: string
  private readonly durableRoot: string
  private readonly indexFile: string
  private readonly cwd: string
  private readonly opened = new Map<string, DurableConversationSession>()
  private readonly pendingOpens = new Map<string, Promise<DurableConversationSession | null>>()
  private readonly pendingMigrations = new Map<string, Promise<void>>()
  private records: Map<string, DurableConversationRecord> | null = null
  private indexChain: Promise<void> = Promise.resolve()
  private mutationChain: Promise<void> = Promise.resolve()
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
    this.sessionsRoot = path.resolve(root.sessionsRoot)
    // durable 根是旧 sessionsRoot 的兄弟目录：`.vela/agent-sessions` -> `.vela/agent-durable`。
    this.durableRoot = path.join(path.dirname(this.sessionsRoot), DURABLE_SESSIONS_DIR)
    this.indexFile = path.join(this.durableRoot, DURABLE_INDEX_FILE)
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
      await this.enqueueMutation(async () => {
        if (this.closed) return
        const record = await this.readRecord(conversationId)
        const currentLegacy = await this.scanLegacyCandidatesFor(conversationId)
        const legacyPaths = new Set<string>()
        for (const source of record?.legacySources ?? []) legacyPaths.add(path.resolve(source))
        for (const candidate of currentLegacy) legacyPaths.add(candidate.filePath)

        // 1. 先删旧文件：即使随后索引写盘失败，下一次 list 也不会把已删除的旧会话重新导入。
        for (const legacyPath of legacyPaths) {
          if (!this.isRemovableLegacySource(legacyPath)) {
            logFailure('Agent', 'refusing to delete legacy source outside the sessions root', undefined, {
              conversationId,
              legacyPath,
            })
            continue
          }
          try {
            await fsp.rm(legacyPath, { force: true })
          } catch (error) {
            logFailure('Agent', 'failed to remove legacy conversation source', error, { conversationId, legacyPath })
          }
        }

        // 2. 从侧车索引移除记录（原子写盘）。
        if (record) {
          await this.withIndexLock(async () => {
            await this.refreshIndexLocked()
            const current = this.records?.get(conversationId)
            if (!current) return
            const next = new Map(this.records ?? [])
            next.delete(conversationId)
            await this.persistIndexLocked(next)
          })
          // 3. 删除 durable 存储目录。
          const storageDir = resolveDurableStorageDir(this.durableRoot, record.storageDir)
          if (storageDir) {
            try {
              await fsp.rm(storageDir, { recursive: true, force: true })
            } catch (error) {
              logFailure('Agent', 'failed to remove durable conversation storage', error, { conversationId, storageDir })
            }
          }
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
    this.records = null
  }

  /**
   * 扫描并还原所有会话：先把尚未迁移的旧 v4 会话导入 durable，再读取每个 durable
   * 存储里的 root 会话条目并折叠成 UI 消息，按最后修改/发言时间倒序排列。
   * 个别坏会话只会被跳过，不影响其它会话。
   */
  async listConversations(): Promise<PersistedAgentConversation[]> {
    if (this.closed) return []
    try {
      const initial = await this.readAllRecords()
      const legacyGroups = await this.scanLegacyGroups()
      for (const [conversationId, candidates] of legacyGroups) {
        if (this.closed) break
        if (initial.has(conversationId)) continue
        try {
          await this.migrateLegacyIfNeeded(conversationId, candidates)
        } catch (error) {
          logFailure('Agent', 'failed to migrate legacy conversation session', error, { conversationId })
        }
      }

      const records = await this.readAllRecords()
      const conversations: PersistedAgentConversation[] = []
      for (const record of records.values()) {
        if (this.closed) break
        try {
          conversations.push(await this.hydrateRecord(record))
        } catch (error) {
          logFailure('Agent', 'failed to hydrate session', error, { conversationId: record.id })
        }
      }
      conversations.sort((a, b) => (
        b.updatedAt - a.updatedAt
        || b.createdAt - a.createdAt
        || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
      ))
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
      const record = await this.readRecord(conversationId)
      if (!record) return null
      return await this.hydrateRecord(record)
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
  // 索引读写与串行化
  // ---------------------------------------------------------------------------

  private withIndexLock<T>(operation: () => Promise<T>): Promise<T> {
    const run = this.indexChain.then(operation)
    this.indexChain = run.then(() => undefined, () => undefined)
    return run
  }

  private enqueueMutation<T>(operation: () => Promise<T>): Promise<T> {
    const run = this.mutationChain.then(operation)
    this.mutationChain = run.then(() => undefined, () => undefined)
    return run
  }

  /** 在索引锁内从磁盘重读 `index.json`；缺失视为空索引，损坏的索引备份后从空开始。 */
  private async refreshIndexLocked(): Promise<void> {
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
      this.records = parseIndexFile(parsed, this.durableRoot)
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
  private async persistIndexLocked(records: Map<string, DurableConversationRecord>): Promise<void> {
    await fsp.mkdir(this.durableRoot, { recursive: true })
    const ordered = [...records.values()]
      .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
      .map(serializeIndexRecord)
    const file: DurableConversationIndexFile = {
      version: DURABLE_INDEX_VERSION,
      conversations: Object.fromEntries(ordered.map(record => [record.id, record])),
    }
    const text = `${JSON.stringify(file, null, 2)}\n`
    const tempFile = path.join(this.durableRoot, `.${DURABLE_INDEX_FILE}.${process.pid}.${randomUUID().slice(0, 8)}.tmp`)
    try {
      await fsp.writeFile(tempFile, text, 'utf8')
      await fsp.rename(tempFile, this.indexFile)
    } catch (error) {
      await fsp.rm(tempFile, { force: true }).catch(() => undefined)
      throw error
    }
    const saved = new Map<string, DurableConversationRecord>()
    for (const record of ordered) saved.set(record.id, record)
    this.records = saved
  }

  private async readAllRecords(): Promise<Map<string, DurableConversationRecord>> {
    return this.withIndexLock(async () => {
      await this.refreshIndexLocked()
      return new Map(this.records ?? [])
    })
  }

  private async readRecord(conversationId: string): Promise<DurableConversationRecord | undefined> {
    if (this.closed) return undefined
    try {
      return await this.withIndexLock(async () => {
        await this.refreshIndexLocked()
        return this.records?.get(conversationId)
      })
    } catch (error) {
      logFailure('Agent', 'failed to read durable conversation record', error, { conversationId })
      return undefined
    }
  }

  /** 在索引锁内重读-修改-写回一条记录；记录不存在、store 已关闭或未变化时返回 undefined/当前值。 */
  private async updateRecord(
    conversationId: string,
    change: (record: DurableConversationRecord) => DurableConversationRecord | undefined,
  ): Promise<DurableConversationRecord | undefined> {
    if (this.closed) return undefined
    return this.withIndexLock(async () => {
      await this.refreshIndexLocked()
      const current = this.records?.get(conversationId)
      if (!current) return undefined
      const changed = change(current)
      if (!changed) return current
      const next = new Map(this.records ?? [])
      next.set(conversationId, serializeIndexRecord(changed))
      await this.persistIndexLocked(next)
      return this.records?.get(conversationId)
    })
  }

  // ---------------------------------------------------------------------------
  // 打开 / 创建 / 迁移
  // ---------------------------------------------------------------------------

  private async openUncached(conversationId: string, create: boolean): Promise<DurableConversationSession | null> {
    try {
      if (!create) {
        const existing = await this.readRecord(conversationId)
        if (existing) return this.wrap(existing)
        await this.migrateLegacyIfNeeded(conversationId)
        const migrated = await this.readRecord(conversationId)
        return migrated ? this.wrap(migrated) : null
      }

      const record = await this.enqueueMutation(async () => {
        if (this.closed) return undefined
        const existing = await this.readRecord(conversationId)
        if (existing) {
          // 索引已有记录但存储目录被外部清掉时，补建空的 durable 存储（不覆盖已有数据）。
          const storageDir = resolveDurableStorageDir(this.durableRoot, existing.storageDir)
          if (storageDir && !(await pathExists(storageDir))) {
            try {
              await initializeDurableConversationStorage(storageDir)
            } catch (error) {
              logFailure('Agent', 'failed to recreate durable conversation storage', error, { conversationId })
            }
          }
          return existing
        }
        const candidates = await this.scanLegacyCandidatesFor(conversationId)
        if (candidates.length > 0) return this.migrateLegacySession(conversationId, candidates)
        return this.createRecordWithStorage(conversationId, [], {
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
      readRecord: conversationId => this.readRecord(conversationId),
      updateRecord: (conversationId, change) => this.updateRecord(conversationId, change),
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
    const task = this.enqueueMutation(async () => {
      if (this.closed) return
      const existing = await this.readRecord(conversationId)
      if (existing) return
      const candidates = knownCandidates ?? await this.scanLegacyCandidatesFor(conversationId)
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
    const sorted = this.sortLegacyCandidates(candidates)
    const preferred = sorted[0]
    if (!preferred) {
      throw new Error(`No legacy conversation file to migrate for ${conversationId}`)
    }

    const legacy = await PiSession.openFile(preferred.filePath, { fallbackCwd: this.cwd })
    let entries: PiSessionEntry[]
    let legacyName: string | undefined
    let velaValue: unknown
    let laneValue: unknown
    let legacyCreatedAt: number
    let legacyModifiedAt: number
    let legacyCwd: string | undefined
    try {
      const branch = await legacy.branch(AGENT_LANE_NAME)
      entries = (await branch?.findEntries({ order: 'oldestFirst' })) ?? []
      legacyName = await legacy.getName()
      velaValue = (await legacy.getValue<unknown>(VELA_SESSION_CONFIG))?.value
      laneValue = (await legacy.getValue<unknown>(laneConfig(AGENT_LANE_NAME)))?.value
      legacyCreatedAt = finiteNumber(legacy.metadata.createdAt) ?? preferred.header.createdAt
      legacyModifiedAt = Math.max(
        finiteNumber(legacy.metadata.modifiedAt) ?? 0,
        preferred.header.modifiedAt ?? 0,
        legacyCreatedAt,
      )
      legacyCwd = legacy.metadata.cwd ?? this.cwd
    } finally {
      await legacy.close().catch(() => undefined)
    }

    const modelHint = legacyModelHintFromConfig(velaValue, laneValue)
    const plans = legacyEntriesToDurablePlans(entries, {
      fallbackTimestamp: legacyCreatedAt,
      modelHint,
    })

    const rawValues: DurableConversationValues = {}
    if (isRecord(velaValue)) rawValues.vela = { 'session-config': velaValue }
    if (isRecord(laneValue)) rawValues['pi.lane.config'] = { [AGENT_LANE_NAME]: laneValue }
    const resolved = resolveConversationConfig(rawValues)
    const sessionConfig: Record<string, unknown> = isRecord(velaValue) ? { ...velaValue } : {}
    if (resolved.modelId) sessionConfig.modelId = resolved.modelId
    if (resolved.thinkingLevel) sessionConfig.thinkingLevel = resolved.thinkingLevel
    if (resolved.assistantType) sessionConfig.assistantType = resolved.assistantType
    const values: DurableConversationValues | undefined = Object.keys(sessionConfig).length > 0
      ? { vela: { 'session-config': sessionConfig } }
      : undefined

    const record = await this.createRecordWithStorage(conversationId, plans, {
      createdAt: legacyCreatedAt,
      modifiedAt: legacyModifiedAt,
      cwd: legacyCwd,
      ...(typeof legacyName === 'string' && legacyName.length > 0 ? { name: legacyName } : {}),
      ...(values !== undefined ? { values } : {}),
      legacySources: sorted.map(candidate => candidate.filePath),
    })
    return record
  }

  /**
   * 创建 durable 存储（清掉同名无主目录后重新初始化），再写入索引记录。
   * 索引写失败时回滚目录，保证不会留下未登记的半成品。
   */
  private async createRecordWithStorage(
    conversationId: string,
    plans: readonly DurableMessagePlan[],
    metadata: RecordCreationMetadata,
  ): Promise<DurableConversationRecord> {
    const snapshot = await this.readAllRecords()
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

    const record: DurableConversationRecord = {
      id: conversationId,
      storageDir,
      createdAt: metadata.createdAt,
      modifiedAt: Math.max(metadata.createdAt, metadata.modifiedAt),
      ...(metadata.cwd !== undefined ? { cwd: metadata.cwd } : {}),
      ...(metadata.name !== undefined ? { name: metadata.name } : {}),
      ...(metadata.values !== undefined ? { values: metadata.values } : {}),
      ...(metadata.legacySources !== undefined ? { legacySources: metadata.legacySources } : {}),
    }
    try {
      const saved = await this.insertRecordIfAbsent(record)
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

  private async insertRecordIfAbsent(record: DurableConversationRecord): Promise<DurableConversationRecord> {
    return this.withIndexLock(async () => {
      await this.refreshIndexLocked()
      const existing = this.records?.get(record.id)
      if (existing) return existing
      const next = new Map(this.records ?? [])
      next.set(record.id, serializeIndexRecord(record))
      await this.persistIndexLocked(next)
      return this.records?.get(record.id) ?? serializeIndexRecord(record)
    })
  }

  // ---------------------------------------------------------------------------
  // 旧 v4 会话扫描与来源清理
  // ---------------------------------------------------------------------------

  private async scanLegacyGroups(): Promise<Map<string, LegacyFileCandidate[]>> {
    const groups = new Map<string, LegacyFileCandidate[]>()
    const files = await listPiSessionFiles(this.sessionsRoot)
    for (const filePath of files) {
      try {
        const header = await readPiSessionFileHeader(filePath)
        if (!header) continue
        const candidate: LegacyFileCandidate = { filePath: path.resolve(filePath), header }
        const list = groups.get(header.id)
        if (list) list.push(candidate)
        else groups.set(header.id, [candidate])
      } catch (error) {
        logFailure('Agent', 'failed to read conversation session header', error, { filePath })
      }
    }
    return groups
  }

  private async scanLegacyCandidatesFor(conversationId: string): Promise<LegacyFileCandidate[]> {
    const files = await listPiSessionFiles(this.sessionsRoot)
    const candidates: LegacyFileCandidate[] = []
    for (const filePath of files) {
      try {
        const header = await readPiSessionFileHeader(filePath)
        if (!header || header.id !== conversationId) continue
        candidates.push({ filePath: path.resolve(filePath), header })
      } catch (error) {
        logFailure('Agent', 'failed to read conversation session header', error, { filePath })
      }
    }
    return candidates
  }

  /** 与旧 store 一致：扁平文件 `<sessionsRoot>/<id>.jsonl` 优先，其次修改时间更新的嵌套文件。 */
  private sortLegacyCandidates(candidates: readonly LegacyFileCandidate[]): LegacyFileCandidate[] {
    const flatRoot = path.resolve(this.sessionsRoot)
    const isFlat = (candidate: LegacyFileCandidate): boolean => (
      path.dirname(path.resolve(candidate.filePath)) === flatRoot
    )
    return [...candidates].sort((a, b) => {
      const aFlat = isFlat(a)
      const bFlat = isFlat(b)
      if (aFlat !== bFlat) return aFlat ? -1 : 1
      if (a.header.modifiedAt !== b.header.modifiedAt) return b.header.modifiedAt - a.header.modifiedAt
      return a.filePath < b.filePath ? -1 : a.filePath > b.filePath ? 1 : 0
    })
  }

  private isRemovableLegacySource(filePath: string): boolean {
    const resolved = path.resolve(filePath)
    const relative = path.relative(this.sessionsRoot, resolved)
    if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) return false
    return resolved.toLowerCase().endsWith('.jsonl')
  }

  // ---------------------------------------------------------------------------
  // 读取与折叠
  // ---------------------------------------------------------------------------

  private async hydrateRecord(record: DurableConversationRecord): Promise<PersistedAgentConversation> {
    let entries: EntryRecord[] = []
    const storageDir = resolveDurableStorageDir(this.durableRoot, record.storageDir)
    if (storageDir) {
      entries = await readDurableConversationEntries(storageDir)
    }
    const createdFallback = record.createdAt || Date.now()
    // durable 的 pi.user/pi.assistant/pi.tool-result 先还原成旧条目的消息形状，再走既有折叠逻辑；
    // pi.system / pi.compaction / pi.reset 等非展示条目会被忽略。
    const messages = foldEntriesToMessages(durableEntriesToLegacyEntries(entries, createdFallback))

    let title = record.name
    if (!title || !title.trim()) {
      const firstUserMsg = messages.find(m => m.role === 'user')
      if (firstUserMsg && firstUserMsg.content.trim()) {
        const clean = firstUserMsg.content.replace(/\s+/g, ' ').trim()
        title = clean.length > 24 ? `${clean.slice(0, 24)}…` : clean
      } else {
        title = '新对话'
      }
    }

    const lastMsgTime = messages.length > 0 ? messages[messages.length - 1].createdAt : 0
    const updatedAt = Math.max(record.modifiedAt || 0, createdFallback, lastMsgTime)
    const { modelId, thinkingLevel, assistantType: storedAssistantType } = resolveConversationConfig(record.values)
    const assistantType = storedAssistantType ?? assistantTypeFromConversationId(record.id)

    return {
      id: record.id,
      title,
      messages,
      createdAt: createdFallback,
      updatedAt,
      mode: 'planning',
      modelId,
      thinkingLevel,
      assistantType,
    }
  }
}
