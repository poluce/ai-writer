import fsp from 'node:fs/promises'
import path from 'node:path'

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

/** 会话文件所在的一级目录名（项目内 `.vela` 下）。 */
export const SESSIONS_DIR = 'agent-sessions'

export interface AgentConversationStoreRoot {
  /** 会话文件根目录。 */
  sessionsRoot: string
  /** 这个 store 服务的项目根；决定新会话元数据里的 cwd 与默认回退值。 */
  cwd: string
}

interface SessionFileInfo extends PiSessionFileHeader {
  filePath: string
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

  // 严格按时间升序返回（最早在 index 0，最新在最末尾）
  foldedMessages.sort((a, b) => a.createdAt - b.createdAt)
  return foldedMessages
}

function safeFileId(conversationId: string): string {
  const cleaned = [...conversationId]
    .map((character) => {
      const codePoint = character.codePointAt(0) ?? 0
      const reserved = '\\/:*?"<>|'.includes(character)
      return reserved || codePoint < 0x20 ? '_' : character
    })
    .join('')
    .replace(/^\.+$/, '_')
    .trim()
  return cleaned || 'session'
}

/**
 * 助手会话仓储服务（单一真实数据源）：跟着打开的项目走。
 *
 * 负责会话的创建、打开、扫描还原、重命名与删除。新会话落在
 * `<project>/.vela/agent-sessions/<id>.jsonl`；旧 v4 嵌套存档
 * （`<project>/.vela/agent-sessions/<encoded-cwd>/<timestamp>_<id>.jsonl`）
 * 同样会被递归发现，并可就地追加。
 */
export class AgentConversationStore {
  private readonly sessionsRoot: string
  private readonly cwd: string
  private readonly opened = new Map<string, PiSession>()
  private readonly pendingOpens = new Map<string, Promise<PiSession | null>>()
  private index = new Map<string, SessionFileInfo>()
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
    this.sessionsRoot = root.sessionsRoot
  }

  /**
   * 取这个对话的 Pi 会话；`create` 为真时没有就建一个新格式文件。
   * 找不到（且不创建）或读写失败时返回 null，不向调用方抛出。
   */
  open(conversationId: string, options: { create?: boolean } = {}): Promise<PiSession | null> {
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
   * 忘掉一个已关闭的会话，让下一次 `open` 重新从磁盘读取。
   * 调用方应先 `session.close()`（管理器在关闭 AgentSession 后调用）。
   */
  forget(conversationId: string): void {
    this.opened.delete(conversationId)
  }

  async delete(conversationId: string): Promise<void> {
    if (this.closed) return
    const open = this.opened.get(conversationId)
    if (open) {
      this.opened.delete(conversationId)
      try {
        await open.close()
      } catch (error) {
        logFailure('Agent', 'failed to close conversation session before delete', error, { conversationId })
      }
    }
    let info = this.index.get(conversationId)
    if (!info) {
      await this.refreshIndex()
      info = this.index.get(conversationId)
    }
    if (!info) return
    await fsp.rm(info.filePath, { force: true })
    this.index.delete(conversationId)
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
    this.index.clear()
  }

  /**
   * 扫描并还原底层所有会话（新的扁平 `.jsonl` + 旧 v4 嵌套文件），
   * 按最后修改时间倒序排列。个别的坏文件只会被跳过，不影响其它会话。
   */
  async listConversations(): Promise<PersistedAgentConversation[]> {
    if (this.closed) return []
    try {
      await this.refreshIndex()
    } catch (error) {
      logFailure('Agent', 'failed to scan conversation sessions', error)
      return []
    }

    const conversations: PersistedAgentConversation[] = []
    for (const info of this.index.values()) {
      try {
        const session = await this.open(info.id, { create: false })
        if (!session) continue
        const conv = await this.hydrateSession(session)
        if (conv) conversations.push(conv)
      } catch (err) {
        logFailure('Agent', 'failed to hydrate session', err, { conversationId: info.id })
      }
    }

    // 按最后修改/发言时间降序排列
    conversations.sort((a, b) => b.updatedAt - a.updatedAt)
    return conversations
  }

  /**
   * 获取单个会话的完整消息树。
   */
  async getConversation(conversationId: string): Promise<PersistedAgentConversation | null> {
    if (this.closed) return null
    const session = await this.open(conversationId, { create: false })
    if (!session) return null
    try {
      return await this.hydrateSession(session)
    } catch (error) {
      logFailure('Agent', 'failed to hydrate conversation', error, { conversationId })
      return null
    }
  }

  /**
   * 重命名会话：新格式追加 `kind: 'name'` 记录；旧 v4 文件也只在末尾追加
   * 一条 name 记录（不改写原 header/原有行）。标题原样写入，由调用方 trim。
   */
  async renameConversation(conversationId: string, title: string): Promise<boolean> {
    if (this.closed) return false
    const session = await this.open(conversationId, { create: false })
    if (!session) return false
    try {
      await session.setName(title)
      return true
    } catch (err) {
      logFailure('Agent', 'failed to rename conversation session', err, { conversationId })
      return false
    }
  }

  private async hydrateSession(session: PiSession): Promise<PersistedAgentConversation | null> {
    const metadata = session.metadata
    let customName: string | undefined
    try {
      customName = await session.getName()
    } catch {
      // session may not have custom name
    }

    const branch = await session.branch(AGENT_LANE_NAME)
    const entries = (await branch?.findEntries({ order: 'oldestFirst' })) ?? []
    const messages = foldEntriesToMessages(entries)

    let title = customName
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
    const updatedAt = Math.max(metadata.modifiedAt || 0, metadata.createdAt || 0, lastMsgTime)

    let thinkingLevel: AssistantThinkingLevel | null = null
    let modelId: string | null = null
    let storedAssistantType: AssistantType | undefined
    try {
      // 1. 优先读取 Vela 原生写入的权威配置快照（包含确切的 ModelProfile.id 与 thinkingLevel）
      const velaVal = (await session.getValue<{
        modelId?: string
        thinkingLevel?: string
        assistantType?: string
      }>(VELA_SESSION_CONFIG))?.value

      if (typeof velaVal?.modelId === 'string' && velaVal.modelId) {
        modelId = velaVal.modelId
      }
      if (velaVal?.thinkingLevel && isAssistantThinkingLevel(velaVal.thinkingLevel)) {
        thinkingLevel = velaVal.thinkingLevel
      }
      if (isAssistantType(velaVal?.assistantType)) {
        storedAssistantType = velaVal.assistantType
      }

      // 2. 兼容老会话（未写入 VELA_SESSION_CONFIG 时，从 laneConfig 兼容提取）
      if (!modelId || !thinkingLevel) {
        const val = (await session.getValue<{
          thinkingLevel?: string
          model?: { modelId?: string; provider?: string }
        }>(laneConfig(AGENT_LANE_NAME)))?.value
        if (!thinkingLevel && val?.thinkingLevel && isAssistantThinkingLevel(val.thinkingLevel)) {
          thinkingLevel = val.thinkingLevel
        }
        if (!modelId && typeof val?.model?.modelId === 'string' && val.model.modelId) {
          const rawModelId = val.model.modelId
          const models = normalizeModelProfiles(readJsonFile<unknown[]>(MODELS_CONFIG_PATH, []))
          const matched = models.find(m => m.id === rawModelId)
            ?? models.find(m => m.modelName === rawModelId && (!val?.model?.provider || m.provider === val.model.provider))
            ?? models.find(m => m.modelName === rawModelId)
          modelId = matched ? matched.id : rawModelId
        }
      }
    } catch {
      // session may not have config yet
    }

    const assistantType = storedAssistantType ?? assistantTypeFromConversationId(metadata.id)

    return {
      id: metadata.id,
      title,
      messages,
      createdAt: metadata.createdAt || Date.now(),
      updatedAt,
      mode: 'planning',
      modelId,
      thinkingLevel,
      assistantType,
    }
  }

  private async openUncached(conversationId: string, create: boolean): Promise<PiSession | null> {
    try {
      let info = this.index.get(conversationId)
      if (!info) {
        await this.refreshIndex()
        info = this.index.get(conversationId)
      }
      if (info) {
        const session = await PiSession.openFile(info.filePath, { fallbackCwd: this.cwd })
        this.opened.set(conversationId, session)
        return session
      }
      if (!create) return null
      const filePath = path.join(this.sessionsRoot, `${safeFileId(conversationId)}.jsonl`)
      const session = await PiSession.createFile({ filePath, id: conversationId, cwd: this.cwd })
      this.opened.set(conversationId, session)
      this.index.set(conversationId, {
        id: conversationId,
        format: session.format,
        createdAt: session.metadata.createdAt,
        modifiedAt: session.metadata.modifiedAt ?? session.metadata.createdAt,
        ...(session.metadata.cwd !== undefined ? { cwd: session.metadata.cwd } : {}),
        filePath,
      })
      return session
    } catch (error) {
      logFailure('Agent', 'failed to open conversation session', error, { conversationId })
      return null
    }
  }

  /**
   * 重建磁盘索引：只看每个 `.jsonl` 的 header 与 stat，不解析整份日志。
   * 同一 id 同时存在扁平新文件与旧嵌套文件时，优先扁平新文件，其次更新的文件。
   */
  private async refreshIndex(): Promise<void> {
    const files = await listPiSessionFiles(this.sessionsRoot)
    const next = new Map<string, SessionFileInfo>()
    for (const filePath of files) {
      try {
        const header = await readPiSessionFileHeader(filePath)
        if (!header) continue
        const candidate: SessionFileInfo = { ...header, filePath }
        const existing = next.get(header.id)
        if (!existing || this.preferIndexCandidate(candidate, existing)) {
          next.set(header.id, candidate)
        }
      } catch (error) {
        logFailure('Agent', 'failed to read conversation session header', error, { filePath })
      }
    }
    this.index = next
  }

  private preferIndexCandidate(candidate: SessionFileInfo, existing: SessionFileInfo): boolean {
    const flatRoot = path.resolve(this.sessionsRoot)
    const candidateIsFlat = path.dirname(path.resolve(candidate.filePath)) === flatRoot
    const existingIsFlat = path.dirname(path.resolve(existing.filePath)) === flatRoot
    if (candidateIsFlat !== existingIsFlat) return candidateIsFlat
    return candidate.modifiedAt > existing.modifiedAt
  }
}
