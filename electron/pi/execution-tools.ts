/**
 * 应用自有的执行工具（read / write / edit / bash）。
 *
 * Pi 1.10 的 pi-agent-core 只保留 Agent 与工具循环，不再提供旧 harness 的
 * `createReadTool` / `createWriteTool` / `createEditTool` / `createBashTool`。
 * 这里用 1.10 的 `AgentTool` 契约重新实现同样的四个工具：参数 schema 用
 * TypeBox 声明，具体文件/命令操作全部委托给 `ExecutionEnv`。
 *
 * 与旧版的关键差异：`AgentTool.execute(toolCallId, params, signal?, onUpdate?)`
 * 不再携带 `toolContext`，因此工厂在构建时闭包捕获调用方传入的 env
 * （见 `buildExecutionTools(env)`）。真正决定"助手能碰哪里"的是该 env
 * （生产环境为 `projectExecutionEnv(projectPath)` 返回的 `ConfinedExecutionEnv`）。
 *
 * 写文件与领域工具共用同一条原子写路径和提交态语义
 * （见 `ConfinedExecutionEnv` 的 `writeTextAtomically`）；`bash` 天然无法
 * 逐条约束写行为，仍只靠确认卡把关。
 */
import fs from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'

import type { AgentTool } from '@earendil-works/pi-agent-core'
import { Type, type TSchema } from 'typebox'

import { ConfinedExecutionEnv, type AtomicTextWrite } from './confined-execution-env'
import {
  DEFAULT_MAX_BYTES,
  DEFAULT_MAX_LINES,
  applyShellOutputUpdate,
  formatSize,
  truncateHead,
  utf8ByteLength,
  type ExecutionEnv,
  type FileError,
  type ShellOutputTruncation,
  type ShellOutputView,
} from './execution-env'
import { LocalExecutionEnv } from './local-execution-env'
import { BACKGROUND_CONTEXT, type PiRuntimeContext } from './runtime-context'
import {
  createSecureFileCapability,
  windowsSafeFileSystem,
  type SecureFileCapability,
} from '../security/windows-safe-file-system'
import type { AnyAgentTool } from './tool-types'
import {
  assertNotProjectInformationProjection,
  captureWatchedPathFingerprints,
  compareWatchedPathFingerprints,
  projectionFileWasMutated,
  readProjectionSnapshot,
  recordWatchedFileChange,
  restoreProjectionSnapshot,
} from '../services/project-file-watch'
import { capturePiProjectContext } from './project-context'

/** 没写 timeout 的命令按这个上限跑，避免一条命令把会话挂死。 */
export const DEFAULT_COMMAND_TIMEOUT_SECONDS = 120

/** 与旧 bash 工具一致：timeout 必须为正的有限秒数，且能塞进 setTimeout。 */
const MAX_TIMEOUT_SECONDS = 2_147_483_647 / 1000

// ---------------------------------------------------------------------------
// 工具基础设施
// ---------------------------------------------------------------------------

/**
 * 容器统一擦除具体 schema（`AnyAgentTool = AgentTool<TSchema, unknown>`）。
 * 每个工具在工厂内部仍按自己的 TypeBox schema 做静态类型检查。
 */
function defineExecutionTool<TParameters extends TSchema, TDetails>(
  tool: AgentTool<TParameters, TDetails>,
): AnyAgentTool {
  return tool as unknown as AnyAgentTool
}

/** 执行工具共享同一个 env（由 buildExecutionTools 闭包传入）。 */
function requireRuntimeEnv(env: ExecutionEnv | null, toolName: string): ExecutionEnv {
  if (!env) {
    throw new Error(
      `The ${toolName} tool is unavailable because no execution environment is attached. Open a project before using it`,
    )
  }
  return env
}

function runtimeContext(signal: AbortSignal | undefined): PiRuntimeContext {
  return signal ? { abortSignal: signal } : BACKGROUND_CONTEXT
}

function throwIfAborted(signal: AbortSignal | undefined): void {
  if (signal?.aborted) throw new Error('Operation aborted')
}

function requirePath(value: unknown, toolName: string): string {
  if (typeof value !== 'string' || value.length === 0) {
    throw new Error(`${toolName} requires a non-empty path`)
  }
  return value
}

const UNICODE_SPACES = /[\u00A0\u2000-\u200A\u202F\u205F\u3000]/g

/** 模型偶尔会用 `@path` 或排版用的不间断空格；与旧 Pi 的路径归一保持一致。 */
function normalizeToolPath(input: string): string {
  const normalized = input.replace(UNICODE_SPACES, ' ')
  return normalized.startsWith('@') ? normalized.slice(1) : normalized
}

async function resolveToolPath(env: ExecutionEnv, input: string, context: PiRuntimeContext): Promise<string> {
  const result = await env.absolutePath(normalizeToolPath(input), context)
  if (!result.ok) throw result.error
  return result.value
}

// ---------------------------------------------------------------------------
// read
// ---------------------------------------------------------------------------

const readParameters = Type.Object({
  path: Type.String({ description: 'Path to the file to read (relative or absolute)' }),
  offset: Type.Optional(Type.Number({ description: 'Line number to start reading from (1-indexed)' })),
  limit: Type.Optional(Type.Number({ description: 'Maximum number of lines to read' })),
})

function createReadTool(env: ExecutionEnv | null): AnyAgentTool {
  return defineExecutionTool({
    name: 'read',
    label: 'read',
    description: `Read the contents of a text file. Output is truncated to ${DEFAULT_MAX_LINES} lines or ${DEFAULT_MAX_BYTES / 1024}KB (whichever is hit first). Use offset/limit for large files. When you need the full file, continue with offset until complete.`,
    parameters: readParameters,
    execute: async (_toolCallId, params, signal) => {
      const activeEnv = requireRuntimeEnv(env, 'read')
      const context = runtimeContext(signal)
      throwIfAborted(signal)
      const targetPath = requirePath(params.path, 'read')
      const absolutePath = await resolveToolPath(activeEnv, targetPath, context)
      const readResult = await activeEnv.readTextFile(absolutePath, context)
      if (!readResult.ok) throw readResult.error

      const allLines = readResult.value.split('\n')
      const totalFileLines = allLines.length
      const startLine = params.offset === undefined ? 0 : Math.max(0, Math.floor(params.offset) - 1)
      const startLineDisplay = startLine + 1
      if (startLine >= allLines.length) {
        throw new Error(`Offset ${params.offset} is beyond end of file (${allLines.length} lines total)`)
      }

      let selectedContent: string
      let userLimitedLines: number | undefined
      if (params.limit !== undefined) {
        const limit = Math.max(0, Math.floor(params.limit))
        const endLine = Math.min(startLine + limit, allLines.length)
        selectedContent = allLines.slice(startLine, endLine).join('\n')
        userLimitedLines = endLine - startLine
      } else {
        selectedContent = allLines.slice(startLine).join('\n')
      }

      const truncation = truncateHead(selectedContent)
      let outputText: string
      let details: { truncation: ShellOutputTruncation } | undefined
      if (truncation.firstLineExceedsLimit) {
        const firstLineBytes = utf8ByteLength(allLines[startLine] ?? '')
        outputText = `[Line ${startLineDisplay} is ${formatSize(firstLineBytes)}, exceeds ${formatSize(DEFAULT_MAX_BYTES)} limit. Use the bash tool to extract that line, or read a smaller range.]`
        details = { truncation }
      } else if (truncation.truncated) {
        const endLineDisplay = startLineDisplay + truncation.outputLines - 1
        const nextOffset = endLineDisplay + 1
        outputText = truncation.content
        if (truncation.truncatedBy === 'lines') {
          outputText += `\n\n[Showing lines ${startLineDisplay}-${endLineDisplay} of ${totalFileLines}. Use offset=${nextOffset} to continue.]`
        } else {
          outputText += `\n\n[Showing lines ${startLineDisplay}-${endLineDisplay} of ${totalFileLines} (${formatSize(DEFAULT_MAX_BYTES)} limit). Use offset=${nextOffset} to continue.]`
        }
        details = { truncation }
      } else if (userLimitedLines !== undefined && startLine + userLimitedLines < allLines.length) {
        const remaining = allLines.length - (startLine + userLimitedLines)
        const nextOffset = startLine + userLimitedLines + 1
        outputText = `${truncation.content}\n\n[${remaining} more lines in file. Use offset=${nextOffset} to continue.]`
      } else {
        outputText = truncation.content
      }

      return {
        content: [{ type: 'text' as const, text: outputText }],
        details,
      }
    },
  })
}

// ---------------------------------------------------------------------------
// write
// ---------------------------------------------------------------------------

const writeParameters = Type.Object({
  path: Type.String({ description: 'Path to the file to write (relative or absolute)' }),
  content: Type.String({ description: 'Content to write to the file' }),
})

function createWriteTool(env: ExecutionEnv | null): AnyAgentTool {
  return defineExecutionTool({
    name: 'write',
    label: 'write',
    description: 'Write content to a file. Creates the file if it doesn\'t exist, overwrites if it does. Automatically creates parent directories.',
    parameters: writeParameters,
    executionMode: 'sequential',
    execute: async (_toolCallId, params, signal) => {
      const activeEnv = requireRuntimeEnv(env, 'write')
      const context = runtimeContext(signal)
      throwIfAborted(signal)
      const targetPath = requirePath(params.path, 'write')
      if (typeof params.content !== 'string') throw new Error('write requires string content')
      const absolutePath = await resolveToolPath(activeEnv, targetPath, context)
      const projectRoot = capturePiProjectContext()?.rootPath ?? activeEnv.cwd
      assertNotProjectInformationProjection(projectRoot, absolutePath)
      const writeResult = await activeEnv.writeFile(absolutePath, params.content, context)
      if (!writeResult.ok) throw writeResult.error
      recordWatchedFileChange(absolutePath, { projectRoot })
      return {
        content: [{ type: 'text' as const, text: `Successfully wrote to ${targetPath}` }],
        details: undefined,
      }
    },
  })
}

// ---------------------------------------------------------------------------
// edit
// ---------------------------------------------------------------------------

type EditReplacement = { oldText: string; newText: string }
type EditToolParams = { path: string; edits: EditReplacement[] }

const replaceEditSchema = Type.Object({
  oldText: Type.String({
    description: 'Exact text for one targeted replacement. It must be unique in the original file and must not overlap with any other edits[].oldText in the same call.',
  }),
  newText: Type.String({ description: 'Replacement text for this targeted edit.' }),
})

const editParameters = Type.Object({
  path: Type.String({ description: 'Path to the file to edit (relative or absolute)' }),
  edits: Type.Array(replaceEditSchema, {
    description: 'One or more targeted replacements. Each edit is matched against the original file, not incrementally. Do not include overlapping or nested edits. If two changes touch the same block or nearby lines, merge them into one edit instead.',
  }),
})

function isSingleEditInput(value: unknown): value is EditReplacement {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const edit = value as Record<string, unknown>
  return typeof edit.oldText === 'string' && typeof edit.newText === 'string'
}

/**
 * 兼容旧 Pi 调用形态：`edits` 可以是 JSON 字符串或单个对象，也接受顶层的
 * `oldText` / `newText` 旧参数。正常形态原样通过。
 */
function normalizeEditArguments(input: unknown): unknown {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return input
  const args: Record<string, unknown> = { ...(input as Record<string, unknown>) }
  if (typeof args.edits === 'string') {
    try {
      const parsed: unknown = JSON.parse(args.edits)
      if (Array.isArray(parsed)) args.edits = parsed
      else if (isSingleEditInput(parsed)) args.edits = [parsed]
    } catch {
      // 保留原值，让 schema 校验或 validateEditInput 报出明确错误。
    }
  } else if (isSingleEditInput(args.edits)) {
    args.edits = [args.edits]
  }
  if (typeof args.oldText === 'string' && typeof args.newText === 'string') {
    const edits = Array.isArray(args.edits) ? [...args.edits] : []
    edits.push({ oldText: args.oldText, newText: args.newText })
    delete args.oldText
    delete args.newText
    args.edits = edits
  }
  return args
}

function validateEditInput(input: unknown): { path: string; edits: EditReplacement[] } {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new Error('Edit tool input is invalid. Expected an object with path and edits.')
  }
  const candidate = input as Record<string, unknown>
  if (typeof candidate.path !== 'string' || candidate.path.length === 0) {
    throw new Error('Edit tool input is invalid. path must be a non-empty string.')
  }
  if (!Array.isArray(candidate.edits) || candidate.edits.length === 0) {
    throw new Error('Edit tool input is invalid. edits must contain at least one replacement.')
  }
  const edits = candidate.edits.map((value, index) => {
    if (!isSingleEditInput(value)) {
      throw new Error(`Edit tool input is invalid. edits[${index}] must contain string oldText and newText.`)
    }
    if (value.oldText.length === 0) {
      throw new Error(`edits[${index}].oldText must not be empty.`)
    }
    return { oldText: value.oldText, newText: value.newText }
  })
  return { path: candidate.path, edits }
}

function stripBom(content: string): { bom: string; text: string } {
  return content.startsWith('\uFEFF') ? { bom: '\uFEFF', text: content.slice(1) } : { bom: '', text: content }
}

function normalizeToLF(text: string): string {
  return text.replace(/\r\n/g, '\n').replace(/\r/g, '\n')
}

function detectLineEnding(content: string): '\n' | '\r\n' {
  const crlfIndex = content.indexOf('\r\n')
  const lfIndex = content.indexOf('\n')
  if (lfIndex === -1 || crlfIndex === -1) return '\n'
  return crlfIndex < lfIndex ? '\r\n' : '\n'
}

function restoreLineEndings(text: string, ending: '\n' | '\r\n'): string {
  return ending === '\r\n' ? text.replace(/\n/g, '\r\n') : text
}

function countOccurrences(content: string, search: string): number {
  let count = 0
  for (let index = content.indexOf(search); index !== -1; index = content.indexOf(search, index + 1)) {
    count += 1
  }
  return count
}

/**
 * 在 LF 归一化后的文本上应用精确替换：所有 oldText 都针对原始内容匹配，
 * 必须唯一且互不重叠；随后按位置倒序应用，保证偏移稳定。
 */
function applyEditsToNormalizedContent(
  normalizedContent: string,
  edits: readonly EditReplacement[],
  targetPath: string,
): { baseContent: string; newContent: string; firstChangedLine: number } {
  const totalEdits = edits.length
  const normalizedEdits = edits.map(edit => ({
    oldText: normalizeToLF(edit.oldText),
    newText: normalizeToLF(edit.newText),
  }))
  for (let index = 0; index < normalizedEdits.length; index += 1) {
    if (normalizedEdits[index].oldText.length === 0) {
      throw new Error(`edits[${index}].oldText must not be empty in ${targetPath}.`)
    }
  }

  const matches = normalizedEdits.map((edit, editIndex) => {
    const matchIndex = normalizedContent.indexOf(edit.oldText)
    if (matchIndex === -1) {
      throw new Error(totalEdits === 1
        ? `Could not find the exact text in ${targetPath}. The oldText must match exactly including all whitespace and newlines`
        : `Could not find edits[${editIndex}] in ${targetPath}. The oldText must match exactly including all whitespace and newlines`)
    }
    const occurrences = countOccurrences(normalizedContent, edit.oldText)
    if (occurrences > 1) {
      throw new Error(totalEdits === 1
        ? `Found ${occurrences} occurrences of the text in ${targetPath}. The text must be unique. Please provide more context to make it unique.`
        : `Found ${occurrences} occurrences of edits[${editIndex}] in ${targetPath}. Each oldText must be unique. Please provide more context to make it unique.`)
    }
    return {
      editIndex,
      matchIndex,
      matchLength: edit.oldText.length,
      newText: edit.newText,
    }
  })
  matches.sort((left, right) => left.matchIndex - right.matchIndex)
  for (let index = 1; index < matches.length; index += 1) {
    const previous = matches[index - 1]
    const current = matches[index]
    if (previous.matchIndex + previous.matchLength > current.matchIndex) {
      throw new Error(`edits[${previous.editIndex}] and edits[${current.editIndex}] overlap in ${targetPath}. Merge them into one edit or target disjoint regions.`)
    }
  }

  let newContent = normalizedContent
  for (let index = matches.length - 1; index >= 0; index -= 1) {
    const match = matches[index]
    newContent = newContent.slice(0, match.matchIndex) + match.newText + newContent.slice(match.matchIndex + match.matchLength)
  }
  if (newContent === normalizedContent) {
    throw new Error(totalEdits === 1
      ? `No changes made to ${targetPath}. The replacement produced identical content.`
      : `No changes made to ${targetPath}. The replacements produced identical content.`)
  }
  const firstChangedLine = normalizedContent.slice(0, matches[0].matchIndex).split('\n').length
  return { baseContent: normalizedContent, newContent, firstChangedLine }
}

function editAccessError(targetPath: string, error: FileError): Error {
  return new Error(`Could not edit file: ${targetPath}. ${error.message} (error code: ${error.code})`, { cause: error })
}

function createEditTool(env: ExecutionEnv | null): AnyAgentTool {
  return defineExecutionTool({
    name: 'edit',
    label: 'edit',
    description: 'Edit a single file using exact text replacement. Every edits[].oldText must match a unique, non-overlapping region of the original file. If two changes affect the same block or nearby lines, merge them into one edit instead of emitting overlapping edits. Do not include large unchanged regions just to connect distant changes.',
    parameters: editParameters,
    prepareArguments: (args: unknown) => normalizeEditArguments(args) as EditToolParams,
    executionMode: 'sequential',
    execute: async (_toolCallId, rawParams, signal) => {
      const activeEnv = requireRuntimeEnv(env, 'edit')
      const context = runtimeContext(signal)
      throwIfAborted(signal)
      const { path: targetPath, edits } = validateEditInput(normalizeEditArguments(rawParams))
      const absolutePath = await resolveToolPath(activeEnv, targetPath, context)

      const info = await activeEnv.fileInfo(absolutePath, context)
      if (!info.ok) throw editAccessError(targetPath, info.error)
      if (info.value.kind !== 'file' && info.value.kind !== 'symlink') {
        throw new Error(`Could not edit file: ${targetPath}. Path is not a file.`)
      }
      const readResult = await activeEnv.readTextFile(absolutePath, context)
      if (!readResult.ok) throw editAccessError(targetPath, readResult.error)

      const { bom, text: content } = stripBom(readResult.value)
      const originalEnding = detectLineEnding(content)
      const normalizedContent = normalizeToLF(content)
      const { newContent, firstChangedLine } = applyEditsToNormalizedContent(normalizedContent, edits, targetPath)
      const finalContent = bom + restoreLineEndings(newContent, originalEnding)
      throwIfAborted(signal)
      const projectRoot = capturePiProjectContext()?.rootPath ?? activeEnv.cwd
      assertNotProjectInformationProjection(projectRoot, absolutePath)
      const writeResult = await activeEnv.writeFile(absolutePath, finalContent, context)
      if (!writeResult.ok) throw editAccessError(targetPath, writeResult.error)
      recordWatchedFileChange(absolutePath, { projectRoot })

      return {
        content: [{ type: 'text' as const, text: `Successfully replaced ${edits.length} block(s) in ${targetPath}.` }],
        details: {
          path: absolutePath,
          replacedBlocks: edits.length,
          firstChangedLine,
        },
      }
    },
  })
}

// ---------------------------------------------------------------------------
// bash
// ---------------------------------------------------------------------------

const bashParameters = Type.Object({
  command: Type.String({ description: 'Shell command to execute' }),
  timeout: Type.Optional(Type.Number({ description: `Timeout in seconds (optional, defaults to ${DEFAULT_COMMAND_TIMEOUT_SECONDS})` })),
})

interface BashDetails {
  truncation?: ShellOutputTruncation
  fullOutputPath?: string
}

function validateTimeout(timeout: number | undefined): void {
  if (timeout === undefined) return
  if (!Number.isFinite(timeout) || timeout <= 0) {
    throw new Error('Invalid timeout: must be a finite number of seconds')
  }
  if (timeout > MAX_TIMEOUT_SECONDS) {
    throw new Error(`Invalid timeout: maximum is ${MAX_TIMEOUT_SECONDS} seconds`)
  }
}

function createBashTool(env: ExecutionEnv | null): AnyAgentTool {
  return defineExecutionTool({
    name: 'bash',
    label: 'bash',
    description: `Execute a command in the project working directory and return combined stdout and stderr. On Windows commands run through cmd.exe; on other platforms through /bin/sh. Output is truncated to the last ${DEFAULT_MAX_LINES} lines or ${DEFAULT_MAX_BYTES / 1024}KB (whichever is hit first). If truncated, the full output is saved to a temporary file. Optionally provide a timeout in seconds (defaults to ${DEFAULT_COMMAND_TIMEOUT_SECONDS}).`,
    parameters: bashParameters,
    executionMode: 'sequential',
    execute: async (_toolCallId, params, signal, onUpdate) => {
      const activeEnv = requireRuntimeEnv(env, 'bash')
      const context = runtimeContext(signal)
      throwIfAborted(signal)
      const command = params.command
      if (typeof command !== 'string' || command.trim().length === 0) {
        throw new Error('bash requires a non-empty command')
      }
      validateTimeout(params.timeout)
      const timeout = params.timeout ?? DEFAULT_COMMAND_TIMEOUT_SECONDS
      const projectRoot = capturePiProjectContext()?.rootPath ?? activeEnv.cwd
      const watchedBefore = captureWatchedPathFingerprints(projectRoot)
      const projectionBefore = readProjectionSnapshot(projectRoot)

      let view: ShellOutputView | undefined
      const result = await activeEnv.exec(command, {
        cwd: activeEnv.cwd,
        env: {},
        inheritEnv: true,
        timeout,
        capture: {
          limits: { maxBytes: DEFAULT_MAX_BYTES, maxLines: DEFAULT_MAX_LINES, retain: 'tail' },
          spill: true,
        },
        onUpdate: (update) => {
          view = applyShellOutputUpdate(view, update)
          if (!onUpdate) return
          const current = view
          onUpdate({
            content: [{ type: 'text' as const, text: current.text }],
            details: current.truncation.truncated
              ? {
                truncation: current.truncation,
                ...(current.spillPath === undefined ? {} : { fullOutputPath: current.spillPath }),
              }
              : undefined,
          })
        },
      }, context)

      const capture: ShellOutputView | undefined = result.ok
        ? { text: view?.text ?? '', ...result.value }
        : view
      let outputText = capture?.text ?? ''
      let details: BashDetails | undefined
      if (capture?.truncation.truncated) {
        const spillPath = capture.spillPath
        details = {
          truncation: capture.truncation,
          ...(spillPath === undefined ? {} : { fullOutputPath: spillPath }),
        }
        const startLine = capture.truncation.totalLines - capture.truncation.outputLines + 1
        const endLine = capture.truncation.totalLines
        const fullOutput = spillPath === undefined ? '' : ` Full output: ${spillPath}`
        if (capture.truncation.lastLinePartial) {
          const lastLineSize = formatSize(capture.lastLineBytes ?? capture.truncation.outputBytes)
          outputText += `\n\n[Showing last ${formatSize(capture.truncation.outputBytes)} of line ${endLine} (line is ${lastLineSize}).${fullOutput}]`
        } else if (capture.truncation.truncatedBy === 'lines') {
          outputText += `\n\n[Showing lines ${startLine}-${endLine} of ${capture.truncation.totalLines}.${fullOutput}]`
        } else {
          outputText += `\n\n[Showing lines ${startLine}-${endLine} of ${capture.truncation.totalLines} (${formatSize(DEFAULT_MAX_BYTES)} limit).${fullOutput}]`
        }
      }

      if (projectionFileWasMutated(projectRoot, projectionBefore?.content ?? null)) {
        restoreProjectionSnapshot(projectRoot, projectionBefore)
        throw new Error('项目信息.md / Project Information.md 是项目事实的只读投影。bash 不能改写该文件；请到《作品设定》修改这些事实。')
      }
      compareWatchedPathFingerprints(watchedBefore, projectRoot)

      if (!result.ok) {
        const status = result.error.code === 'timeout'
          ? `Command timed out after ${timeout} seconds`
          : result.error.code === 'aborted'
            ? 'Command aborted'
            : result.error.message
        throw new Error(outputText ? `${outputText}\n\n${status}` : status, { cause: result.error })
      }
      if (result.value.exitCode !== 0) {
        throw new Error(`${outputText ? `${outputText}\n\n` : ''}Command exited with code ${result.value.exitCode}`)
      }
      return {
        content: [{ type: 'text' as const, text: outputText || '(no output)' }],
        details,
      }
    },
  })
}

// ---------------------------------------------------------------------------
// 装配与项目环境
// ---------------------------------------------------------------------------

/**
 * 构建四个执行工具。`env` 会被闭包捕获；传 null/undefined 时工具仍可列出
 * （用于展示/计数），但执行会抛出明确的"执行环境不可用"错误。
 */
export function buildExecutionTools(env: ExecutionEnv | null = null): AnyAgentTool[] {
  return [
    createReadTool(env),
    createWriteTool(env),
    createEditTool(env),
    createBashTool(env),
  ]
}

/**
 * 助手执行工具的原子写：与领域写工具共用同一条路径。
 *
 * 平台安全助手（Windows / macOS）在根句柄内完成替换，失败会带
 * `commitState`；没有助手的平台（Linux 开发/CI）退回同目录临时文件 +
 * rename，保证「要么整份落地，要么不落地」这条语义不变。
 */
function agentAtomicTextWrite(roots: readonly string[]): AtomicTextWrite {
  return async (fullPath, content) => {
    if (isPlatformHelperUnavailable()) {
      await plainAtomicTextWrite(fullPath, content)
      return
    }
    const root = roots.find(candidate => !path.relative(path.resolve(candidate), fullPath).startsWith('..'))
    if (!root) throw new Error('写入路径不在助手可访问的目录内')
    const capability = createSecureFileCapability(root, fullPath)
    await windowsSafeFileSystem.mkdir(parentCapability(capability))
    await windowsSafeFileSystem.writeTextAtomically(capability, content)
  }
}

/** 安全助手只覆盖 win32/darwin；其它平台由调用方走 Node 兜底。 */
function isPlatformHelperUnavailable(): boolean {
  return process.platform !== 'win32' && process.platform !== 'darwin'
}

function parentCapability(capability: SecureFileCapability): SecureFileCapability {
  const parent = path.dirname(capability.relativePath)
  return {
    rootPath: capability.rootPath,
    relativePath: parent === '.' ? '' : parent,
    rootIdentity: capability.rootIdentity,
  }
}

/** 同目录临时文件 + rename：POSIX 与 Windows 的 rename 都会整份替换。 */
async function plainAtomicTextWrite(fullPath: string, content: string): Promise<void> {
  const directory = path.dirname(fullPath)
  await fs.promises.mkdir(directory, { recursive: true })
  const temporaryPath = path.join(directory, `.${path.basename(fullPath)}.${randomUUID()}.tmp`)
  try {
    await fs.promises.writeFile(temporaryPath, content, 'utf8')
    await fs.promises.rename(temporaryPath, fullPath)
  } catch (error) {
    await fs.promises.rm(temporaryPath, { force: true }).catch(() => {})
    throw error
  }
}

/** 助手执行环境：cwd 与可访问范围钉在项目根，并保护应用私有的 .vela 目录。 */
export function projectExecutionEnv(projectPath: string): ConfinedExecutionEnv {
  return new ConfinedExecutionEnv(
    new LocalExecutionEnv({ cwd: projectPath }),
    [projectPath],
    {
      writeTextAtomically: agentAtomicTextWrite([projectPath]),
      protectedPaths: [path.join(projectPath, '.vela')],
    },
  )
}
