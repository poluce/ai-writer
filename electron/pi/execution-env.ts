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

/** 命令行输出默认保留上限：先到者生效（与原 Pi harness 的默认值一致）。 */
export const DEFAULT_MAX_LINES = 2000
export const DEFAULT_MAX_BYTES = 50 * 1024

 /** 截断后的输出内容与元数据。 */
export interface TruncatedOutput extends ShellOutputTruncation {
  content: string
}

export interface TruncationOptions {
  maxLines?: number
  maxBytes?: number
}

const textEncoder = new TextEncoder()

/** UTF-8 字节长度。 */
export function utf8ByteLength(content: string): number {
  return textEncoder.encode(content).byteLength
}

/** 把字节数格式化成便于模型理解的大小文本。 */
export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes}B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)}KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)}MB`
}

function splitLinesForCounting(content: string): string[] {
  if (content.length === 0) return []
  const lines = content.split('\n')
  if (content.endsWith('\n')) lines.pop()
  return lines
}

function replaceUnpairedSurrogates(content: string): string {
  let output = ''
  for (let index = 0; index < content.length; index += 1) {
    const code = content.charCodeAt(index)
    if (code >= 0xd800 && code <= 0xdbff) {
      if (index + 1 < content.length) {
        const next = content.charCodeAt(index + 1)
        if (next >= 0xdc00 && next <= 0xdfff) {
          output += content[index] + content[index + 1]
          index += 1
          continue
        }
      }
      output += '\uFFFD'
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      output += '\uFFFD'
    } else {
      output += content[index]
    }
  }
  return output
}

/**
 * 从头部保留前 N 行 / 字节（适合文件读取）。
 *
 * 不会返回半行；若第一行本身超过字节上限，返回空内容并标记 `firstLineExceedsLimit`。
 */
export function truncateHead(content: string, options: TruncationOptions = {}): TruncatedOutput {
  const maxLines = options.maxLines ?? DEFAULT_MAX_LINES
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_BYTES
  const totalBytes = utf8ByteLength(content)
  const lines = splitLinesForCounting(content)
  const totalLines = lines.length
  if (totalLines <= maxLines && totalBytes <= maxBytes) {
    return {
      content,
      truncated: false,
      truncatedBy: null,
      totalLines,
      totalBytes,
      outputLines: totalLines,
      outputBytes: totalBytes,
      lastLinePartial: false,
      firstLineExceedsLimit: false,
      maxLines,
      maxBytes,
    }
  }
  const firstLineBytes = utf8ByteLength(lines[0] ?? '')
  if (firstLineBytes > maxBytes) {
    return {
      content: '',
      truncated: true,
      truncatedBy: 'bytes',
      totalLines,
      totalBytes,
      outputLines: 0,
      outputBytes: 0,
      lastLinePartial: false,
      firstLineExceedsLimit: true,
      maxLines,
      maxBytes,
    }
  }
  const outputLines: string[] = []
  let outputBytesCount = 0
  let truncatedBy: 'lines' | 'bytes' = 'lines'
  for (let index = 0; index < lines.length && index < maxLines; index += 1) {
    const line = lines[index]
    const lineBytes = utf8ByteLength(line) + (index > 0 ? 1 : 0)
    if (outputBytesCount + lineBytes > maxBytes) {
      truncatedBy = 'bytes'
      break
    }
    outputLines.push(line)
    outputBytesCount += lineBytes
  }
  if (outputLines.length >= maxLines && outputBytesCount <= maxBytes) truncatedBy = 'lines'
  const outputContent = outputLines.join('\n')
  const finalOutputBytes = utf8ByteLength(outputContent)
  return {
    content: outputContent,
    truncated: true,
    truncatedBy,
    totalLines,
    totalBytes,
    outputLines: outputLines.length,
    outputBytes: finalOutputBytes,
    lastLinePartial: false,
    firstLineExceedsLimit: false,
    maxLines,
    maxBytes,
  }
}

function truncateStringToBytesFromEnd(value: string, maxBytes: number): string {
  if (maxBytes <= 0) return ''
  let outputBytes = 0
  let start = value.length
  let needsReplacement = false
  for (let index = value.length; index > 0;) {
    let characterStart = index - 1
    const code = value.charCodeAt(characterStart)
    let characterBytes: number
    let unpairedSurrogate = false
    if (code >= 0xdc00 && code <= 0xdfff && characterStart > 0) {
      const previous = value.charCodeAt(characterStart - 1)
      if (previous >= 0xd800 && previous <= 0xdbff) {
        characterStart -= 1
        characterBytes = 4
      } else {
        characterBytes = 3
        unpairedSurrogate = true
      }
    } else if (code >= 0xd800 && code <= 0xdfff) {
      characterBytes = 3
      unpairedSurrogate = true
    } else {
      characterBytes = code <= 0x7f ? 1 : code <= 0x7ff ? 2 : 3
    }
    if (outputBytes + characterBytes > maxBytes) break
    outputBytes += characterBytes
    start = characterStart
    needsReplacement ||= unpairedSurrogate
    index = characterStart
  }
  const output = value.slice(start)
  return needsReplacement ? replaceUnpairedSurrogates(output) : output
}

/**
 * 从尾部保留后 N 行 / 字节（适合命令输出：错误与结果通常在末尾）。
 *
 * 末行本身超过字节上限时，允许保留该行的末尾一部分并标记 `lastLinePartial`。
 */
export function truncateTail(content: string, options: TruncationOptions = {}): TruncatedOutput {
  const maxLines = options.maxLines ?? DEFAULT_MAX_LINES
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_BYTES
  const totalBytes = utf8ByteLength(content)
  const lines = splitLinesForCounting(content)
  const totalLines = lines.length
  if (totalLines <= maxLines && totalBytes <= maxBytes) {
    return {
      content,
      truncated: false,
      truncatedBy: null,
      totalLines,
      totalBytes,
      outputLines: totalLines,
      outputBytes: totalBytes,
      lastLinePartial: false,
      firstLineExceedsLimit: false,
      maxLines,
      maxBytes,
    }
  }
  const outputLines: string[] = []
  let outputBytesCount = 0
  let truncatedBy: 'lines' | 'bytes' = 'lines'
  let lastLinePartial = false
  for (let index = lines.length - 1; index >= 0 && outputLines.length < maxLines; index -= 1) {
    const line = lines[index]
    const lineBytes = utf8ByteLength(line) + (outputLines.length > 0 ? 1 : 0)
    if (outputBytesCount + lineBytes > maxBytes) {
      truncatedBy = 'bytes'
      if (outputLines.length === 0) {
        const truncatedLine = truncateStringToBytesFromEnd(line, maxBytes)
        outputLines.unshift(truncatedLine)
        outputBytesCount = utf8ByteLength(truncatedLine)
        lastLinePartial = true
      }
      break
    }
    outputLines.unshift(line)
    outputBytesCount += lineBytes
  }
  if (outputLines.length >= maxLines && outputBytesCount <= maxBytes) truncatedBy = 'lines'
  const outputContent = outputLines.join('\n')
  const finalOutputBytes = utf8ByteLength(outputContent)
  return {
    content: outputContent,
    truncated: true,
    truncatedBy,
    totalLines,
    totalBytes,
    outputLines: outputLines.length,
    outputBytes: finalOutputBytes,
    lastLinePartial,
    firstLineExceedsLimit: false,
    maxLines,
    maxBytes,
  }
}

// eslint-disable-next-line no-control-regex -- 刻意剔除终端控制字符（保留换行与制表符）。
const INVALID_SHELL_OUTPUT = /[\x00-\x08\x0b-\x1f\ufff9-\ufffb]/g

/** 去掉终端控制字符（保留 `\n` 与 `\t`），避免把不可见控制序列喂给模型。 */
export function sanitizeShellOutput(text: string): string {
  return text.replace(INVALID_SHELL_OUTPUT, '')
}

/** 将流式输出更新折叠成完整视图。 */
export function applyShellOutputUpdate(
  current: ShellOutputView | undefined,
  update: ShellOutputUpdate,
): ShellOutputView {
  switch (update.kind) {
    case 'replace':
      return update.output
    case 'append':
      return { text: `${current?.text ?? ''}${update.text}`, ...update.metadata }
    case 'slide':
      return { text: `${current?.text.slice(update.drop) ?? ''}${update.text}`, ...update.metadata }
    case 'metadata':
      return { text: current?.text ?? '', ...update.metadata }
  }
}
