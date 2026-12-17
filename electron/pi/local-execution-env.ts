/**
 * 本地执行环境：应用自有的 `ExecutionEnv` Node 实现。
 *
 * Pi 1.10 移除了实验性 harness 及其 `NodeExecutionEnv`，但文件/命令工具仍需要
 * 一个统一的环境。这里沿用原 harness 的语义：所有文件操作返回 `Result`，预期
 * 失败不抛异常；`exec` 的行为对齐旧 `NodeExecutionEnv`（流式收集 stdout+stderr、
 * 有界保留尾部输出、超时/取消时杀掉进程树）。
 *
 * 真正限制助手"能碰哪里"的是 `ConfinedExecutionEnv`；本类只负责诚实执行本地
 * 文件系统与 shell 操作。
 */
import { spawn, type ChildProcess } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import type { Stats } from 'node:fs'
import {
  appendFile as appendFileAsync,
  lstat as lstatAsync,
  mkdir as mkdirAsync,
  mkdtemp as mkdtempAsync,
  open as openFileAsync,
  readdir as readdirAsync,
  readFile as readFileAsync,
  realpath as realpathAsync,
  rename as renameAsync,
  rm as rmAsync,
  stat as statAsync,
  writeFile as writeFileAsync,
  type FileHandle,
} from 'node:fs/promises'
import { constants as osConstants, homedir, tmpdir } from 'node:os'
import { basename, dirname, isAbsolute, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import {
  DEFAULT_MAX_BYTES,
  DEFAULT_MAX_LINES,
  ExecutionError,
  FileError,
  err,
  ok,
  sanitizeShellOutput,
  truncateHead,
  truncateTail,
  type ExecutionEnv,
  type FileInfo,
  type FileKind,
  type Result,
  type ShellExecOptions,
  type ShellExecResult,
  type ShellOutputLimits,
  type ShellOutputTruncation,
  type ShellOutputView,
  type TextLine,
  type TextLineReader,
  type TruncatedOutput,
} from './execution-env'
import type { PiRuntimeContext } from './runtime-context'

const MAX_TIMEOUT_MS = 2_147_483_647
const MAX_TIMEOUT_SECONDS = MAX_TIMEOUT_MS / 1000
/** 子进程退出后，等待其继承管道的孙进程安静下来的最长时间。 */
const EXIT_STDIO_GRACE_MS = 100
const SPILL_PREFIX = 'vela-shell-output-'

export interface LocalExecutionEnvOptions {
  /** 默认工作目录；相对路径以此为准。 */
  cwd: string
}

function toError(error: unknown): Error {
  return error instanceof Error ? error : new Error(String(error))
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function isNodeError(error: unknown): error is NodeJS.ErrnoException {
  return error instanceof Error && 'code' in error
}

/** 把 Node 系统错误映射为 `FileError`；无法识别时归入 `unknown`，绝不外抛。 */
function toFileError(error: unknown, fallbackPath?: string): FileError {
  if (error instanceof FileError) return error
  const cause = toError(error)
  const nodeError = isNodeError(error) ? error : undefined
  const errorPath = typeof nodeError?.path === 'string' ? nodeError.path : fallbackPath
  switch (nodeError?.code) {
    case 'ABORT_ERR':
      return new FileError('aborted', cause.message, errorPath, cause)
    case 'ENOENT':
      return new FileError('not_found', cause.message, errorPath, cause)
    case 'EACCES':
    case 'EPERM':
    case 'EBUSY':
    case 'EROFS':
      return new FileError('permission_denied', cause.message, errorPath, cause)
    case 'ENOTDIR':
      return new FileError('not_directory', cause.message, errorPath, cause)
    case 'EISDIR':
      return new FileError('is_directory', cause.message, errorPath, cause)
    case 'EINVAL':
    case 'EEXIST':
    case 'ELOOP':
    case 'ENAMETOOLONG':
      return new FileError('invalid', cause.message, errorPath, cause)
    case 'ENOTSUP':
    case 'EOPNOTSUPP':
      return new FileError('not_supported', cause.message, errorPath, cause)
    default:
      if (cause.name === 'AbortError') return new FileError('aborted', cause.message, errorPath, cause)
      return new FileError('unknown', cause.message, errorPath, cause)
  }
}

function abortResult<TValue = never>(
  signal: AbortSignal | undefined,
  fallbackPath?: string,
): Result<TValue, FileError> | undefined {
  return signal?.aborted ? err(new FileError('aborted', 'aborted', fallbackPath)) : undefined
}

/** 解析路径：支持 `~` 与 `file://`，相对路径基于环境 cwd。 */
function resolvePath(cwd: string, target: string): string {
  let normalized = target
  if (normalized === '~') {
    normalized = homedir()
  } else if (normalized.startsWith('~/') || (process.platform === 'win32' && normalized.startsWith('~\\'))) {
    normalized = join(homedir(), normalized.slice(2))
  } else if (normalized.startsWith('file://')) {
    try {
      normalized = fileURLToPath(normalized)
    } catch {
      // 保留格式错误的 URL 原样，交由后续文件系统操作返回普通错误。
    }
  }
  return isAbsolute(normalized) ? resolve(normalized) : resolve(cwd, normalized)
}

function fileKindFromStats(stats: Stats): FileKind | undefined {
  if (stats.isFile()) return 'file'
  if (stats.isDirectory()) return 'directory'
  if (stats.isSymbolicLink()) return 'symlink'
  return undefined
}

function fileInfoFromStats(filePath: string, stats: Stats): Result<FileInfo, FileError> {
  const kind = fileKindFromStats(stats)
  if (!kind) return err(new FileError('invalid', 'Unsupported file type', filePath))
  return ok({
    name: basename(filePath),
    path: filePath,
    kind,
    size: stats.size,
    mtimeMs: stats.mtimeMs,
  })
}

function resolveTimeoutMs(timeout: number | undefined): Result<number | undefined, ExecutionError> {
  if (timeout === undefined) return ok(undefined)
  if (!Number.isFinite(timeout) || timeout <= 0) {
    return err(new ExecutionError('timeout', 'Invalid timeout: must be a finite number of seconds'))
  }
  const timeoutMs = timeout * 1000
  if (timeoutMs > MAX_TIMEOUT_MS) {
    return err(new ExecutionError('timeout', `Invalid timeout: maximum is ${MAX_TIMEOUT_SECONDS} seconds`))
  }
  return ok(timeoutMs)
}

/** 继承环境变量：默认合并 `process.env`，`inheritEnv: false` 时只使用额外变量。 */
function buildShellEnv(options: ShellExecOptions | undefined): NodeJS.ProcessEnv {
  const extra = options?.env ?? {}
  // child_process 只读取字符串键值；项目对 ProcessEnv 的增强声明不影响这里的形状。
  if (options?.inheritEnv === false) return { ...extra } as NodeJS.ProcessEnv
  return { ...process.env, ...extra }
}

/** 杀掉进程及其子进程树；Windows 上用 taskkill，失败则退回 `child.kill()`。 */
function killProcessTree(pid: number, child?: ChildProcess): void {
  if (process.platform === 'win32') {
    try {
      const taskkill = spawn(
        join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'taskkill.exe'),
        ['/F', '/T', '/PID', String(pid)],
        { stdio: 'ignore', detached: true, windowsHide: true },
      )
      // taskkill 自身启动失败时退回杀掉直接子进程；error 事件必须消费，否则会冒泡。
      taskkill.once('error', () => {
        try {
          child?.kill()
        } catch {
          // 进程可能已经退出。
        }
      })
      taskkill.once('close', (code) => {
        if (code === 0) return
        try {
          child?.kill()
        } catch {
          // 进程可能已经退出。
        }
      })
    } catch {
      try {
        child?.kill()
      } catch {
        // 进程可能已经退出。
      }
    }
    return
  }
  try {
    process.kill(-pid, 'SIGKILL')
  } catch {
    try {
      if (child) child.kill('SIGKILL')
      else process.kill(pid, 'SIGKILL')
    } catch {
      // 进程已经退出。
    }
  }
}

interface ChildExit {
  code: number | null
  signal: NodeJS.Signals | null
}

/**
 * 等待子进程退出并排空 stdio。
 *
 * 子进程退出后若其后台孙进程仍占着管道，`close` 可能永远不会触发；退出后
 * 用一个短暂的静默计时器兜底，避免整条命令永远悬挂。
 */
function waitForChildProcess(child: ChildProcess): Promise<ChildExit> {
  return new Promise((resolvePromise, reject) => {
    let settled = false
    let exited = false
    let exitCode: number | null = null
    let exitSignal: NodeJS.Signals | null = null
    let postExitTimer: ReturnType<typeof setTimeout> | undefined
    let stdoutEnded = child.stdout === null
    let stderrEnded = child.stderr === null

    const cleanup = (): void => {
      if (postExitTimer) clearTimeout(postExitTimer)
      child.removeListener('error', onError)
      child.removeListener('exit', onExit)
      child.removeListener('close', onClose)
      child.stdout?.removeListener('end', onStdoutEnd)
      child.stderr?.removeListener('end', onStderrEnd)
      child.stdout?.removeListener('data', onData)
      child.stderr?.removeListener('data', onData)
    }
    const finalize = (): void => {
      if (settled) return
      settled = true
      cleanup()
      child.stdout?.destroy()
      child.stderr?.destroy()
      resolvePromise({ code: exitCode, signal: exitSignal })
    }
    const maybeFinalizeAfterExit = (): void => {
      if (exited && stdoutEnded && stderrEnded) finalize()
    }
    const armIdleTimer = (): void => {
      if (postExitTimer) clearTimeout(postExitTimer)
      postExitTimer = setTimeout(finalize, EXIT_STDIO_GRACE_MS)
    }
    const onData = (): void => {
      if (exited && !settled) armIdleTimer()
    }
    const onStdoutEnd = (): void => {
      stdoutEnded = true
      maybeFinalizeAfterExit()
    }
    const onStderrEnd = (): void => {
      stderrEnded = true
      maybeFinalizeAfterExit()
    }
    const onError = (error: Error): void => {
      if (settled) return
      settled = true
      cleanup()
      reject(error)
    }
    const onExit = (code: number | null, signal: NodeJS.Signals | null): void => {
      exited = true
      exitCode = code
      exitSignal = signal
      maybeFinalizeAfterExit()
      if (!settled) armIdleTimer()
    }
    const onClose = (code: number | null, signal: NodeJS.Signals | null): void => {
      exitCode = code
      exitSignal = signal
      finalize()
    }

    child.stdout?.once('end', onStdoutEnd)
    child.stderr?.once('end', onStderrEnd)
    child.stdout?.on('data', onData)
    child.stderr?.on('data', onData)
    child.once('error', onError)
    child.once('exit', onExit)
    child.once('close', onClose)
  })
}

/** 严格 LF 的行读取器：Node readline 不报告末行是否以换行结束。 */
class LocalTextLineReader implements TextLineReader {
  private readonly decoder = new TextDecoder()
  private readonly chunk = new Uint8Array(64 * 1024)
  private byteOffset = 0
  private buffered = ''
  private ended = false
  private closed = false

  constructor(
    private readonly file: FileHandle,
    private readonly path: string,
  ) {}

  async readLine(context: PiRuntimeContext): Promise<Result<TextLine | undefined, FileError>> {
    const aborted = abortResult<TextLine | undefined>(context.abortSignal, this.path)
    if (aborted) return aborted
    if (this.closed) return err(new FileError('invalid', 'Text line reader is closed', this.path))
    try {
      for (;;) {
        const newline = this.buffered.indexOf('\n')
        if (newline !== -1) {
          const text = this.buffered.slice(0, newline)
          this.buffered = this.buffered.slice(newline + 1)
          return ok({ text, terminated: true })
        }
        if (this.ended) {
          if (this.buffered.length === 0) return ok(undefined)
          const text = this.buffered
          this.buffered = ''
          return ok({ text, terminated: false })
        }
        // 使用显式位置，取消后重试读取不会跳过字节。
        const { bytesRead } = await this.file.read(this.chunk, 0, this.chunk.length, this.byteOffset)
        const afterReadAbort = abortResult<TextLine | undefined>(context.abortSignal, this.path)
        if (afterReadAbort) return afterReadAbort
        this.byteOffset += bytesRead
        if (bytesRead === 0) {
          this.buffered += this.decoder.decode()
          this.ended = true
        } else {
          this.buffered += this.decoder.decode(this.chunk.subarray(0, bytesRead), { stream: true })
        }
      }
    } catch (error) {
      return err(toFileError(error, this.path))
    }
  }

  async close(context: PiRuntimeContext): Promise<void> {
    void context
    if (this.closed) return
    this.closed = true
    this.buffered = ''
    try {
      await this.file.close()
    } catch {
      // 取消或先前 I/O 失败之后，关闭是尽力而为。
    }
  }
}

/** 从尾部保留 `maxBytes` 字节，并跳过被切开的 UTF-8 续字节。 */
function trimToLastUtf8Bytes(bytes: Buffer, maxBytes: number): Buffer {
  if (bytes.length <= maxBytes) return bytes
  let start = bytes.length - maxBytes
  while (start < bytes.length && (bytes[start] & 0xc0) === 0x80) start += 1
  return bytes.subarray(start)
}

/**
 * 流式收集 stdout + stderr，只保留有界窗口，并在结束时给出与
 * `ShellOutputTruncation` 完全一致的元数据。
 */
class ShellOutputCapture {
  private readonly maxBytes: number
  private readonly maxLines: number
  private readonly retain: 'head' | 'tail'
  private chunks: Buffer[] = []
  private bufferedBytes = 0
  private totalBytes = 0
  private newlineCount = 0
  private endsWithNewline = true
  private currentLineBytes = 0

  constructor(limits: ShellOutputLimits | undefined) {
    const maxBytes = limits?.maxBytes ?? DEFAULT_MAX_BYTES
    const maxLines = limits?.maxLines ?? DEFAULT_MAX_LINES
    if (!Number.isFinite(maxBytes) || maxBytes <= 0) {
      throw new TypeError('Output maxBytes must be a positive finite number')
    }
    if (!Number.isInteger(maxLines) || maxLines <= 0) {
      throw new TypeError('Output maxLines must be a positive integer')
    }
    this.maxBytes = maxBytes
    this.maxLines = maxLines
    this.retain = limits?.retain ?? 'tail'
  }

  get truncated(): boolean {
    return this.totalBytes > this.maxBytes || this.totalLines() > this.maxLines
  }

  push(chunk: Buffer): void {
    if (chunk.length === 0) return
    this.totalBytes += chunk.length
    for (let index = chunk.indexOf(0x0a); index !== -1; index = chunk.indexOf(0x0a, index + 1)) {
      this.newlineCount += 1
    }
    this.endsWithNewline = chunk[chunk.length - 1] === 0x0a
    const lastNewline = chunk.lastIndexOf(0x0a)
    this.currentLineBytes = lastNewline === -1
      ? this.currentLineBytes + chunk.length
      : chunk.length - lastNewline - 1
    this.appendRetained(chunk)
  }

  /** 根据有界窗口生成最终视图；总数来自完整输出流。 */
  snapshot(spillPath?: string): ShellOutputView {
    const retainedText = Buffer.concat(this.chunks).toString('utf8')
    const totalLines = this.totalLines()
    const totalBytes = this.totalBytes
    const truncated = this.truncated
    const retained: TruncatedOutput = this.retain === 'head'
      ? truncateHead(retainedText, { maxBytes: this.maxBytes, maxLines: this.maxLines })
      : truncateTail(retainedText, { maxBytes: this.maxBytes, maxLines: this.maxLines })
    const { content, ...rest } = retained
    const truncation: ShellOutputTruncation = {
      ...rest,
      truncated,
      truncatedBy: truncated ? (totalLines > this.maxLines ? 'lines' : 'bytes') : null,
      totalLines,
      totalBytes,
    }
    return {
      text: sanitizeShellOutput(content),
      truncation,
      ...(rest.lastLinePartial ? { lastLineBytes: this.currentLineBytes } : {}),
      ...(spillPath === undefined ? {} : { spillPath }),
    }
  }

  private totalLines(): number {
    return this.newlineCount + (this.endsWithNewline || this.totalBytes === 0 ? 0 : 1)
  }

  private appendRetained(chunk: Buffer): void {
    const guard = this.maxBytes * 2
    if (this.retain === 'head') {
      if (this.bufferedBytes >= guard) return
      const room = guard - this.bufferedBytes
      const piece = chunk.length > room ? chunk.subarray(0, room) : chunk
      this.chunks.push(piece)
      this.bufferedBytes += piece.length
      return
    }
    this.chunks.push(chunk)
    this.bufferedBytes += chunk.length
    if (this.bufferedBytes > guard * 2) {
      const merged = Buffer.concat(this.chunks)
      const trimmed = trimToLastUtf8Bytes(merged, guard)
      this.chunks = [trimmed]
      this.bufferedBytes = trimmed.length
    }
  }
}

/**
 * 本地文件系统 + 子进程执行环境。
 *
 * 所有文件 API 都不抛异常：成功返回 `ok(value)`，可预期失败返回
 * `err(FileError)`。`exec` 仅在超时、取消、启动失败等执行级错误时返回
 * `ExecutionError`；非零退出码仍属于 `ok({ exitCode })`。
 */
export class LocalExecutionEnv implements ExecutionEnv {
  readonly cwd: string
  private readonly activeChildPids = new Set<number>()

  constructor(options: LocalExecutionEnvOptions) {
    this.cwd = options.cwd
  }

  async absolutePath(target: string, context: PiRuntimeContext): Promise<Result<string, FileError>> {
    void context
    try {
      return ok(resolvePath(this.cwd, target))
    } catch (error) {
      return err(toFileError(error, target))
    }
  }

  async joinPath(parts: string[], context: PiRuntimeContext): Promise<Result<string, FileError>> {
    void context
    try {
      return ok(join(...parts))
    } catch (error) {
      return err(toFileError(error))
    }
  }

  async readTextFile(target: string, context: PiRuntimeContext): Promise<Result<string, FileError>> {
    try {
      const resolved = resolvePath(this.cwd, target)
      const aborted = abortResult<string>(context.abortSignal, resolved)
      if (aborted) return aborted
      return ok(await readFileAsync(resolved, { encoding: 'utf8', signal: context.abortSignal }))
    } catch (error) {
      return err(toFileError(error, target))
    }
  }

  async openTextLineReader(
    target: string,
    context: PiRuntimeContext,
  ): Promise<Result<TextLineReader, FileError>> {
    try {
      const resolved = resolvePath(this.cwd, target)
      const aborted = abortResult<TextLineReader>(context.abortSignal, resolved)
      if (aborted) return aborted
      const file = await openFileAsync(resolved, 'r')
      const afterOpenAbort = abortResult<TextLineReader>(context.abortSignal, resolved)
      if (afterOpenAbort) {
        await file.close().catch(() => undefined)
        return afterOpenAbort
      }
      return ok(new LocalTextLineReader(file, resolved))
    } catch (error) {
      return err(toFileError(error, target))
    }
  }

  async readTextLines(
    target: string,
    options: { maxLines?: number } | undefined,
    context: PiRuntimeContext,
  ): Promise<Result<string[], FileError>> {
    if (options?.maxLines !== undefined && options.maxLines <= 0) return ok([])
    const opened = await this.openTextLineReader(target, context)
    if (!opened.ok) return opened
    const lines: string[] = []
    try {
      while (options?.maxLines === undefined || lines.length < options.maxLines) {
        const line = await opened.value.readLine(context)
        if (!line.ok) return line
        if (line.value === undefined) break
        lines.push(line.value.text)
      }
      return ok(lines)
    } finally {
      await opened.value.close(context)
    }
  }

  async readBinaryFile(target: string, context: PiRuntimeContext): Promise<Result<Uint8Array, FileError>> {
    try {
      const resolved = resolvePath(this.cwd, target)
      const aborted = abortResult<Uint8Array>(context.abortSignal, resolved)
      if (aborted) return aborted
      return ok(await readFileAsync(resolved, { signal: context.abortSignal }))
    } catch (error) {
      return err(toFileError(error, target))
    }
  }

  async writeFile(
    target: string,
    content: string | Uint8Array,
    context: PiRuntimeContext,
  ): Promise<Result<void, FileError>> {
    try {
      const resolved = resolvePath(this.cwd, target)
      const aborted = abortResult<void>(context.abortSignal, resolved)
      if (aborted) return aborted
      await mkdirAsync(dirname(resolved), { recursive: true })
      const afterMkdirAbort = abortResult<void>(context.abortSignal, resolved)
      if (afterMkdirAbort) return afterMkdirAbort
      await writeFileAsync(resolved, content, { signal: context.abortSignal })
      return ok(undefined)
    } catch (error) {
      return err(toFileError(error, target))
    }
  }

  async appendFile(
    target: string,
    content: string | Uint8Array,
    context: PiRuntimeContext,
  ): Promise<Result<void, FileError>> {
    try {
      const resolved = resolvePath(this.cwd, target)
      const aborted = abortResult<void>(context.abortSignal, resolved)
      if (aborted) return aborted
      await mkdirAsync(dirname(resolved), { recursive: true })
      const afterMkdirAbort = abortResult<void>(context.abortSignal, resolved)
      if (afterMkdirAbort) return afterMkdirAbort
      await appendFileAsync(resolved, content)
      return abortResult<void>(context.abortSignal, resolved) ?? ok(undefined)
    } catch (error) {
      return err(toFileError(error, target))
    }
  }

  /** 原子替换：同一文件系统内 `rename` 整份覆盖目标。 */
  async renameFile(
    sourcePath: string,
    destinationPath: string,
    context: PiRuntimeContext,
  ): Promise<Result<void, FileError>> {
    let source = sourcePath
    try {
      source = resolvePath(this.cwd, sourcePath)
      const destination = resolvePath(this.cwd, destinationPath)
      const aborted = abortResult<void>(context.abortSignal, destination)
      if (aborted) return aborted
      await renameAsync(source, destination)
      return ok(undefined)
    } catch (error) {
      return err(toFileError(error, source))
    }
  }

  async fileInfo(target: string, context: PiRuntimeContext): Promise<Result<FileInfo, FileError>> {
    try {
      const resolved = resolvePath(this.cwd, target)
      const aborted = abortResult<FileInfo>(context.abortSignal, resolved)
      if (aborted) return aborted
      // lstat：symlink 本身按 symlink 报告，不跟随目标。
      return fileInfoFromStats(resolved, await lstatAsync(resolved))
    } catch (error) {
      return err(toFileError(error, target))
    }
  }

  async listDir(target: string, context: PiRuntimeContext): Promise<Result<FileInfo[], FileError>> {
    try {
      const resolved = resolvePath(this.cwd, target)
      const aborted = abortResult<FileInfo[]>(context.abortSignal, resolved)
      if (aborted) return aborted
      const entries = await readdirAsync(resolved, { withFileTypes: true })
      const infos: FileInfo[] = []
      for (const entry of entries) {
        const loopAbort = abortResult<FileInfo[]>(context.abortSignal, resolved)
        if (loopAbort) return loopAbort
        const entryPath = resolve(resolved, entry.name)
        try {
          const info = fileInfoFromStats(entryPath, await lstatAsync(entryPath))
          if (info.ok) infos.push(info.value)
        } catch (error) {
          return err(toFileError(error, entryPath))
        }
      }
      infos.sort((left, right) => left.name.localeCompare(right.name))
      return ok(infos)
    } catch (error) {
      return err(toFileError(error, target))
    }
  }

  async canonicalPath(target: string, context: PiRuntimeContext): Promise<Result<string, FileError>> {
    try {
      const resolved = resolvePath(this.cwd, target)
      const aborted = abortResult<string>(context.abortSignal, resolved)
      if (aborted) return aborted
      return ok(await realpathAsync(resolved))
    } catch (error) {
      return err(toFileError(error, target))
    }
  }

  async exists(target: string, context: PiRuntimeContext): Promise<Result<boolean, FileError>> {
    const info = await this.fileInfo(target, context)
    if (info.ok) return ok(true)
    if (info.error.code === 'not_found') return ok(false)
    return err(info.error)
  }

  async createDir(
    target: string,
    options: { recursive?: boolean } | undefined,
    context: PiRuntimeContext,
  ): Promise<Result<void, FileError>> {
    try {
      const resolved = resolvePath(this.cwd, target)
      const aborted = abortResult<void>(context.abortSignal, resolved)
      if (aborted) return aborted
      await mkdirAsync(resolved, { recursive: options?.recursive ?? true })
      return ok(undefined)
    } catch (error) {
      return err(toFileError(error, target))
    }
  }

  async remove(
    target: string,
    options: { recursive?: boolean; force?: boolean } | undefined,
    context: PiRuntimeContext,
  ): Promise<Result<void, FileError>> {
    try {
      const resolved = resolvePath(this.cwd, target)
      const aborted = abortResult<void>(context.abortSignal, resolved)
      if (aborted) return aborted
      await rmAsync(resolved, { recursive: options?.recursive ?? false, force: options?.force ?? false })
      return ok(undefined)
    } catch (error) {
      return err(toFileError(error, target))
    }
  }

  async createTempDir(prefix: string | undefined, context: PiRuntimeContext): Promise<Result<string, FileError>> {
    const aborted = abortResult<string>(context.abortSignal)
    if (aborted) return aborted
    try {
      return ok(await mkdtempAsync(join(tmpdir(), prefix ?? 'tmp-')))
    } catch (error) {
      return err(toFileError(error))
    }
  }

  async createTempFile(
    options: { prefix?: string; suffix?: string } | undefined,
    context: PiRuntimeContext,
  ): Promise<Result<string, FileError>> {
    const directory = await this.createTempDir('tmp-', context)
    if (!directory.ok) return directory
    let filePath: string | undefined
    try {
      filePath = join(directory.value, `${options?.prefix ?? ''}${randomUUID()}${options?.suffix ?? ''}`)
      await writeFileAsync(filePath, '')
      return ok(filePath)
    } catch (error) {
      return err(toFileError(error, filePath ?? directory.value))
    }
  }

  async cleanup(context: PiRuntimeContext): Promise<void> {
    void context
    for (const pid of this.activeChildPids) killProcessTree(pid)
    this.activeChildPids.clear()
  }

  async exec(
    command: string,
    options: ShellExecOptions | undefined,
    context: PiRuntimeContext,
  ): Promise<Result<ShellExecResult, ExecutionError>> {
    const signal = context.abortSignal
    if (signal?.aborted) return err(new ExecutionError('aborted', 'aborted'))
    const timeoutResult = resolveTimeoutMs(options?.timeout)
    if (!timeoutResult.ok) return err(timeoutResult.error)
    const timeoutMs = timeoutResult.value
    let cwd: string
    try {
      cwd = options?.cwd ? resolvePath(this.cwd, options.cwd) : this.cwd
    } catch (error) {
      return err(new ExecutionError('spawn_error', errorMessage(error), toError(error)))
    }
    try {
      const cwdStats = await statAsync(cwd)
      if (!cwdStats.isDirectory()) {
        return err(new ExecutionError('spawn_error', `Working directory is not a directory: ${cwd}\nCannot execute shell commands.`))
      }
    } catch (error) {
      return err(new ExecutionError(
        'spawn_error',
        `Working directory does not exist: ${cwd}\nCannot execute shell commands.`,
        toError(error),
      ))
    }
    if (signal?.aborted) return err(new ExecutionError('aborted', 'aborted'))

    let capture: ShellOutputCapture
    try {
      capture = new ShellOutputCapture(options?.capture?.limits)
    } catch (error) {
      return err(new ExecutionError('unknown', errorMessage(error), toError(error)))
    }

    const isWindows = process.platform === 'win32'
    const shell = isWindows ? (process.env.ComSpec ?? 'cmd.exe') : '/bin/sh'
    // Windows 上按 Node `shell: true` 的同一约定把整条命令包一层引号交给 `cmd /s /c`：
    // `/s` 会剥掉最外层引号，同时保留命令内部（例如带空格的解释器路径）的引号。
    const args = isWindows ? ['/d', '/s', '/c', `"${command}"`] : ['-c', command]

    return await new Promise<Result<ShellExecResult, ExecutionError>>((resolvePromise) => {
      let settled = false
      let timedOut = false
      let callbackError: ExecutionError | undefined
      let outputError: ExecutionError | undefined
      let child: ChildProcess | undefined
      const pendingTimer: { handle?: ReturnType<typeof setTimeout> } = {}
      let spillDirectory: string | undefined
      let spillFile: string | undefined
      let spillFd: number | undefined

      const openSpill = (): void => {
        if (!options?.capture?.spill) return
        try {
          spillDirectory = fs.mkdtempSync(join(tmpdir(), SPILL_PREFIX))
          spillFile = join(spillDirectory, `${randomUUID()}.log`)
          spillFd = fs.openSync(spillFile, 'w')
        } catch {
          if (spillFd !== undefined) {
            try {
              fs.closeSync(spillFd)
            } catch {
              // 忽略关闭失败。
            }
          }
          spillFd = undefined
          spillFile = undefined
          if (spillDirectory) {
            try {
              fs.rmSync(spillDirectory, { recursive: true, force: true })
            } catch {
              // 临时目录清理失败不影响命令结果。
            }
          }
          spillDirectory = undefined
        }
      }
      const writeSpill = (chunk: Buffer): void => {
        if (spillFd === undefined) return
        try {
          fs.writeSync(spillFd, chunk)
        } catch {
          try {
            fs.closeSync(spillFd)
          } catch {
            // 忽略关闭失败。
          }
          spillFd = undefined
          spillFile = undefined
        }
      }
      /** 关闭落盘文件；`keep` 为 true 且写入成功时返回完整输出路径。 */
      const closeSpill = (keep: boolean): string | undefined => {
        if (spillFd !== undefined) {
          try {
            fs.closeSync(spillFd)
          } catch {
            // 忽略关闭失败。
          }
          spillFd = undefined
        }
        const kept = keep && spillFile !== undefined ? spillFile : undefined
        const directory = spillDirectory
        spillDirectory = undefined
        spillFile = undefined
        if (kept === undefined && directory !== undefined) {
          try {
            fs.rmSync(directory, { recursive: true, force: true })
          } catch {
            // 临时目录清理失败不影响命令结果。
          }
        }
        return kept
      }

      const onAbort = (): void => {
        if (child?.pid) killProcessTree(child.pid, child)
      }
      const settle = (result: Result<ShellExecResult, ExecutionError>): void => {
        if (settled) return
        settled = true
        if (pendingTimer.handle !== undefined) clearTimeout(pendingTimer.handle)
        if (signal) signal.removeEventListener('abort', onAbort)
        if (child?.pid) this.activeChildPids.delete(child.pid)
        resolvePromise(result)
      }

      const feed = (chunk: Buffer | string): void => {
        if (outputError) return
        const buffer = typeof chunk === 'string' ? Buffer.from(chunk) : chunk
        try {
          capture.push(buffer)
          writeSpill(buffer)
        } catch (error) {
          outputError = new ExecutionError('unknown', errorMessage(error), toError(error))
          onAbort()
        }
      }

      openSpill()
      try {
        child = spawn(shell, args, {
          cwd,
          env: buildShellEnv(options),
          stdio: ['ignore', 'pipe', 'pipe'],
          windowsHide: true,
          ...(isWindows ? { windowsVerbatimArguments: true } : { detached: true }),
        })
      } catch (error) {
        closeSpill(false)
        settle(err(new ExecutionError('spawn_error', errorMessage(error), toError(error))))
        return
      }
      if (child.pid) this.activeChildPids.add(child.pid)
      child.stdout?.on('data', feed)
      child.stderr?.on('data', feed)
      // 数据流错误由子进程的 error/close 事件统一处理；这里只防止未处理的 error 冒泡。
      child.stdout?.on('error', () => undefined)
      child.stderr?.on('error', () => undefined)

      if (timeoutMs !== undefined) {
        pendingTimer.handle = setTimeout(() => {
          timedOut = true
          onAbort()
        }, timeoutMs)
      }
      if (signal) {
        if (signal.aborted) onAbort()
        else signal.addEventListener('abort', onAbort, { once: true })
      }

      void waitForChildProcess(child).then(({ code, signal: exitSignal }) => {
        if (settled) return
        const exitCode = code ?? (exitSignal ? 128 + (osConstants.signals[exitSignal] ?? 0) : 1)
        let view: ShellOutputView
        try {
          view = capture.snapshot()
        } catch (error) {
          closeSpill(false)
          settle(err(new ExecutionError('unknown', errorMessage(error), toError(error))))
          return
        }
        const publish = (): void => {
          if (!options?.onUpdate || callbackError) return
          try {
            options.onUpdate({ kind: 'replace', output: view }, context)
          } catch (error) {
            callbackError = new ExecutionError('callback_error', errorMessage(error), toError(error))
          }
        }

        if (outputError || timedOut || signal?.aborted) {
          publish()
          closeSpill(false)
          if (callbackError) {
            settle(err(callbackError))
            return
          }
          if (outputError) {
            settle(err(outputError))
            return
          }
          if (timedOut) {
            settle(err(new ExecutionError('timeout', `timeout:${options?.timeout}`)))
            return
          }
          settle(err(new ExecutionError('aborted', 'aborted')))
          return
        }

        const spillPath = closeSpill(view.truncation.truncated)
        if (spillPath !== undefined) view = { ...view, spillPath }
        publish()
        if (callbackError) {
          settle(err(callbackError))
          return
        }
        settle(ok({
          exitCode,
          truncation: view.truncation,
          ...(view.spillPath === undefined ? {} : { spillPath: view.spillPath }),
          ...(view.lastLineBytes === undefined ? {} : { lastLineBytes: view.lastLineBytes }),
        }))
      }, (error) => {
        closeSpill(false)
        settle(err(new ExecutionError('spawn_error', errorMessage(error), toError(error))))
      })
    })
  }
}
