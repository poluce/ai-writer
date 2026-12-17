import { randomUUID } from 'node:crypto'
import type { Dirent } from 'node:fs'
import fsp from 'node:fs/promises'
import path from 'node:path'

import type { AgentMessage } from '@earendil-works/pi-agent-core'

/**
 * App-owned Pi session persistence.
 *
 * Pi 1.10 removed the experimental harness (and with it `JsonlSessionRepo`,
 * `Session`, `Entry`, ...). Vela still owns real legacy v4 session files in
 * user projects, so this module provides the small persistence surface the
 * rest of the app codes against:
 *
 * - `PiSession` / `PiSessionBranch`: async, context-compatible facade over one
 *   JSONL file. Values are addressed by `{ namespace, key }` like before.
 * - `MemorySessionRepo`: in-process sessions for tests and one-off use.
 * - `AgentConversationStore` (see `agent-conversation-store.ts`): scans the
 *   project session root, hydrates UI conversations and manages rename/delete.
 *
 * New files are flat `<sessionsRoot>/<id>.jsonl`, append-only JSONL:
 *
 * ```jsonl
 * {"kind":"header","format":"vela-agent-session","version":1,"id":"...","cwd":"...","createdAt":0}
 * {"kind":"entry","id":"...","parentId":null,"type":"message","message":{...},"timestamp":0,"seq":1}
 * {"kind":"value","op":"set","seq":2,"namespace":"vela","key":"session-config","value":{...}}
 * {"kind":"name","value":"...","seq":3}
 * ```
 *
 * Existing legacy v4 files (`header.v === 4`, entry/value ops possibly wrapped
 * in a JSON array per line) are read in place. Appending a new entry, value or
 * name record to a legacy file keeps the legacy header untouched so nothing is
 * rewritten; readers of this module understand both record shapes.
 */

/** 一个会话文件里唯一的消息分支名。 */
export const AGENT_LANE_NAME = 'main'

/** 值地址：`namespace` + `key`，与旧 Pi harness 的 Value 地址模型保持一致。 */
export interface SessionValueName {
  namespace: string
  key: string
}

/**
 * Vela 自己写入的权威会话配置地址：modelId / thinkingLevel / assistantType。
 * 旧存档只有 `pi.lane.config` 时，读取端仍会回退到 lane 配置。
 */
export const VELA_SESSION_CONFIG = Object.freeze({
  namespace: 'vela',
  key: 'session-config',
} as const)

/** 旧 Pi harness 写入的 lane 配置地址（`pi.lane.config` / `<lane>`）。 */
export function laneConfig(name: string = AGENT_LANE_NAME): SessionValueName {
  return { namespace: 'pi.lane.config', key: name }
}

/** 旧 Pi harness 写入会话名的 value 地址（`pi.session.name` / 空 key）。 */
const LEGACY_SESSION_NAME_NAMESPACE = 'pi.session.name'

export type PiSessionFormat = 'vela-v1' | 'legacy-v4'

export interface PiSessionMetadata {
  id: string
  createdAt: number
  modifiedAt?: number
  cwd?: string
}

/**
 * `foldEntriesToMessages` 消费的消息条目。新文件与旧 v4 文件读取出来都归一成
 * 这个形状；`message` 保留 Pi 原始 AgentMessage（user / assistant / toolResult）。
 */
export interface PiSessionEntry {
  id: string
  type: 'message'
  message: AgentMessage
  timestamp: number
  seq?: number
  parentId?: string | null
}

export interface PiSessionFindEntriesOptions {
  /**
   * 默认 `'newestFirst'`，与旧 harness 的 `findEntries()` 一致；
   * 传 `'oldestFirst'` 得到严格升序（seq 优先，其次 timestamp）。
   */
  order?: 'oldestFirst' | 'newestFirst'
}

export interface PiSessionFileHeader {
  id: string
  format: PiSessionFormat
  createdAt: number
  /** 文件系统修改时间（毫秒）。 */
  modifiedAt: number
  cwd?: string
}

export interface MemorySessionRepoOptions {
  now?: () => number
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function addressKey(name: SessionValueName): string {
  return `${name.namespace}\u0000${name.key}`
}

/** 与 `foldEntriesToMessages` 相同的排序口径：seq 优先，其次 timestamp。 */
function compareEntries(a: PiSessionEntry, b: PiSessionEntry): number {
  if (typeof a.seq === 'number' && typeof b.seq === 'number' && a.seq !== b.seq) {
    return a.seq - b.seq
  }
  return (a.timestamp || 0) - (b.timestamp || 0)
}

function messageTimestamp(message: unknown, fallback: number): number {
  if (isRecord(message) && typeof message.timestamp === 'number' && Number.isFinite(message.timestamp)) {
    return message.timestamp
  }
  return fallback
}

type SessionFormat = PiSessionFormat

function sessionFormatOfHeader(header: Record<string, unknown>): SessionFormat | null {
  if (header.kind !== 'header' || typeof header.id !== 'string' || !header.id) return null
  if (header.format === 'vela-agent-session') {
    return header.version === 1 ? 'vela-v1' : null
  }
  // Legacy v4 header: {"v":4,"kind":"header","id":...,"storageVersion":1,...}
  return 'legacy-v4'
}

interface SessionState {
  name?: string
  entries: PiSessionEntry[]
  values: Map<string, unknown>
  nextSeq: number
  /** 最新一条消息条目的 id；新条目以它作为 parentId（与旧 Pi 条目链一致）。 */
  lastEntryId: string | null
}

interface LoadedSession {
  format: SessionFormat
  id: string
  createdAt: number
  cwd?: string
  modifiedAt: number
  name?: string
  entries: PiSessionEntry[]
  values: Map<string, unknown>
  nextSeq: number
  lastEntryId: string | null
}

/**
 * 读取一个会话文件（新格式或旧 v4 格式），把行内可能出现的单条 op、op 数组、
 * 新格式记录统一折叠成内存状态。无法解析的行会被跳过；缺少合法 header 时抛错。
 */
async function loadSessionFile(filePath: string, fallbackCwd?: string): Promise<LoadedSession> {
  const [raw, stat] = await Promise.all([
    fsp.readFile(filePath, 'utf8'),
    fsp.stat(filePath),
  ])
  const text = raw.replace(/^\uFEFF/, '')
  let header: Record<string, unknown> | null = null
  const entries: PiSessionEntry[] = []
  const values = new Map<string, unknown>()
  let name: string | undefined
  let branchTip: string | undefined
  let maxSeq = 0
  let syntheticEntryCount = 0

  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed) continue
    let parsed: unknown
    try {
      parsed = JSON.parse(trimmed)
    } catch {
      // A torn final line (power loss while appending) must not hide the rest.
      continue
    }
    const ops = Array.isArray(parsed) ? parsed : [parsed]
    for (const op of ops) {
      if (!isRecord(op)) continue
      const rawSeq = typeof op.seq === 'number' && Number.isFinite(op.seq) ? op.seq : undefined
      if (rawSeq !== undefined) maxSeq = Math.max(maxSeq, rawSeq)

      switch (op.kind) {
        case 'header': {
          if (header === null) header = op
          break
        }
        case 'name': {
          name = typeof op.value === 'string' ? op.value : undefined
          break
        }
        case 'entry': {
          if (op.type !== 'message') break
          syntheticEntryCount += 1
          let seq = rawSeq
          if (seq === undefined) {
            maxSeq += 1
            seq = maxSeq
          }
          const message = op.message
          const messageTs = isRecord(message)
            && typeof message.timestamp === 'number'
            && Number.isFinite(message.timestamp)
            ? message.timestamp
            : 0
          const timestamp = typeof op.timestamp === 'number' && Number.isFinite(op.timestamp)
            ? op.timestamp
            : messageTs
          entries.push({
            id: typeof op.id === 'string' && op.id ? op.id : `entry-${syntheticEntryCount}`,
            type: 'message',
            message: (isRecord(message)
              ? message
              : { role: 'user', content: String(message ?? '') }) as unknown as AgentMessage,
            timestamp,
            seq,
            parentId: typeof op.parentId === 'string' ? op.parentId : null,
          })
          break
        }
        case 'value': {
          const namespace = typeof op.namespace === 'string' ? op.namespace : ''
          const key = typeof op.key === 'string' ? op.key : ''
          if (!namespace) break
          const deleting = op.op === 'delete'
          if (deleting) {
            values.delete(addressKey({ namespace, key }))
            if (namespace === LEGACY_SESSION_NAME_NAMESPACE) name = undefined
            if (namespace === 'pi.branch.tip' && key === AGENT_LANE_NAME) branchTip = undefined
            break
          }
          // Only `op: 'set'` (or legacy records without op) carry a usable value.
          if (op.op !== undefined && op.op !== 'set') break
          values.set(addressKey({ namespace, key }), op.value)
          if (namespace === LEGACY_SESSION_NAME_NAMESPACE) {
            name = typeof op.value === 'string' ? op.value : undefined
          }
          if (namespace === 'pi.branch.tip' && key === AGENT_LANE_NAME) {
            branchTip = typeof op.value === 'string' ? op.value : undefined
          }
          break
        }
        default:
          // `list`, `usage` and future record kinds are not part of the chat log.
          break
      }
    }
  }

  if (header === null) {
    throw new Error(`Pi session file has no header: ${filePath}`)
  }
  const format = sessionFormatOfHeader(header)
  if (format === null) {
    throw new Error(`Unsupported Pi session header: ${filePath}`)
  }
  if (name === undefined && typeof header.name === 'string') name = header.name

  const createdAt = typeof header.createdAt === 'number' && Number.isFinite(header.createdAt)
    ? header.createdAt
    : Math.round(stat.mtimeMs)
  const cwd = typeof header.cwd === 'string' && header.cwd
    ? header.cwd
    : fallbackCwd
  // Legacy snapshot rewrites record the sequence high-water mark in the header.
  const headerNextSeq = typeof header.nextSeq === 'number' && Number.isFinite(header.nextSeq)
    ? header.nextSeq
    : 0

  const sortedEntries = [...entries].sort(compareEntries)
  const tipEntry = branchTip !== undefined
    ? entries.find(entry => entry.id === branchTip)
    : undefined
  const lastEntryId = tipEntry?.id
    ?? sortedEntries[sortedEntries.length - 1]?.id
    ?? null

  return {
    format,
    id: header.id as string,
    createdAt,
    ...(cwd !== undefined ? { cwd } : {}),
    modifiedAt: stat.mtimeMs,
    ...(name !== undefined ? { name } : {}),
    entries,
    values,
    nextSeq: Math.max(maxSeq + 1, headerNextSeq),
    lastEntryId,
  }
}

async function readFirstLine(filePath: string): Promise<string | null> {
  const handle = await fsp.open(filePath, 'r')
  try {
    const buffer = Buffer.alloc(16 * 1024)
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0)
    if (bytesRead <= 0) return null
    const text = buffer.subarray(0, bytesRead).toString('utf8').replace(/^\uFEFF/, '')
    const newline = text.indexOf('\n')
    return (newline >= 0 ? text.slice(0, newline) : text).replace(/\r$/, '')
  } finally {
    await handle.close()
  }
}

/**
 * 只读文件头，供 `AgentConversationStore` 在不解码整份日志的前提下建立索引。
 * 不是会话文件（缺 header、格式不受支持）时返回 null。
 */
export async function readPiSessionFileHeader(filePath: string): Promise<PiSessionFileHeader | null> {
  let stat: Awaited<ReturnType<typeof fsp.stat>>
  try {
    stat = await fsp.stat(filePath)
  } catch {
    return null
  }
  if (!stat.isFile()) return null
  const line = await readFirstLine(filePath)
  if (!line) return null
  let parsed: unknown
  try {
    parsed = JSON.parse(line)
  } catch {
    return null
  }
  if (!isRecord(parsed)) return null
  const format = sessionFormatOfHeader(parsed)
  if (format === null) return null
  const createdAt = typeof parsed.createdAt === 'number' && Number.isFinite(parsed.createdAt)
    ? parsed.createdAt
    : Math.round(stat.mtimeMs)
  const cwd = typeof parsed.cwd === 'string' && parsed.cwd ? parsed.cwd : undefined
  return {
    id: parsed.id as string,
    format,
    createdAt,
    modifiedAt: stat.mtimeMs,
    ...(cwd !== undefined ? { cwd } : {}),
  }
}

/** 递归列出根目录下所有 `.jsonl` 文件（新扁平文件与旧嵌套文件一视同仁）。 */
export async function listPiSessionFiles(root: string): Promise<string[]> {
  const files: string[] = []
  async function walk(dir: string): Promise<void> {
    let dirEntries: Dirent[]
    try {
      dirEntries = await fsp.readdir(dir, { withFileTypes: true })
    } catch {
      return
    }
    dirEntries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
    for (const entry of dirEntries) {
      const fullPath = path.join(dir, entry.name)
      if (entry.isDirectory()) {
        await walk(fullPath)
      } else if (entry.isFile() && entry.name.toLowerCase().endsWith('.jsonl')) {
        files.push(fullPath)
      }
    }
  }
  await walk(root)
  return files
}

/**
 * 一个会话分支。当前产品只有 `main` 分支：它始终存在（即使还没有任何条目），
 * 因此 `session.branch('main')` 对任何打开的会话都返回分支对象；
 * 其他分支名返回 undefined。
 */
export class PiSession {
  readonly metadata: PiSessionMetadata
  readonly format: SessionFormat
  /** 落盘文件；内存会话为 null。 */
  readonly sourcePath: string | null
  private readonly state: SessionState
  private readonly now: () => number
  private readonly mainBranch: PiSessionBranch
  private writeQueue: Promise<void> = Promise.resolve()
  private closed = false
  private closePromise: Promise<void> | null = null

  private constructor(options: {
    metadata: PiSessionMetadata
    format: SessionFormat
    sourcePath: string | null
    state: SessionState
    now?: () => number
  }) {
    this.metadata = options.metadata
    this.format = options.format
    this.sourcePath = options.sourcePath
    this.state = options.state
    this.now = options.now ?? Date.now
    this.mainBranch = new PiSessionBranch(this, AGENT_LANE_NAME)
  }

  /** 仅内存、不落盘的会话（测试 / 单次运行）。 */
  static createMemory(options: {
    id: string
    cwd?: string
    createdAt?: number
    now?: () => number
  }): PiSession {
    const now = options.now ?? Date.now
    const createdAt = options.createdAt ?? now()
    return new PiSession({
      metadata: {
        id: options.id,
        createdAt,
        modifiedAt: createdAt,
        ...(options.cwd !== undefined ? { cwd: options.cwd } : {}),
      },
      format: 'vela-v1',
      sourcePath: null,
      state: {
        entries: [],
        values: new Map(),
        nextSeq: 1,
        lastEntryId: null,
      },
      now,
    })
  }

  /**
   * 在 `filePath` 新建一份新格式会话文件（写入 header）。文件已存在时抛错；
   * 调用方负责保证父目录可写。
   */
  static async createFile(options: {
    filePath: string
    id: string
    cwd?: string
    createdAt?: number
    now?: () => number
  }): Promise<PiSession> {
    const now = options.now ?? Date.now
    const createdAt = options.createdAt ?? now()
    await fsp.mkdir(path.dirname(options.filePath), { recursive: true })
    const header = {
      kind: 'header',
      format: 'vela-agent-session',
      version: 1,
      id: options.id,
      ...(options.cwd !== undefined ? { cwd: options.cwd } : {}),
      createdAt,
    }
    await fsp.writeFile(options.filePath, `${JSON.stringify(header)}\n`, { encoding: 'utf8', flag: 'wx' })
    return new PiSession({
      metadata: {
        id: options.id,
        createdAt,
        modifiedAt: createdAt,
        ...(options.cwd !== undefined ? { cwd: options.cwd } : {}),
      },
      format: 'vela-v1',
      sourcePath: options.filePath,
      state: {
        entries: [],
        values: new Map(),
        nextSeq: 1,
        lastEntryId: null,
      },
      now,
    })
  }

  /** 打开一个已存在的会话文件（新格式或旧 v4 格式）。 */
  static async openFile(filePath: string, options: { fallbackCwd?: string; now?: () => number } = {}): Promise<PiSession> {
    const loaded = await loadSessionFile(filePath, options.fallbackCwd)
    return new PiSession({
      metadata: {
        id: loaded.id,
        createdAt: loaded.createdAt,
        modifiedAt: loaded.modifiedAt,
        ...(loaded.cwd !== undefined ? { cwd: loaded.cwd } : {}),
      },
      format: loaded.format,
      sourcePath: filePath,
      state: {
        ...(loaded.name !== undefined ? { name: loaded.name } : {}),
        entries: loaded.entries,
        values: loaded.values,
        nextSeq: loaded.nextSeq,
        lastEntryId: loaded.lastEntryId,
      },
      now: options.now,
    })
  }

  get isClosed(): boolean {
    return this.closed
  }

  /**
   * 取分支。`'main'` 始终返回对象（没有条目时 `findEntries` 为空数组）；
   * 其他名字返回 undefined（本应用只写 main）。
   */
  async branch(name: string, _context?: unknown): Promise<PiSessionBranch | undefined> {
    void _context
    this.assertOpen()
    if (name !== AGENT_LANE_NAME) return undefined
    return this.mainBranch
  }

  async getName(_context?: unknown): Promise<string | undefined> {
    void _context
    this.assertOpen()
    return this.state.name
  }

  setName(name: string, _context?: unknown): Promise<void> {
    void _context
    return this.enqueue(async () => {
      const seq = this.state.nextSeq
      await this.appendRecord({ kind: 'name', value: name, seq })
      this.state.nextSeq = seq + 1
      this.state.name = name
      this.touchModifiedAt()
    })
  }

  async getValue<T = unknown>(
    name: SessionValueName,
    _context?: unknown,
  ): Promise<{ value: T } | undefined> {
    void _context
    this.assertOpen()
    const key = addressKey(name)
    if (!this.state.values.has(key)) return undefined
    return { value: this.state.values.get(key) as T }
  }

  setValue<T = unknown>(name: SessionValueName, value: T, _context?: unknown): Promise<void> {
    void _context
    return this.enqueue(async () => {
      const seq = this.state.nextSeq
      const key = addressKey(name)
      const deleting = value === undefined
      const record = deleting
        ? { kind: 'value', op: 'delete', seq, namespace: name.namespace, key: name.key }
        : { kind: 'value', op: 'set', seq, namespace: name.namespace, key: name.key, value }
      await this.appendRecord(record)
      this.state.nextSeq = seq + 1
      if (deleting) {
        this.state.values.delete(key)
      } else {
        this.state.values.set(key, value)
      }
      this.touchModifiedAt()
    })
  }

  /**
   * 往 main 分支追加一条消息条目。条目 `timestamp` 优先取消息自带的时间，
   * 否则取当前时间；`seq` 单调递增，写入顺序即文件顺序。
   */
  appendMessage(message: unknown, _context?: unknown): Promise<void> {
    void _context
    return this.enqueue(async () => {
      const seq = this.state.nextSeq
      const id = randomUUID()
      const timestamp = messageTimestamp(message, this.now())
      const parentId = this.state.lastEntryId
      const record = {
        kind: 'entry',
        id,
        parentId,
        type: 'message',
        message,
        timestamp,
        seq,
      }
      await this.appendRecord(record)
      this.state.nextSeq = seq + 1
      this.state.entries.push({
        id,
        type: 'message',
        message: message as AgentMessage,
        timestamp,
        seq,
        parentId,
      })
      this.state.lastEntryId = id
      this.touchModifiedAt()
    })
  }

  /**
   * 读取分支条目。默认与旧 harness 一致返回最新在前；传
   * `{ order: 'oldestFirst' }` 返回最早在前（fold 引擎两种都接受）。
   */
  async readBranchEntries(
    name: string,
    options: PiSessionFindEntriesOptions = {},
    _context?: unknown,
  ): Promise<PiSessionEntry[]> {
    void _context
    this.assertOpen()
    if (name !== AGENT_LANE_NAME) return []
    const sorted = [...this.state.entries].sort(compareEntries)
    return options.order === 'oldestFirst' ? sorted : sorted.reverse()
  }

  /** 等待所有已排队的追加落盘并关闭会话；重复调用幂等。 */
  close(_context?: unknown): Promise<void> {
    void _context
    if (this.closePromise) return this.closePromise
    this.closed = true
    this.closePromise = this.writeQueue.then(() => undefined, () => undefined)
    return this.closePromise
  }

  private assertOpen(): void {
    if (this.closed) throw new Error(`Pi session "${this.metadata.id}" is closed`)
  }

  /**
   * 串行化所有写操作（appendFile 各次调用之间不会交错），写在状态变更之前，
   * 写失败时内存状态保持一致。
   */
  private enqueue<T>(operation: () => Promise<T>): Promise<T> {
    this.assertOpen()
    const run = this.writeQueue.then(operation)
    this.writeQueue = run.then(() => undefined, () => undefined)
    return run
  }

  private async appendRecord(record: object): Promise<void> {
    if (this.sourcePath === null) return
    await fsp.appendFile(this.sourcePath, `${JSON.stringify(record)}\n`, 'utf8')
  }

  private touchModifiedAt(): void {
    const now = this.now()
    this.metadata.modifiedAt = Math.max(now, this.metadata.modifiedAt ?? 0, this.metadata.createdAt)
  }
}

/** `PiSession` 的分支对象：只有 `main` 分支存在消息条目。 */
export class PiSessionBranch {
  constructor(
    private readonly session: PiSession,
    readonly name: string,
  ) {}

  findEntries(
    options: PiSessionFindEntriesOptions = {},
    context?: unknown,
  ): Promise<PiSessionEntry[]> {
    return this.session.readBranchEntries(this.name, options, context)
  }

  appendMessage(message: unknown, context?: unknown): Promise<void> {
    return this.session.appendMessage(message, context)
  }
}

/**
 * 内存会话仓库（测试 / 不需要落盘的场景）。
 *
 * ```ts
 * const repo = new MemorySessionRepo()
 * const session = await repo.create({ id: 'conv-1', cwd: '/project' })
 * await session.appendMessage(userMessage)
 * ```
 *
 * - `create({ id, cwd?, createdAt? }, context?)`：新建，id 重复时抛错。
 * - `open(idOrMetadata, context?)`：取回仍存活的会话，不存在或已关闭返回 undefined。
 * - `list(options?, context?)`：返回元数据数组。
 * - `delete(idOrMetadata, context?)`：关闭并移除。
 * - `close(context?)`：关闭全部。
 */
export class MemorySessionRepo {
  private readonly sessions = new Map<string, PiSession>()
  private readonly now: () => number
  private closed = false

  constructor(options: MemorySessionRepoOptions = {}) {
    this.now = options.now ?? Date.now
  }

  async create(
    options: { id: string; cwd?: string; createdAt?: number },
    _context?: unknown,
  ): Promise<PiSession> {
    void _context
    if (this.closed) throw new Error('MemorySessionRepo is closed')
    if (this.sessions.has(options.id)) {
      throw new Error(`Session already exists: ${options.id}`)
    }
    const session = PiSession.createMemory({
      id: options.id,
      ...(options.cwd !== undefined ? { cwd: options.cwd } : {}),
      ...(options.createdAt !== undefined ? { createdAt: options.createdAt } : {}),
      now: this.now,
    })
    this.sessions.set(options.id, session)
    return session
  }

  async open(
    target: string | { id: string },
    _context?: unknown,
  ): Promise<PiSession | undefined> {
    void _context
    if (this.closed) return undefined
    const id = typeof target === 'string' ? target : target.id
    const session = this.sessions.get(id)
    if (!session || session.isClosed) return undefined
    return session
  }

  async list(_options?: unknown, _context?: unknown): Promise<PiSessionMetadata[]> {
    void _options
    void _context
    if (this.closed) return []
    return [...this.sessions.values()].map(session => ({ ...session.metadata }))
  }

  async delete(target: string | { id: string }, _context?: unknown): Promise<void> {
    void _context
    const id = typeof target === 'string' ? target : target.id
    const session = this.sessions.get(id)
    if (!session) return
    this.sessions.delete(id)
    await session.close()
  }

  async close(_context?: unknown): Promise<void> {
    void _context
    if (this.closed) return
    this.closed = true
    for (const session of this.sessions.values()) {
      try {
        await session.close()
      } catch {
        // Closing is best-effort for in-memory sessions.
      }
    }
    this.sessions.clear()
  }
}

export { MemorySessionRepo as InMemoryPiSessionRepo }
