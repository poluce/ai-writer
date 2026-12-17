/**
 * 应用自有的执行环境契约（从 Pi 0.99 harness 迁出的最小接口）。
 *
 * Pi 1.10 的 pi-agent-core 只保留 Agent / agent loop；执行环境与文件/命令工具
 * 改由应用持有。这里沿用原 harness 的 Result 语义，避免把文件失败抛成异常。
 */
import type { PiRuntimeContext } from './runtime-context'

/** Result of a fallible operation. Expected failures are returned instead of thrown. */
export type Result<TValue, TError> =
  | { ok: true; value: TValue }
  | { ok: false; error: TError }

export function ok<TValue, TError = never>(value: TValue): Result<TValue, TError> {
  return { ok: true, value }
}

export function err<TValue = never, TError = never>(error: TError): Result<TValue, TError> {
  return { ok: false, error }
}

export function getOrThrow<TValue, TError>(result: Result<TValue, TError>): TValue {
  if (!result.ok) throw result.error
  return result.value
}

export type FileKind = 'file' | 'directory' | 'symlink'

export type FileErrorCode =
  | 'aborted'
  | 'not_found'
  | 'permission_denied'
  | 'not_directory'
  | 'is_directory'
  | 'invalid'
  | 'not_supported'
  | 'unknown'

export class FileError extends Error {
  code: FileErrorCode
  path?: string

  constructor(code: FileErrorCode, message: string, path?: string, cause?: Error) {
    super(message, cause === undefined ? undefined : { cause })
    this.name = 'FileError'
    this.code = code
    this.path = path
  }
}

export type ExecutionErrorCode =
  | 'aborted'
  | 'timeout'
  | 'shell_unavailable'
  | 'spawn_error'
  | 'callback_error'
  | 'unknown'

export class ExecutionError extends Error {
  code: ExecutionErrorCode
  spillPath?: string

  constructor(code: ExecutionErrorCode, message: string, cause?: Error) {
    super(message, cause === undefined ? undefined : { cause })
    this.name = 'ExecutionError'
    this.code = code
  }
}

export interface FileInfo {
  name: string
  path: string
  kind: FileKind
  size: number
  mtimeMs: number
}

export interface TextLine {
  text: string
  /** Whether the line ended with `\n`; callers use this to discard a torn final record. */
  terminated: boolean
}

/** Pull-based UTF-8 line reader that preserves final-line termination. */
export interface TextLineReader {
  readLine(context: PiRuntimeContext): Promise<Result<TextLine | undefined, FileError>>
  close(context: PiRuntimeContext): Promise<void>
}

/** Which portion of bounded output survives after the limit is crossed. */
export type ShellOutputRetention = 'head' | 'tail'

export interface ShellOutputLimits {
  maxBytes: number
  maxLines: number
  retain?: ShellOutputRetention
}

export interface ShellOutputCaptureOptions {
  limits: ShellOutputLimits
  /** Preserve complete output in an execution-environment-local file after the limits are crossed. */
  spill?: boolean
}

export interface ShellOutputTruncation {
  truncated: boolean
  truncatedBy: 'bytes' | 'lines' | null
  totalLines: number
  totalBytes: number
  outputLines: number
  outputBytes: number
  lastLinePartial: boolean
  firstLineExceedsLimit: boolean
  maxLines: number
  maxBytes: number
}

export interface ShellOutputMetadata {
  truncation: ShellOutputTruncation
  spillPath?: string
  lastLineBytes?: number
}

export interface ShellOutputView extends ShellOutputMetadata {
  text: string
}

export type ShellOutputUpdate =
  | { kind: 'replace'; output: ShellOutputView }
  | { kind: 'append'; text: string; metadata: ShellOutputMetadata }
  | { kind: 'slide'; drop: number; text: string; metadata: ShellOutputMetadata }
  | { kind: 'metadata'; metadata: ShellOutputMetadata }

export interface ShellExecResult extends ShellOutputMetadata {
  exitCode: number
}

export interface ShellExecOptions {
  /** Working directory for the command. Relative paths resolve against cwd. */
  cwd?: string
  /** Environment variables for the command. */
  env?: Record<string, string>
  /** Whether to inherit the execution environment's default variables. Defaults to true. */
  inheritEnv?: boolean
  /** Timeout in seconds. */
  timeout?: number
  /** Source-side bounded capture. */
  capture?: ShellOutputCaptureOptions
  /** Called with bounded output changes. */
  onUpdate?: (update: ShellOutputUpdate, context: PiRuntimeContext) => void
}

export interface FileSystem {
  cwd: string
  absolutePath(path: string, context: PiRuntimeContext): Promise<Result<string, FileError>>
  joinPath(parts: string[], context: PiRuntimeContext): Promise<Result<string, FileError>>
  readTextFile(path: string, context: PiRuntimeContext): Promise<Result<string, FileError>>
  openTextLineReader(path: string, context: PiRuntimeContext): Promise<Result<TextLineReader, FileError>>
  readTextLines(path: string, options: { maxLines?: number } | undefined, context: PiRuntimeContext): Promise<Result<string[], FileError>>
  readBinaryFile(path: string, context: PiRuntimeContext): Promise<Result<Uint8Array, FileError>>
  writeFile(path: string, content: string | Uint8Array, context: PiRuntimeContext): Promise<Result<void, FileError>>
  appendFile(path: string, content: string | Uint8Array, context: PiRuntimeContext): Promise<Result<void, FileError>>
  renameFile(sourcePath: string, destinationPath: string, context: PiRuntimeContext): Promise<Result<void, FileError>>
  fileInfo(path: string, context: PiRuntimeContext): Promise<Result<FileInfo, FileError>>
  listDir(path: string, context: PiRuntimeContext): Promise<Result<FileInfo[], FileError>>
  canonicalPath(path: string, context: PiRuntimeContext): Promise<Result<string, FileError>>
  exists(path: string, context: PiRuntimeContext): Promise<Result<boolean, FileError>>
  createDir(path: string, options: { recursive?: boolean } | undefined, context: PiRuntimeContext): Promise<Result<void, FileError>>
  remove(path: string, options: { recursive?: boolean; force?: boolean } | undefined, context: PiRuntimeContext): Promise<Result<void, FileError>>
  createTempDir(prefix: string | undefined, context: PiRuntimeContext): Promise<Result<string, FileError>>
  createTempFile(options: { prefix?: string; suffix?: string } | undefined, context: PiRuntimeContext): Promise<Result<string, FileError>>
  cleanup(context: PiRuntimeContext): Promise<void>
}

export interface Shell {
  exec(command: string, options: ShellExecOptions | undefined, context: PiRuntimeContext): Promise<Result<ShellExecResult, ExecutionError>>
  cleanup(context: PiRuntimeContext): Promise<void>
}

export interface ExecutionEnv extends FileSystem, Shell {}
