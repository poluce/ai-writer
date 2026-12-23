import {
  AssistantEntry,
  CompactionTask,
  GenerationTask,
  Harness,
  LiveDoc,
  ToolTask,
  UserEntry,
  createRegistry,
  defineExtension,
  hook,
  section,
  type Conversation,
  type ConversationRetryPolicy,
  type ConversationView,
  type Extension,
  type Harness as DurableHarness,
  type LiveState,
  type Registry,
  type SettledSubmissionRecord,
  type ToolExecutionResult,
  type ToolHookCall,
  type ToolRegistration,
} from '@earendil-works/pi-durable'
import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context'
import { openNodeJsonlStorage } from '@earendil-works/pi-durable/storage/jsonl/node'
import type { Models, Usage } from '@earendil-works/pi-ai'

import { recordAgentCall, recordAgentFailure } from './llm-call-accounting'
import { afterUnknownCommit } from './commit-state'
import { TOOL_RESULT_MAX_BYTES, TOOL_RESULT_MAX_LINES, truncateToolResultContent, truncateToolText } from './tool-result'
import type { AnyAgentTool } from './tool-types'
import { buildExecutionTools } from './execution-tools'
import { withCompleteToolResults } from './tool-builder'
import { ConfinedExecutionEnv } from './confined-execution-env'
import type { ExecutionEnv } from './execution-env'
import { logFailure, logInfo } from '../../src/shared/fail-log'
import { buildAppContextEnvelope, composeUserMessageWithAppContext } from './agent-l1-context'
import {
  appendAgentsFilePrompt,
  latestCompactionEntryId,
  resolveAgentsFilePromptState,
  type AgentsFilePromptState,
} from './agents-file-prompt'
import { capturePiProjectContext } from './project-context'
import {
  buildCompactionSystemPrompt,
  buildCompactionUserPrompt,
  compactionSummaryText,
} from './compact-prompt'
import { readProjectCompactFile } from '../services/project-compact-file'
import type { AgentEditorSnapshot, PiAgentEvent, PiToolCallInfo } from '../../src/shared/agent-events'
import type { FileWriteCommitState } from '../../src/shared/ipc-channels'
import type { AgentPromptHistoryTurn, AssistantType } from '../../src/shared/agent-conversation-archive'
import { assistantTypeFromConversationId } from '../../src/shared/agent-conversation-archive'
import { writingLanguageText, type WritingLanguage } from '../../src/shared/writing-language'
import type { AssistantThinkingLevel } from '../../src/shared/agent-runtime'
import type { PiModelRuntime } from './pi-models'
import type { DurableConversationSession } from './agent-conversation-store'
import { getActiveProjectPath } from '../database-lifecycle'
import { relativePathFromProject } from '../services/project-file-watch'
import { UpdateLedgerRepository } from '../repositories/update-ledger-repository'
import {
  resourceKeyForSuccessfulRead,
  resourceKeysForSuccessfulWrite,
  takePendingNoticeText,
  unreadProjectInformationSentence,
  withConversationNoticeLock,
} from './update-watch-notices'

export type { PiAgentEvent } from '../../src/shared/agent-events'

/** 一个会话文件里的唯一 lane。 */
export { AGENT_LANE_NAME } from './agent-conversation/session-entry'
export const VELA_SESSION_CONFIG = Object.freeze({
  namespace: 'vela',
  key: 'session-config',
  kind: 'value' as const,
})


/** 旧 harness 的默认压缩阈值；pi-durable 的 CompactionPolicy 字段兼容它。 */
export const DEFAULT_COMPACTION_SETTINGS = Object.freeze({
  enabled: true,
  reserveTokens: 16384,
  keepRecentTokens: 20000,
})

export interface AgentCompactionSettings {
  enabled: boolean
  reserveTokens: number
  keepRecentTokens: number
}

const EMPTY_USAGE: Usage = {
  input: 0,
  output: 0,
  cacheRead: 0,
  cacheWrite: 0,
  totalTokens: 0,
  cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
}

const DURABLE_EXTENSION_NAME = 'vela-session'

/**
 * 一个会话的完整工具表 = 领域工具 + 应用自有的执行工具。
 */
function composeSessionTools(
  domainTools: readonly AnyAgentTool[],
  executionEnv: ExecutionEnv | null,
  language: WritingLanguage,
): AnyAgentTool[] {
  return [
    ...domainTools,
    ...(executionEnv
      ? buildExecutionTools(executionEnv).map(tool => withCompleteToolResults(tool, language))
      : []),
  ]
}

export interface AgentSessionOptions {
  /** 这次会话的 pi-ai 运行时；pi-durable 直接用它发请求。 */
  models: Models
  model: PiModelRuntime['model']
  /** `llm_calls` 记账用的模型身份。 */
  modelIdentity: { modelId: string; modelName: string }
  systemPrompt: string
  tools: AnyAgentTool[]
  /** 执行前必须用户确认的工具名。 */
  confirmationToolNames?: ReadonlySet<string>
  /** 有它才挂执行工具（read / write / edit / bash）。 */
  executionEnv?: ExecutionEnv | null
  language: WritingLanguage
  /** Emit a normalized event toward the renderer (IPC send in production). */
  emit: (event: PiAgentEvent) => void
  /** 应用自有的持久会话包装（pi-durable JSONL storage）。 */
  session: DurableConversationSession
  conversationId?: string
  /** 压缩阈值；默认与旧 harness 一致。 */
  compactionSettings?: AgentCompactionSettings
  /** 生成重试策略；缺省沿用 pi-durable 的默认值。 */
  retrySettings?: Partial<ConversationRetryPolicy>
  /** 思考等级；缺省 `off`。 */
  thinkingLevel?: AssistantThinkingLevel
  /** 助手类型：通用写作助手（general）、架构助手（architect）等。 */
  assistantType?: AssistantType
}

interface PendingConfirmation {
  resolve: (confirmed: boolean) => void
  call: PiToolCallInfo
  cleanup?: () => void
}

function extractAssistantText(message: unknown): string {
  if (!message || typeof message !== 'object') return ''
  const content = (message as { content?: unknown }).content
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  return content
    .filter((block): block is { type: 'text'; text: string } => (
      Boolean(block) && typeof block === 'object'
      && (block as { type?: unknown }).type === 'text'
      && typeof (block as { text?: unknown }).text === 'string'
    ))
    .map(block => block.text)
    .join('')
}

function normalizeDetails(details: unknown): Record<string, unknown> | undefined {
  if (details === undefined) return undefined
  if (details && typeof details === 'object' && !Array.isArray(details)) {
    return details as Record<string, unknown>
  }
  return { value: details }
}

/**
 * 一个长期存活的 Pi Durable 会话（主进程）。
 *
 * pi-durable 的 `Harness` 接管对话循环、工具任务、重试、自动压缩与崩溃恢复；
 * 这一层只做：
 * 1. 把 Vela 的领域工具 / 执行工具注册为 pi-durable 扩展；
 * 2. 把 durable 的工具钩子与 live watch 翻译成渲染层的 `PiAgentEvent`；
 * 3. 本应用的领域语义——确认往返、工具结果截断、「未知提交态不重试」、用量记账。
 */
export class AgentSession {
  private readonly models: Models
  private readonly model: PiModelRuntime['model']
  private readonly compactionSettings: AgentCompactionSettings
  private readonly retrySettings: Partial<ConversationRetryPolicy> | null
  private readonly emit: (event: PiAgentEvent) => void
  private readonly language: WritingLanguage
  private readonly conversationId: string | null
  private readonly confirmationNames: ReadonlySet<string>
  private readonly modelIdentity: { modelId: string; modelName: string }
  private readonly session: DurableConversationSession
  private readonly thinkingLevel: AssistantThinkingLevel
  private readonly assistantType: AssistantType
  private readonly commitTracker: ConfinedExecutionEnv | null
  private readonly executionEnv: ExecutionEnv | null
  private readonly registry: Registry
  private accountedModels: Models | null = null

  private domainTools: AnyAgentTool[]
  private systemPrompt: string
  private baseSystemPrompt: string
  private editorSnapshot: AgentEditorSnapshot | null = null
  private requestStartedAt: number | null = null
  private failureRecordedForRun = false
  private readonly pendingConfirmations = new Map<string, PendingConfirmation>()
  private readonly toolCalls = new Map<string, PiToolCallInfo>()
  private readonly announcedToolCalls = new Set<string>()
  /** Calls whose final card was already emitted (aborted/blocked calls can get a second hook pass). */
  private readonly completedToolCalls = new Set<string>()
  private fullText = ''
  private lastRunFailure: string | null = null
  private streamedText = ''
  private executionMode: 'plan' | 'writing' = 'plan'
  private readonly toolsMap = new Map<string, AnyAgentTool>()
  private busy = false
  private closed = false
  private harness: DurableHarness | null = null
  private conversation: Conversation | null = null
  private watchStopped: (() => Promise<unknown>) | null = null
  private readonly seenEntryIds = new Set<string>()
  private watchStarted = false
  private agentsFilePromptState: AgentsFilePromptState | null = null
  private streamAttemptKey = ''

  private constructor(options: AgentSessionOptions) {
    this.models = options.models
    this.model = options.model
    this.compactionSettings = options.compactionSettings ?? DEFAULT_COMPACTION_SETTINGS
    this.retrySettings = options.retrySettings ?? null
    this.emit = options.emit
    this.language = options.language
    this.conversationId = options.conversationId ?? null
    this.confirmationNames = options.confirmationToolNames ?? new Set<string>()
    this.modelIdentity = options.modelIdentity
    this.session = options.session
    this.thinkingLevel = options.thinkingLevel ?? 'off'
    this.assistantType = options.assistantType ?? (
      options.conversationId
        ? assistantTypeFromConversationId(options.conversationId)
        : 'general'
    )
    this.executionEnv = options.executionEnv ?? null
    this.commitTracker = options.executionEnv instanceof ConfinedExecutionEnv
      ? options.executionEnv
      : null
    this.domainTools = [...options.tools]
    for (const tool of options.tools) this.toolsMap.set(tool.name, tool)
    this.systemPrompt = options.systemPrompt
    this.baseSystemPrompt = options.systemPrompt
    this.registry = createRegistry()
  }

  static async create(options: AgentSessionOptions): Promise<AgentSession> {
    const session = new AgentSession(options)
    await session.initialize()
    return session
  }

  private async initialize(): Promise<void> {
    const storage = await openNodeJsonlStorage(this.session.storageDir, BACKGROUND_CONTEXT)
    this.registry.install(this.buildExtension())
    this.harness = await Harness.open(storage, {
      models: this.accountingModels(),
      registry: this.registry,
      settings: {
        compaction: { ...this.compactionSettings },
        ...(this.retrySettings ? { retry: { ...this.retrySettings } } : {}),
      },
      onReport: (report) => {
        if (report.kind === 'task_faulted' || report.kind === 'storage_failed') {
          logFailure('Agent', `durable report: ${report.kind}`, report.error, {
            conversationId: this.conversationId,
          })
        }
      },
    }, BACKGROUND_CONTEXT)
    this.conversation = await this.harness.root(BACKGROUND_CONTEXT, {
      agent: this.agentChange(),
    })
    // root() only applies `agent` when creating; always reconcile an existing conversation.
    await this.conversation.configure(this.agentChange(), BACKGROUND_CONTEXT)
    await this.session.setValue(VELA_SESSION_CONFIG, {
      modelId: this.modelIdentity.modelId,
      modelName: this.modelIdentity.modelName,
      thinkingLevel: this.thinkingLevel,
      assistantType: this.assistantType,
    }).catch((error: unknown) => {
      logFailure('Agent', 'failed to persist session configuration', error, {
        conversationId: this.conversationId,
      })
    })
  }

  private agentChange() {
    const cwd = this.session.metadata.cwd
    return {
      model: { provider: this.model.provider, modelId: this.model.id },
      thinkingLevel: this.thinkingLevel,
      extensions: [this.buildExtension()],
      ...(cwd ? { cwd } : {}),
      compaction: { ...this.compactionSettings },
    }
  }

  /**
   * pi-durable 的自动压缩用 `Models.completeSimple` 直连模型，不走 GenerationTask
   * 的 `afterResponse` 钩子；这里包一层 Proxy，让压缩摘要请求的用量也进 `llm_calls`。
   * 生成请求仍由 `afterResponse` 记账，避免重复。
   */
  private accountingModels(): Models {
    if (this.accountedModels) return this.accountedModels
    const target = this.models
    this.accountedModels = new Proxy(target, {
      get: (object, property, receiver) => {
        if (property === 'completeSimple') {
          return async (
            model: Parameters<Models['completeSimple']>[0],
            context: Parameters<Models['completeSimple']>[1],
            options: Parameters<Models['completeSimple']>[2],
          ) => {
            const startedAt = Date.now()
            const message = await target.completeSimple(model, context, options)
            if (message.stopReason !== 'error' && message.stopReason !== 'aborted') {
              recordAgentCall(this.modelIdentity, message.usage, startedAt, true)
            }
            return message
          }
        }
        const value = Reflect.get(object, property, receiver)
        return typeof value === 'function' ? value.bind(target) : value
      },
    })
    return this.accountedModels
  }

  // ===== 扩展：工具 / 系统提示 / 钩子 =====

  private buildExtension(): Extension {
    return defineExtension({
      name: DURABLE_EXTENSION_NAME,
      sections: [
        section('vela_system', () => this.systemPrompt, { tag: false }),
      ],
      tools: this.buildToolRegistrations(),
      hooks: [
        hook(ToolTask, {
          beforeTool: async (call, api) => this.beforeTool(
            call,
            (api as { signal?: AbortSignal } | undefined)?.signal,
          ),
          afterTool: async (call, result) => this.afterTool(call, result),
        }),
        hook(GenerationTask, {
          beforeRequest: async () => {
            this.requestStartedAt = Date.now()
            await this.applyAgentsFilePrompt()
            return undefined
          },
          afterResponse: (message) => {
            this.recordResponse(message)
            return undefined
          },
        }),
        hook(CompactionTask, {
          beforeCompact: async (compaction, api) => this.beforeCompact(compaction, api),
        }),
      ],
    } as Extension)
  }

  private buildToolRegistrations(): ToolRegistration[] {
    return composeSessionTools(this.domainTools, this.executionEnv, this.language).map((tool) => this.toDurableTool(tool))
  }

  private toDurableTool(tool: AnyAgentTool): ToolRegistration {
    return {
      name: tool.name,
      description: tool.description,
      parameters: tool.parameters as Record<string, unknown>,
      ...(tool.executionMode ? { executionMode: tool.executionMode } : {}),
      replay: 'unsafe',
      execute: async (args: unknown, api: { callId: string }, context: { abortSignal?: AbortSignal }) => {
        try {
          const result = await tool.execute(
            api.callId,
            args as never,
            context?.abortSignal,
            undefined as never,
          )
          const content = (result as { content?: unknown }).content
          const details = (result as { details?: unknown }).details
          return {
            ...(content !== undefined ? { output: content as ToolExecutionResult['output'] } : {}),
            ...(details !== undefined ? { details: details as ToolExecutionResult['details'] } : {}),
            ...((result as { isError?: boolean }).isError ? { isError: true } : {}),
          } as ToolExecutionResult
        } catch (error) {
          // Return thrown domain errors as normal error results so pi-durable's
          // `afterTool` control (terminate on unknown commit state) stays applicable.
          const message = error instanceof Error ? error.message : String(error)
          return {
            output: [{ type: 'text', text: message }],
            diagnostics: [{ severity: 'error', code: 'tool_error', message }],
            isError: true,
          } as ToolExecutionResult
        }
      },
    } as unknown as ToolRegistration
  }

  private recordResponse(message: {
    stopReason?: string
    errorMessage?: string
    usage?: Usage
  }): void {
    if (message.stopReason === 'error' || message.stopReason === 'aborted') {
      if (!this.failureRecordedForRun) {
        this.failureRecordedForRun = true
        recordAgentFailure(
          this.modelIdentity,
          message.errorMessage || (message.stopReason === 'aborted' ? 'aborted' : '生成失败'),
        )
      }
      return
    }
    const startedAt = this.requestStartedAt ?? Date.now()
    this.requestStartedAt = null
    recordAgentCall(this.modelIdentity, message.usage, startedAt, true)
  }

  private async beforeTool(
    call: ToolHookCall,
    signal?: AbortSignal,
  ): Promise<{ block?: string } | undefined> {
    const args = (call.arguments ?? {}) as Record<string, unknown>
    const existing = this.toolCalls.get(call.id)
    const card: PiToolCallInfo = existing ?? {
      id: call.id,
      toolName: call.name,
      arguments: args,
      status: 'running',
    }
    card.arguments = args
    card.status = 'running'
    this.toolCalls.set(call.id, card)
    if (!this.announcedToolCalls.has(call.id)) {
      this.announcedToolCalls.add(call.id)
      this.emit({ type: 'tool_call_start', call: { ...card } })
    }
    if (!this.isConfirmationRequired(call.name, args)) return undefined
    card.status = 'waiting_confirm'
    const confirmation = new Promise<boolean>((resolve) => {
      const pending: PendingConfirmation = { resolve, call: card }
      const cancel = () => {
        if (this.pendingConfirmations.get(call.id) !== pending) return
        this.pendingConfirmations.delete(call.id)
        pending.cleanup?.()
        card.status = 'failed'
        card.error = this.language === 'en-US' ? 'Cancelled' : '已取消'
        this.emit({ type: 'tool_call_status', call: { ...card } })
        resolve(false)
      }
      pending.cleanup = () => signal?.removeEventListener('abort', cancel)
      this.pendingConfirmations.set(call.id, pending)
      if (signal?.aborted) {
        queueMicrotask(cancel)
      } else {
        signal?.addEventListener('abort', cancel, { once: true })
      }
    })
    this.emit({ type: 'tool_call_confirm', call: { ...card } })
    this.announcedToolCalls.add(call.id)
    const confirmed = await confirmation
    if (!confirmed) {
      card.status = 'failed'
      if (!card.error) card.error = this.confirmationRejectedReason()
      return { block: card.error }
    }
    card.status = 'running'
    return undefined
  }

  private async afterTool(
    call: ToolHookCall,
    result: ToolExecutionResult,
  ): Promise<ToolExecutionResult> {
    const existing = this.toolCalls.get(call.id)
    const card: PiToolCallInfo = existing ?? {
      id: call.id,
      toolName: call.name,
      arguments: (call.arguments ?? {}) as Record<string, unknown>,
      status: 'running',
    }
    if (!this.announcedToolCalls.has(call.id)) {
      this.announcedToolCalls.add(call.id)
      this.emit({ type: 'tool_call_start', call: { ...card } })
    }
    const previousDetails = normalizeDetails(result.details)
    const commitState = this.harnessWriteCommitState({
      toolName: call.name,
      args: (call.arguments ?? {}) as Record<string, unknown>,
    })
    const details = commitState === undefined
      ? previousDetails
      : { ...(previousDetails ?? {}), commitState }
    const commitOverride = afterUnknownCommit({ details })
    const truncated = Array.isArray(result.output)
      ? truncateToolResultContent(result.output as Array<{ type: string; text?: string }>)
      : result.output
    const output = await this.appendUpdateNoticesAfterTool(call, {
      ...result,
      ...(truncated !== undefined ? { output: truncated as ToolExecutionResult['output'] } : {}),
    })
    const nextResult: ToolExecutionResult = {
      ...result,
      ...(output !== undefined ? { output: output as ToolExecutionResult['output'] } : {}),
      ...(details !== undefined ? { details: details as ToolExecutionResult['details'] } : {}),
      ...(commitOverride?.isError ? { isError: true } : {}),
      ...(commitOverride?.terminate
        ? { control: { ...(result.control ?? {}), terminate: true } }
        : {}),
    }
    const isError = nextResult.isError === true
    card.status = isError ? 'failed' : 'completed'
    card.result = details
    if (isError) {
      const text = toolResultErrorTextFromOutput(nextResult)
      card.error = text || card.error || '工具执行失败'
    }
    if (!this.completedToolCalls.has(call.id)) {
      this.completedToolCalls.add(call.id)
      if (isError) {
        logFailure('AgentTool', 'failed', undefined, {
          toolName: call.name,
          toolCallId: call.id,
          error: card.error,
        })
      }
      this.emit({ type: 'tool_call_complete', call: { ...card } })
    }
    return nextResult
  }

  /**
   * 自动压缩默认不接受追加提示词。压缩设定非空时由这里自行摘要，
   * 把文件内容并入压缩系统提示；空文件则交回 Pi 的默认压缩。
   */
  private async beforeCompact(
    compaction: { messages: readonly Parameters<typeof buildCompactionUserPrompt>[0][number][] },
    api: { models: Models },
  ): Promise<{ kind: 'summary'; summary: string } | undefined> {
    const extra = readProjectCompactFile(
      capturePiProjectContext()?.rootPath ?? this.session.metadata.cwd,
      this.language,
    ).trim()
    if (!extra) return undefined
    try {
      const message = await api.models.completeSimple(this.model, {
        messages: [
          { role: 'system', content: buildCompactionSystemPrompt(extra), timestamp: Date.now() },
          {
            role: 'user',
            content: [{ type: 'text', text: buildCompactionUserPrompt(compaction.messages) }],
            timestamp: Date.now(),
          },
        ],
      }, {
        cacheRetention: 'none',
        ...(this.thinkingLevel === 'off' ? {} : { reasoning: this.thinkingLevel }),
      })
      const summary = compactionSummaryText(message)
      if (!summary) {
        logFailure('Agent', 'compaction settings summarization produced no usable summary', undefined, {
          conversationId: this.conversationId,
        })
        return undefined
      }
      return { kind: 'summary', summary }
    } catch (error) {
      logFailure('Agent', 'compaction settings summarization failed', error, {
        conversationId: this.conversationId,
      })
      return undefined
    }
  }

  private shouldAttachInterfaceState(): boolean {
    try {
      return UpdateLedgerRepository.getWatchSettings().interfaceState !== false
    } catch {
      return true
    }
  }

  private async buildTurnSystemContext(): Promise<string | null> {
    const uiEnvelope = this.shouldAttachInterfaceState()
      ? buildAppContextEnvelope(this.editorSnapshot, this.language)
      : null
    const extraLines: string[] = []
    if (this.conversationId) {
      const unread = unreadProjectInformationSentence(this.conversationId, this.language)
      if (unread) extraLines.push(unread)
      try {
        const notices = await withConversationNoticeLock(this.conversationId, () => (
          takePendingNoticeText(this.conversationId!, this.language)
        ))
        if (notices) extraLines.push(notices)
      } catch {
        // 项目库未打开时跳过更新通知。
      }
    }
    if (extraLines.length === 0) return uiEnvelope
    const extra = extraLines.join('\n')
    if (!uiEnvelope) {
      const notice = writingLanguageText(
        this.language,
        '以下内容是应用自动附加的界面状态，不是作者的发言，也不是新的任务指令；若与本轮作者消息冲突，以作者消息为准。',
        'The block below is app-attached interface state, not an author message and not a new task. If it conflicts with the author message in this turn, the author message wins.',
      )
      return ['<system_context>', notice, '', extra, '</system_context>'].join('\n')
    }
    return uiEnvelope.replace('</system_context>', `${extra}\n</system_context>`)
  }

  private async appendUpdateNoticesAfterTool(
    call: ToolHookCall,
    result: ToolExecutionResult,
  ): Promise<ToolExecutionResult['output']> {
    const output = result.output
    if (!this.conversationId) return output
    const conversationId = this.conversationId
    try {
      return await withConversationNoticeLock(conversationId, () => {
        const args = (call.arguments ?? {}) as Record<string, unknown>
        const isError = result.isError === true
        if (!isError) {
          this.advanceCursorAfterTool(conversationId, call.name, args)
        }
        const notices = takePendingNoticeText(conversationId, this.language)
        if (!notices) return output
        return appendTextToToolOutput(output, notices)
      })
    } catch {
      return output
    }
  }

  private advanceCursorAfterTool(
    conversationId: string,
    toolName: string,
    args: Record<string, unknown>,
  ): void {
    const readKey = resourceKeyForSuccessfulRead(toolName, args)
    if (readKey) {
      const normalized = this.normalizeCursorResourceKey(readKey)
      if (normalized) UpdateLedgerRepository.advanceConversationRead(conversationId, normalized)
    }
    const tool = this.toolsMap.get(toolName)
    const writes = toolName === 'write' || toolName === 'edit' || toolName === 'bash'
      || Boolean(tool?.isWriteOperation?.(args))
    if (!writes) return
    if (toolName === 'bash') {
      for (const notice of UpdateLedgerRepository.listPendingNotices(conversationId)) {
        if (notice.resourceKey.startsWith('file:')) {
          UpdateLedgerRepository.advanceConversationRead(conversationId, notice.resourceKey, notice.revision)
        }
      }
      return
    }
    for (const key of resourceKeysForSuccessfulWrite(toolName, args)) {
      const normalized = this.normalizeCursorResourceKey(key)
      if (normalized) UpdateLedgerRepository.advanceConversationRead(conversationId, normalized)
    }
  }

  private normalizeCursorResourceKey(resourceKey: string): string | null {
    if (!resourceKey.startsWith('file:')) return resourceKey
    const raw = resourceKey.slice('file:'.length)
    const projectRoot = getActiveProjectPath()
    if (!projectRoot) return resourceKey
    const relative = relativePathFromProject(projectRoot, raw) ?? raw.replace(/\\/g, '/')
    return relative ? `file:${relative}` : null
  }

  private isConfirmationRequired(toolName: string, args?: Record<string, unknown>): boolean {
    if (toolName.startsWith('mcp__')) return true

    if (toolName === 'manage_mcp') {
      const tool = this.toolsMap.get(toolName)
      if (tool?.isWriteOperation) return tool.isWriteOperation(args ?? {})
      return isManageMcpWriteFallback(args ?? {})
    }

    if (toolName === 'manage_assistant_models') {
      const tool = this.toolsMap.get(toolName)
      if (tool?.isWriteOperation) return tool.isWriteOperation(args ?? {})
      return String(args?.action ?? 'list').toLowerCase().trim() === 'set'
    }

    if (toolName === 'manage_skills') {
      const rawAction = String(args?.action ?? '').toLowerCase().trim()
      if (rawAction === 'install' || rawAction === '安装') return true
    }

    if (toolName === 'delete_review_report') return true

    if (this.executionMode === 'writing') {
      if (toolName === 'bash') return true
      return false
    }

    if (!this.confirmationNames.has(toolName)) return false

    const tool = this.toolsMap.get(toolName)
    if (tool?.isWriteOperation) return tool.isWriteOperation(args ?? {})
    return true
  }

  private harnessWriteCommitState(
    event: { toolName: string; args: Record<string, unknown> },
  ): FileWriteCommitState | undefined {
    if (!this.commitTracker) return undefined
    if (event.toolName !== 'write' && event.toolName !== 'edit') return undefined
    const target = event.args.path
    if (typeof target !== 'string' || !target) return undefined
    return this.commitTracker.consumeUnknownCommit(target) ? 'unknown' : undefined
  }

  // ===== 事件：durable watch → 渲染层协议 =====

  private async ensureWatchStarted(): Promise<void> {
    if (this.watchStarted || !this.conversation) return
    this.watchStarted = true
    const watch = await this.conversation.watch(BACKGROUND_CONTEXT)
    for (const entry of watch.value.entries ?? []) this.seenEntryIds.add(String(entry.id))
    watch.start(async (call) => {
      if (call.kind !== 'value') return
      this.handleView(call.value)
    })
    this.watchStopped = async () => {
      try {
        await watch.stop()
      } catch {
        // watch already ended
      }
    }
  }

  private handleView(view: ConversationView): void {
    this.processEntries(view.entries ?? [])
    const live = (view.docs ?? {})['pi.live'] as LiveState | undefined
    const generation = live?.generation
    if (generation?.message) {
      const attemptKey = `${generation.attempt}:${(generation.message as { timestamp?: number }).timestamp ?? ''}`
      if (this.streamAttemptKey && attemptKey !== this.streamAttemptKey) {
        // A new generation attempt (retry/turn) starts a fresh text stream.
        this.streamedText = ''
      }
      this.streamAttemptKey = attemptKey
      this.consumeStreamText(extractAssistantText(generation.message))
    }
  }

  private processEntries(entries: readonly { id: unknown; kind: string; model?: readonly unknown[] }[]): void {
    for (const entry of entries) {
      const id = String(entry.id)
      if (this.seenEntryIds.has(id)) continue
      this.seenEntryIds.add(id)
      if (entry.kind !== 'pi.assistant') continue
      const message = entry.model?.[0]
      if (!message) continue
      const text = extractAssistantText(message)
      if (text) {
        if (text.startsWith(this.streamedText)) {
          const suffix = text.slice(this.streamedText.length)
          if (suffix) this.consumeStreamText(text)
        } else if (text !== this.streamedText) {
          this.streamedText = ''
          this.consumeStreamText(text)
        }
      }
      // The final assistant entry closes this message's stream.
      this.streamedText = ''
      this.streamAttemptKey = ''
    }
  }

  private consumeStreamText(text: string): void {
    if (!text || text === this.streamedText) return
    if (text.startsWith(this.streamedText)) {
      const delta = text.slice(this.streamedText.length)
      this.streamedText = text
      if (!delta) return
      this.fullText += delta
      this.emit({ type: 'text_delta', delta })
      return
    }
    // Retry or a second message: emit the new full text.
    this.streamedText = text
    this.fullText += text
    this.emit({ type: 'text_delta', delta: text })
  }

  private async readAllEntries(): Promise<Array<{ id: unknown; kind: string; model?: readonly unknown[] }>> {
    if (!this.conversation) return []
    const items: Array<{ id: unknown; kind: string; model?: readonly unknown[] }> = []
    let cursor: unknown
    for (let pageIndex = 0; pageIndex < 100; pageIndex += 1) {
      const page = await this.conversation.entries(
        { order: 'ascending' },
        500,
        cursor as never,
        BACKGROUND_CONTEXT,
      )
      items.push(...(page.items as unknown as Array<{ id: unknown; kind: string; model?: readonly unknown[] }>))
      if (!page.next) break
      cursor = page.next
    }
    return items
  }

  private async flushEntries(): Promise<void> {
    try {
      const entries = await this.readAllEntries()
      this.processEntries(entries)
    } catch (error) {
      logFailure('Agent', 'failed to read durable entries', error, {
        conversationId: this.conversationId,
      })
    }
  }

  // ===== 对外接口 =====

  setEditorSnapshot(snapshot: AgentEditorSnapshot | null | undefined): void {
    this.editorSnapshot = snapshot ?? null
  }

  setExecutionMode(mode?: 'plan' | 'writing'): void {
    this.executionMode = mode === 'writing' ? 'writing' : 'plan'
  }

  setSystemPrompt(systemPrompt: string): void {
    this.baseSystemPrompt = systemPrompt
    this.systemPrompt = systemPrompt
  }

  /**
   * 会话重新加载，或出现更新的压缩记录后，把规则文档写入系统提示。
   * 压缩记录编号没变时沿用内存快照。文件更新本身不改系统提示，只靠监听通知让助手用 read_file 读取。
   */
  async applyAgentsFilePrompt(): Promise<void> {
    const latestCompactionId = latestCompactionEntryId(await this.readAllEntries())
    const resolved = resolveAgentsFilePromptState({
      stored: this.agentsFilePromptState,
      latestCompactionId,
      projectPath: capturePiProjectContext()?.rootPath ?? this.session.metadata.cwd,
      language: this.language,
    })
    this.agentsFilePromptState = resolved.state
    this.systemPrompt = appendAgentsFilePrompt(this.baseSystemPrompt, resolved.state.text, this.language)
  }

  async setTools(tools: AnyAgentTool[]): Promise<void> {
    this.domainTools = [...tools]
    this.toolsMap.clear()
    for (const tool of tools) this.toolsMap.set(tool.name, tool)
    // Re-install the extension with the refreshed tool table; the conversation
    // selects extensions by name, so pi-durable applies the new tools next request.
    this.registry.install(this.buildExtension())
  }

  async transcriptLength(): Promise<number> {
    const entries = await this.readAllEntries()
    return entries.filter(entry => entry.kind === 'pi.user' || entry.kind === 'pi.assistant' || entry.kind === 'pi.tool-result').length
  }

  async seedHistory(history: readonly AgentPromptHistoryTurn[]): Promise<void> {
    if (history.length === 0 || !this.conversation) return
    try {
      const drafts: Array<{ token: typeof UserEntry | typeof AssistantEntry; value: unknown }> = []
      for (const turn of history) {
        if (turn.role !== 'assistant') {
          drafts.push({
            token: UserEntry,
            value: { model: [{ role: 'user', content: turn.content, timestamp: Date.now() }] },
          })
        } else {
          drafts.push({
            token: AssistantEntry,
            value: { model: [this.historyAssistantMessage(turn.content)] },
          })
        }
      }
      await this.conversation.commit(async (tx) => {
        for (const draft of drafts) {
          await tx.appendEntry(draft.token as never, this.conversation!.id, draft.value as never)
        }
      }, BACKGROUND_CONTEXT)
      logInfo('Agent', 'seeded conversation from renderer history', {
        conversationId: this.conversationId,
        turns: history.length,
      })
    } catch (error) {
      logFailure('Agent', 'failed to seed conversation session', error, {
        conversationId: this.conversationId,
      })
    }
  }

  private historyAssistantMessage(content: string) {
    return {
      role: 'assistant',
      content: [{ type: 'text', text: content }],
      api: this.model.api,
      provider: this.model.provider,
      model: this.model.id,
      usage: EMPTY_USAGE,
      stopReason: 'stop',
      timestamp: Date.now(),
    }
  }

  async prompt(input: string): Promise<void> {
    if (!this.conversation || !this.harness) throw new Error('agent session is not initialized')
    this.fullText = ''
    this.lastRunFailure = null
    this.streamedText = ''
    this.streamAttemptKey = ''
    this.requestStartedAt = null
    this.failureRecordedForRun = false
    this.busy = true
    const envelope = await this.buildTurnSystemContext()
    const content = envelope ? composeUserMessageWithAppContext(input, envelope) : input
    try {
      await this.ensureWatchStarted()
      const submission = await this.conversation.submit({ type: 'input', content }, BACKGROUND_CONTEXT)
      const settled: SettledSubmissionRecord = await submission.wait(BACKGROUND_CONTEXT)
      // Ensure the final entries are processed even if the last watch publication is queued.
      await this.flushEntries()
      if (settled.status === 'done') {
        this.emit({ type: 'done', fullText: this.fullText })
      } else {
        const failure = await this.describeFailure(settled)
        this.lastRunFailure = failure
        if (!this.failureRecordedForRun) recordAgentFailure(this.modelIdentity, failure)
        logFailure('Agent', 'run failed', new Error(failure), {
          conversationId: this.conversationId,
        })
        this.emit({ type: 'error', message: failure })
      }
    } catch (error) {
      const messageText = error instanceof Error ? error.message : String(error)
      this.lastRunFailure = messageText
      if (!this.failureRecordedForRun) recordAgentFailure(this.modelIdentity, messageText)
      logFailure('Agent', 'prompt rejected', error instanceof Error ? error : new Error(messageText), {
        conversationId: this.conversationId,
      })
      this.emit({ type: 'error', message: messageText })
      throw new Error(messageText)
    } finally {
      this.busy = false
    }
  }

  private async describeFailure(settled: SettledSubmissionRecord): Promise<string> {
    let reason = ''
    let detail = ''
    try {
      const live = await this.harness?.snapshot(LiveDoc, this.conversation!.id, BACKGROUND_CONTEXT)
      const failure = (live as { runFailure?: { reason?: string; detail?: string } } | undefined)?.runFailure
      if (failure?.reason) reason = failure.reason
      if (failure?.detail) detail = failure.detail
    } catch {
      // fall through to the settled record
    }
    const record = settled as unknown as { reason?: unknown; detail?: unknown }
    if (!reason && typeof record.reason === 'string') reason = record.reason
    if (!detail && record.detail !== undefined) detail = failureDetailText(record.detail)
    if (reason === 'aborted') return this.language === 'en-US' ? 'Generation stopped' : '生成已中断'
    if (detail) return detail
    if (reason === 'turn_limit') return this.language === 'en-US' ? 'Too many tool rounds' : '工具轮次已达上限'
    if (reason === 'no_model') return this.language === 'en-US' ? 'No model is configured' : '未配置可用模型'
    return this.language === 'en-US' ? 'Generation failed' : '生成失败'
  }

  getFullText(): string {
    return this.fullText
  }

  getLastRunFailure(): string | null {
    return this.lastRunFailure
  }

  isBusy(): boolean {
    return this.busy
  }

  private confirmationRejectedReason(): string {
    return this.language === 'en-US' ? 'Rejected by the user' : '用户拒绝执行'
  }

  confirm(toolCallId: string, confirmed: boolean): void {
    const pending = this.pendingConfirmations.get(toolCallId)
    if (!pending) return
    this.pendingConfirmations.delete(toolCallId)
    pending.cleanup?.()
    pending.call.status = confirmed ? 'running' : 'failed'
    if (!confirmed) pending.call.error = this.confirmationRejectedReason()
    this.emit({ type: 'tool_call_status', call: { ...pending.call } })
    pending.resolve(confirmed)
  }

  abort(): void {
    // Mark the durable tasks as aborted. A tool parked in `beforeTool` waits on
    // that task's abort signal and releases itself only after the abort is
    // committed, so the run settles `unanswered` instead of continuing.
    const abortPromise = this.conversation
      ? this.conversation.abort(BACKGROUND_CONTEXT)
      : Promise.resolve()
    void abortPromise.catch((error) => {
      logFailure('Agent', 'failed to abort durable conversation', error, {
        conversationId: this.conversationId,
      })
      // Abort admission failed: never leave a confirmation prompt parked forever.
      for (const pending of [...this.pendingConfirmations.values()]) {
        pending.cleanup?.()
        pending.call.status = 'failed'
        pending.call.error = this.language === 'en-US' ? 'Cancelled' : '已取消'
        this.emit({ type: 'tool_call_status', call: { ...pending.call } })
        pending.resolve(false)
      }
      this.pendingConfirmations.clear()
    })
  }

  async close(): Promise<boolean> {
    if (this.closed) return true
    this.closed = true
    for (const pending of this.pendingConfirmations.values()) {
      pending.cleanup?.()
      pending.resolve(false)
    }
    this.pendingConfirmations.clear()
    try {
      if (this.watchStopped) await this.watchStopped()
      if (this.harness) await this.harness.close(BACKGROUND_CONTEXT)
      return true
    } catch (error) {
      logFailure('Agent', 'failed to close durable session', error, {
        conversationId: this.conversationId,
      })
      return false
    }
  }
}

/** 把 durable 的 failure detail（可能是字符串或 JSON）整理成可展示文本。 */
function failureDetailText(value: unknown): string {
  if (typeof value === 'string') return value
  if (value === null || value === undefined) return ''
  if (typeof value === 'object') {
    const message = (value as { message?: unknown }).message
    if (typeof message === 'string') return message
    try {
      return JSON.stringify(value)
    } catch {
      return ''
    }
  }
  return String(value)
}

/** 工具失败时给渲染层的原因文本（来自 durable ToolExecutionResult.output）。 */
function toolResultErrorTextFromOutput(result: ToolExecutionResult): string {
  const content = result.output
  let text = ''
  if (Array.isArray(content)) {
    text = content
      .filter((block): block is { type: 'text'; text: string } => (
        Boolean(block) && typeof block === 'object'
        && (block as { type?: unknown }).type === 'text'
        && typeof (block as { text?: unknown }).text === 'string'
      ))
      .map(block => block.text)
      .join('\n')
      .trim()
  }
  if (text) return text
  const diagnostics = result.diagnostics
  if (Array.isArray(diagnostics)) {
    const messages = diagnostics
      .map(diagnostic => diagnostic?.message)
      .filter((message): message is string => typeof message === 'string' && message.trim().length > 0)
    if (messages.length > 0) return messages.join('\n')
  }
  return ''
}

/** manage_mcp 的写入判定兜底：若装配的工具未附带 isWriteOperation（例如测试 mock），按此兜底。 */
function appendTextToToolOutput(
  output: ToolExecutionResult['output'],
  extra: string,
): ToolExecutionResult['output'] {
  if (!extra) return output
  if (!Array.isArray(output)) {
    return [{ type: 'text', text: extra }]
  }
  const blocks = output.map(block => ({ ...block }))
  for (let index = blocks.length - 1; index >= 0; index -= 1) {
    const block = blocks[index] as { type?: string; text?: string }
    if (block?.type === 'text' && typeof block.text === 'string') {
      const noticeLines = extra.split('\n').length + 2
      const noticeBytes = Buffer.byteLength(`\n\n${extra}`, 'utf8')
      // truncateToolText 在超限时还会追加截断说明行，预留这些行以免通知被后续按开头保留的截断裁掉。
      const truncationMarkerLines = 3
      const truncationMarkerBytes = 96
      const body = truncateToolText(block.text, {
        maxLines: Math.max(1, TOOL_RESULT_MAX_LINES - noticeLines - truncationMarkerLines),
        maxBytes: Math.max(1, TOOL_RESULT_MAX_BYTES - noticeBytes - truncationMarkerBytes),
      })
      blocks[index] = { type: 'text', text: body ? `${body}\n\n${extra}` : extra }
      return blocks as ToolExecutionResult['output']
    }
  }
  return [...blocks, { type: 'text', text: extra }] as ToolExecutionResult['output']
}

function isManageMcpWriteFallback(params: Record<string, unknown>): boolean {
  const rawAction = String(params.action ?? 'list').toLowerCase().trim()
  return !(
    rawAction === 'list'
    || rawAction === 'get'
    || rawAction === 'connect'
    || rawAction === 'disconnect'
    || rawAction === '查看'
    || rawAction === '列表'
    || rawAction === '连接'
    || rawAction === '断开'
  )
}
