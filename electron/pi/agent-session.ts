import {
  Agent,
  type AgentEvent,
  type AgentMessage,
  type AgentTool,
  type AfterToolCallContext,
  type AfterToolCallResult,
  type BeforeToolCallContext,
  type BeforeToolCallResult,
} from '@earendil-works/pi-agent-core'
import type { Models, Usage } from '@earendil-works/pi-ai'

import { recordAgentCall, recordAgentFailure } from './llm-call-accounting'
import { afterUnknownCommit } from './commit-state'
import { truncateToolResultContent } from './tool-result'
import {
  toHarnessTool,
  type AnyAgentTool,
  type AnyHarnessTool,
} from './tool-types'
import { buildExecutionTools } from './execution-tools'
import { ConfinedExecutionEnv } from './confined-execution-env'
import type { ExecutionEnv } from './execution-env'
import { patchGoogleSamplingPayload } from './pi-stream-options'
import type { ResolvedGenerationParameters } from '../llm/generation-parameter-policy'
import { logFailure, logInfo } from '../../src/shared/fail-log'
import { buildAppContextEnvelope, composeUserMessageWithAppContext } from './agent-l1-context'
import type { AgentEditorSnapshot, PiAgentEvent, PiToolCallInfo } from '../../src/shared/agent-events'
import type { FileWriteCommitState } from '../../src/shared/ipc-channels'
import type { AgentPromptHistoryTurn, AssistantType } from '../../src/shared/agent-conversation-archive'
import { assistantTypeFromConversationId } from '../../src/shared/agent-conversation-archive'
import type { WritingLanguage } from '../../src/shared/writing-language'
import type { AssistantThinkingLevel } from '../../src/shared/agent-runtime'
import type { PiModelRuntime } from './pi-models'
import type { PiSession } from './agent-conversation-store'

export type { PiAgentEvent } from '../../src/shared/agent-events'

/** 一个会话文件里的唯一 lane；分支/导航能力留给后续产品。 */
export const AGENT_LANE_NAME = 'main'
export const VELA_SESSION_CONFIG = Object.freeze({
  namespace: 'vela',
  key: 'session-config',
  kind: 'value' as const,
})

/** Pi 旧 harness 的默认压缩阈值（Pi 1.10 不再导出常量）。 */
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

const COMPACTION_SUMMARY_PROMPT = [
  'You are compacting a long creative-writing assistant conversation so it can continue in a smaller context.',
  'Summarize the older transcript below. Preserve: the author\'s goals and explicit decisions, current project facts, completed tool actions and their results, unresolved tasks, and any open questions.',
  'Do not invent facts. Do not call tools. Reply with a concise structured summary only.',
].join('\n')

function usageTokens(usage: Usage | undefined): number {
  if (!usage) return 0
  return usage.totalTokens || usage.input + usage.output + usage.cacheRead + usage.cacheWrite
}

function estimateMessageTokens(message: AgentMessage): number {
  try {
    return Math.ceil(JSON.stringify(message).length / 4)
  } catch {
    return 0
  }
}

function serializeTranscript(messages: readonly AgentMessage[]): string {
  const textOf = (content: unknown): string => {
    if (typeof content === 'string') return content
    if (!Array.isArray(content)) return ''
    return content.map((block) => {
      if (!block || typeof block !== 'object') return ''
      const record = block as { type?: string; text?: string; name?: string; arguments?: unknown }
      if (record.type === 'text') return record.text ?? ''
      if (record.type === 'toolCall') {
        return `[tool call: ${record.name ?? 'unknown'} ${JSON.stringify(record.arguments ?? {})}]`
      }
      return ''
    }).join('\n')
  }
  return messages.map((message) => {
    if (message.role === 'assistant') {
      return `Assistant:\n${textOf(message.content)}`.trim()
    }
    if (message.role === 'toolResult') {
      const name = (message as { toolName?: string }).toolName ?? 'tool'
      return `Tool result (${name}):\n${textOf(message.content)}`.trim()
    }
    return `User:\n${textOf(message.content)}`.trim()
  }).join('\n\n')
}

/**
 * 一个会话的完整工具表 = 领域工具 + 应用自有的执行工具。
 */
function composeSessionTools(
  domainTools: readonly AnyAgentTool[],
  executionEnv: ExecutionEnv | null,
): AnyHarnessTool[] {
  return [
    ...domainTools.map(toHarnessTool),
    ...(executionEnv ? buildExecutionTools(executionEnv) : []),
  ]
}

export interface AgentSessionOptions {
  /** 这次会话的 pi-ai 运行时；Agent 直接用它发请求。 */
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
  /** 应用自有的持久会话（JSONL / 内存）。 */
  session: PiSession
  conversationId?: string
  /** Pi 的压缩阈值；默认与旧 harness 一致。 */
  compactionSettings?: AgentCompactionSettings
  /**
   * 这次会话解析出的采样参数。OpenAI 兼容适配器走 `model.samplingParams`，
   * Gemini 走 `onPayload` 补请求体。
   */
  sampling?: ResolvedGenerationParameters
  /** 思考等级；缺省 `off`，即 Pi 的默认行为。 */
  thinkingLevel?: AssistantThinkingLevel
  /** 助手类型：通用写作助手（general）、架构助手（architect）或章节细纲助手（blueprint）。 */
  assistantType?: AssistantType
  /**
   * 产品侧的思考预算补丁是否生效。用户在输入框里显式选了思考等级时为
   * false——那个等级由 Agent 直接下发，不该被预算覆盖。
   */
  applySamplingThinking?: boolean
}

interface PendingConfirmation {
  resolve: (confirmed: boolean) => void
  call: PiToolCallInfo
}

/**
 * 一个长期存活的 Pi Agent 会话（主进程）。
 *
 * Pi 1.10 只保留 `Agent`（循环、工具执行、事件与钩子）；本层负责：
 * 1. 持久会话（由 `PiSession` 持有），每轮把新的非 system 消息落盘；
 * 2. 把 Agent 事件流翻译成渲染层的 `PiAgentEvent` 协议；
 * 3. 本应用的领域语义——L1 界面快照随作者消息落盘（展示时再剥离）、
 *    写工具确认往返、工具结果截断与「未知提交态不重试」。
 */
export class AgentSession {
  private readonly agent: Agent
  private readonly models: Models
  private readonly compactionSettings: AgentCompactionSettings
  /** 已被压缩的旧消息摘要；每次请求附加在系统提示之后，不写回完整存档。 */
  private compactionSummary: string | null = null
  private readonly emit: (event: PiAgentEvent) => void
  private readonly language: WritingLanguage
  private readonly conversationId: string | null
  private readonly confirmationNames: ReadonlySet<string>
  private readonly modelIdentity: { modelId: string; modelName: string }
  /** 用户显式选了思考等级时为 false，避免预算补丁把它盖掉。 */
  private readonly applySamplingThinking: boolean
  /** 只为旧存档播种时补全 `AssistantMessage` 的元数据。 */
  private readonly model: PiModelRuntime['model']
  private readonly session: PiSession
  private readonly thinkingLevel: AssistantThinkingLevel
  private readonly assistantType: AssistantType
  /** 执行工具的提交态记录；没有执行环境时为 null。 */
  private readonly commitTracker: ConfinedExecutionEnv | null
  /** 挂执行工具的执行环境；`setTools` 每轮要把它补回来。 */
  private readonly executionEnv: ExecutionEnv | null
  private readonly unsubscribes: Array<() => void> = []

  private domainTools: AnyAgentTool[]
  private editorSnapshot: AgentEditorSnapshot | null = null
  /** 最近一次模型请求的开始时间，用于 `llm_calls` 的耗时统计。 */
  private requestStartedAt: number | null = null
  private systemPrompt: string
  private readonly pendingConfirmations = new Map<string, PendingConfirmation>()
  /** 工具卡状态：确认与结束事件都要回填同一张卡。 */
  private readonly toolCalls = new Map<string, PiToolCallInfo>()
  /** `tool_execution_start` 已经替确认流程发过卡片的调用，避免重复发。 */
  private readonly announcedToolCalls = new Set<string>()
  /** 当前这一轮累积的可见文本；工具回合之间的正文按顺序拼接。 */
  private fullText = ''
  /** 执行模式：'plan'（审查计划）| 'writing'（全自动写作） */
  private executionMode: 'plan' | 'writing' = 'plan'
  /** 当前装配的工具映射表；确认判定直接查询工具的自声明逻辑。 */
  private readonly toolsMap = new Map<string, AnyAgentTool>()
  /** 有一轮生成在跑；`close()` 之外的并发操作靠它判断。 */
  private busy = false
  private closed = false
  /** 已经写入会话存档的消息对象（用于去重，不依赖数组下标）。 */
  private readonly persistedMessages = new WeakSet<object>()
  /** 已经写入会话存档的非 system 消息数量。 */
  private persistedMessageCount = 0
  /** 本轮运行是否已经以失败/中断收尾（由 message_end 判定，agent_end 不再发 done）。 */
  private runFailed = false
  /** 本轮失败的错误文本，`agent_end` 时用于记录一次失败调用。 */
  private runFailureMessage: string | null = null

  private constructor(options: AgentSessionOptions, historyMessages: AgentMessage[]) {
    this.models = options.models
    this.compactionSettings = options.compactionSettings ?? DEFAULT_COMPACTION_SETTINGS
    this.emit = options.emit
    this.language = options.language
    this.conversationId = options.conversationId ?? null
    this.confirmationNames = options.confirmationToolNames ?? new Set<string>()
    this.systemPrompt = options.systemPrompt
    this.modelIdentity = options.modelIdentity
    this.model = options.model
    this.session = options.session
    this.thinkingLevel = options.thinkingLevel ?? 'off'
    this.assistantType = options.assistantType ?? (
      options.conversationId
        ? assistantTypeFromConversationId(options.conversationId)
        : 'general'
    )
    this.applySamplingThinking = options.applySamplingThinking ?? true
    this.executionEnv = options.executionEnv ?? null
    this.commitTracker = options.executionEnv instanceof ConfinedExecutionEnv
      ? options.executionEnv
      : null
    this.domainTools = [...options.tools]
    for (const tool of options.tools) {
      this.toolsMap.set(tool.name, tool)
    }
    this.persistedMessageCount = historyMessages.length
    for (const message of historyMessages) this.persistedMessages.add(message)

    const tools = composeSessionTools(this.domainTools, this.executionEnv)
    const sampling = options.sampling ?? null
    this.agent = new Agent({
      initialState: {
        systemPrompt: this.systemPrompt,
        model: options.model,
        thinkingLevel: this.thinkingLevel,
        tools: tools as unknown as AgentTool[],
        messages: historyMessages,
      },
      streamFn: options.models.streamSimple.bind(options.models),
      // 系统提示词每轮由上层重建（L0 事实、技能目录会变）；不重写会话存档，
      // 只在每次请求前替换前导 system 消息的正文，同时保留它的工具声明字段。
      transformContext: async (messages) => this.transformContext(messages),
      onPayload: sampling && options.model.api === 'google-generative-ai'
        ? (payload: unknown) => patchGoogleSamplingPayload(payload, sampling, {
            applyThinking: this.applySamplingThinking,
          })
        : undefined,
      beforeToolCall: async (context) => this.beforeToolCall(context),
      afterToolCall: async (context) => this.afterToolCall(context),
      prepareRequest: () => {
        this.requestStartedAt = Date.now()
        return undefined
      },
      // 读工具并行；写工具与 MCP 由各自 `executionMode: 'sequential'` 钉住。
      toolExecution: 'parallel',
    })
    this.registerEvents()
  }

  /**
   * 打开会话：先从持久存档恢复历史消息，再创建 Pi 1.10 Agent。
   */
  static async create(options: AgentSessionOptions): Promise<AgentSession> {
    const historyMessages = await AgentSession.readStoredMessages(options.session)
    const session = new AgentSession(options, historyMessages)
    await session.persistConfigSnapshot()
    return session
  }

  private static async readStoredMessages(session: PiSession): Promise<AgentMessage[]> {
    try {
      const branch = await session.branch(AGENT_LANE_NAME)
      const entries = branch ? await branch.findEntries({ order: 'oldestFirst' }) : []
      return entries
        .map(entry => entry.message)
        .filter((message): message is AgentMessage => (
          Boolean(message) && typeof message === 'object' && (message as { role?: unknown }).role !== 'system'
        ))
    } catch (error) {
      logFailure('Agent', 'failed to restore session history', error)
      return []
    }
  }

  /**
   * 启动时把当前运行时快照写入会话配置（模型/思考等级/助手类型）。
   * 读取时会优先使用这份权威快照，而不是从旧版 pi.lane.config 猜测。
   */
  private async persistConfigSnapshot(): Promise<void> {
    try {
      await this.session.setValue(VELA_SESSION_CONFIG, {
        modelId: this.modelIdentity.modelId,
        modelName: this.modelIdentity.modelName,
        thinkingLevel: this.thinkingLevel,
        assistantType: this.assistantType,
      })
    } catch (error) {
      logFailure('Agent', 'failed to persist session configuration', error, {
        conversationId: this.conversationId,
      })
    }
  }

  private async transformContext(messages: AgentMessage[]): Promise<AgentMessage[]> {
    if (messages.length === 0 || messages[0].role !== 'system') return messages
    const content = this.compactionSummary
      ? `${this.systemPrompt}\n\n## Earlier conversation summary\n\n${this.compactionSummary}`
      : this.systemPrompt
    return [
      { ...messages[0], content },
      ...messages.slice(1),
    ]
  }

  /**
   * 应用自有的自动压缩（Pi 1.10 的 Agent 不再内置）。
   *
   * 每次发新消息前检查上一次模型请求的上下文用量；越过
   * `contextWindow - reserveTokens` 时，把较早的消息交给模型归纳成摘要，
   * 只保留最近 `keepRecentTokens` 的消息。摘要只在内存上下文中生效，
   * 完整对话仍保留在持久会话里。
   */
  private async maybeCompact(): Promise<void> {
    if (!this.compactionSettings.enabled) return
    const contextWindow = this.model.contextWindow
    if (!contextWindow || contextWindow <= 0) return
    const messages = this.agent.state.messages
    if (messages.length < 4) return
    const lastAssistant = [...messages].reverse().find(message => (
      message.role === 'assistant'
      && message.stopReason !== 'error'
      && message.stopReason !== 'aborted'
      && usageTokens((message as { usage?: Usage }).usage) > 0
    )) as { usage?: Usage } | undefined
    const currentTokens = lastAssistant
      ? usageTokens(lastAssistant.usage)
      : messages.reduce((sum, message) => sum + estimateMessageTokens(message), 0)
    const threshold = contextWindow - this.compactionSettings.reserveTokens
    if (currentTokens < threshold) return

    const keepBudget = Math.max(0, this.compactionSettings.keepRecentTokens)
    let split = messages.length
    let keptTokens = 0
    for (let index = messages.length - 1; index >= 1; index -= 1) {
      const tokens = estimateMessageTokens(messages[index])
      if (keptTokens + tokens > keepBudget && split < messages.length) break
      keptTokens += tokens
      split = index
    }
    // 不把 toolResult 从其前导 toolCall 回合中拆开。
    while (split > 1 && messages[split]?.role === 'toolResult') split -= 1
    const older = messages.slice(1, split)
    const kept = messages.slice(split)
    if (older.length === 0 || kept.length === 0) return

    try {
      const startedAt = Date.now()
      const response = await this.models.completeSimple(this.model, {
        systemPrompt: COMPACTION_SUMMARY_PROMPT,
        messages: [{ role: 'user', content: serializeTranscript(older), timestamp: Date.now() }],
      })
      if (response.stopReason === 'error' || response.stopReason === 'aborted') return
      recordAgentCall(this.modelIdentity, response.usage, startedAt, true)
      const summary = response.content
        .filter((block): block is { type: 'text'; text: string } => block.type === 'text')
        .map(block => block.text)
        .join('\n')
        .trim()
      if (!summary) return
      this.compactionSummary = this.compactionSummary
        ? `${this.compactionSummary}\n\n${summary}`
        : summary
      this.agent.state.messages = [messages[0], ...kept]
      logInfo('Agent', 'compacted conversation context', {
        conversationId: this.conversationId,
        summarizedMessages: older.length,
        keptMessages: kept.length,
      })
    } catch (error) {
      logFailure('Agent', 'conversation compaction failed', error, {
        conversationId: this.conversationId,
      })
    }
  }

  // ===== 钩子：领域语义都挂在这里 =====

  private async beforeToolCall(
    context: BeforeToolCallContext,
  ): Promise<BeforeToolCallResult | undefined> {
    const toolName = context.toolCall.name
    const args = (context.args ?? context.toolCall.arguments ?? {}) as Record<string, unknown>
    const needsConfirm = this.isConfirmationRequired(toolName, args)
    if (!needsConfirm) return undefined
    const confirmed = await this.requestConfirmation(context.toolCall.id, toolName, args)
    if (confirmed) return undefined
    return { block: true, reason: this.confirmationRejectedReason() }
  }

  private async afterToolCall(
    context: AfterToolCallContext,
  ): Promise<AfterToolCallResult | undefined> {
    // 工具结果统一截断；「写入了但提交态未知」时终止本轮，避免自动重写。
    // 应用自有的 write/edit 工具与领域写工具走同一条 ADR 0008 保护。
    const commitState = this.harnessWriteCommitState({
      toolName: context.toolCall.name,
      args: (context.args ?? {}) as Record<string, unknown>,
    })
    const previousDetails = context.result.details
    const details = commitState === undefined
      ? previousDetails
      : {
          ...(previousDetails && typeof previousDetails === 'object' && !Array.isArray(previousDetails)
            ? previousDetails
            : {}),
          commitState,
        }
    const commitOverride = afterUnknownCommit({ details })
    const content = context.result.content
    return {
      content: truncateToolResultContent(content) as AfterToolCallResult['content'],
      ...(commitState === undefined ? {} : { details }),
      ...(commitOverride?.terminate === undefined ? {} : { terminate: commitOverride.terminate }),
      ...(commitOverride?.isError === undefined ? {} : { isError: commitOverride.isError }),
    }
  }

  private isConfirmationRequired(toolName: string, args?: Record<string, unknown>): boolean {
    if (toolName.startsWith('mcp__')) return true

    // MCP 服务器管理：配置增删改无论哪种执行模式都要用户点头；查看与连接/断开自动放行。
    if (toolName === 'manage_mcp') {
      const tool = this.toolsMap.get(toolName)
      if (tool?.isWriteOperation) {
        return tool.isWriteOperation(args ?? {})
      }
      return isManageMcpWriteFallback(args ?? {})
    }

    // 技能安装（联网抓取并写入全局目录）：无论哪种执行模式都必须确认。
    if (toolName === 'manage_skills') {
      const rawAction = String(args?.action ?? '').toLowerCase().trim()
      if (rawAction === 'install' || rawAction === '安装') {
        return true
      }
    }

    // 审稿报告删除不可撤销：无论哪种执行模式都必须用户确认。
    if (toolName === 'delete_review_report') return true

    // 写作模式（writing）：创作类工具全部自动放行，零弹窗直接落盘；操作系统级 bash 命令保留底线确认
    if (this.executionMode === 'writing') {
      if (toolName === 'bash') return true
      return false
    }

    // 计划模式（plan）：不在确认名单内的工具自动放行
    if (!this.confirmationNames.has(toolName)) return false

    // 工具自声明的写入判定（单一真实事实源）：只读操作自动放行，写操作要求确认
    const tool = this.toolsMap.get(toolName)
    if (tool?.isWriteOperation) {
      return tool.isWriteOperation(args ?? {})
    }

    // 未自声明的写工具（如 write / edit / bash / open_editor）按名单默认要求确认
    return true
  }

  /**
   * 执行工具的提交态：只有「写入失败且无法证明没落地」才回报，
   * 成功与普通失败都不额外标注（成功时模型不需要这行噪音）。
   */
  private harnessWriteCommitState(
    event: { toolName: string; args: Record<string, unknown> },
  ): FileWriteCommitState | undefined {
    if (!this.commitTracker) return undefined
    if (event.toolName !== 'write' && event.toolName !== 'edit') return undefined
    const target = event.args.path
    if (typeof target !== 'string' || !target) return undefined
    return this.commitTracker.consumeUnknownCommit(target) ? 'unknown' : undefined
  }

  private requestConfirmation(
    toolCallId: string,
    toolName: string,
    args: Record<string, unknown>,
  ): Promise<boolean> {
    const call = this.toolCalls.get(toolCallId) ?? {
      id: toolCallId,
      toolName,
      arguments: args,
      status: 'running' as const,
    }
    call.status = 'waiting_confirm'
    this.toolCalls.set(toolCallId, call)
    // 新 Agent 在 beforeToolCall 之前已发 tool_execution_start；若卡片还没发则补发。
    if (!this.announcedToolCalls.has(toolCallId)) {
      this.announcedToolCalls.add(toolCallId)
      this.emit({ type: 'tool_call_start', call: { ...call } })
    }
    return new Promise<boolean>((resolve) => {
      this.pendingConfirmations.set(toolCallId, { resolve, call })
      this.emit({ type: 'tool_call_confirm', call: { ...call } })
    })
  }

  // ===== 事件：Agent → 渲染层协议 =====

  private registerEvents(): void {
    this.unsubscribes.push(this.agent.subscribe(async (event: AgentEvent) => {
      switch (event.type) {
        case 'message_update': {
          const update = event.assistantMessageEvent
          if (update.type === 'text_delta') {
            this.fullText += update.delta
            this.emit({ type: 'text_delta', delta: update.delta })
          }
          return
        }
        case 'message_end': {
          const message = event.message
          if (message.role === 'assistant') {
            if (message.stopReason === 'error' || message.stopReason === 'aborted') {
              if (!this.runFailed) {
                this.runFailed = true
                const failure = message.stopReason === 'aborted'
                  ? (this.language === 'en-US' ? 'Generation stopped' : '生成已中断')
                  : (message.errorMessage || '生成失败')
                this.runFailureMessage = message.errorMessage || failure
                this.emit({ type: 'error', message: failure })
              }
            } else {
              const usage = (message as { usage?: Usage }).usage
              if (usage) {
                const startedAt = this.requestStartedAt ?? Date.now()
                this.requestStartedAt = null
                recordAgentCall(this.modelIdentity, usage, startedAt, true)
              }
            }
            if (message.stopReason === 'error') {
              logFailure('Agent', 'stream error event', undefined, {
                conversationId: this.conversationId,
                errorMessage: message.errorMessage,
                stopReason: message.stopReason,
              })
            }
          }
          await this.persistNewMessages()
          return
        }
        case 'tool_execution_start': {
          const args = event.args as Record<string, unknown>
          const call: PiToolCallInfo = {
            id: event.toolCallId,
            toolName: event.toolName,
            arguments: args,
            status: 'running',
          }
          this.toolCalls.set(event.toolCallId, call)
          if (this.announcedToolCalls.has(event.toolCallId)) return
          this.announcedToolCalls.add(event.toolCallId)
          this.emit({ type: 'tool_call_start', call: { ...call } })
          return
        }
        case 'tool_execution_end': {
          const call = this.toolCalls.get(event.toolCallId)
          if (!call) return
          call.status = event.isError ? 'failed' : 'completed'
          call.result = event.result?.details
          if (event.isError) {
            call.error = toolResultErrorText(event.result)
            logFailure('AgentTool', 'failed', undefined, {
              toolName: event.toolName,
              toolCallId: event.toolCallId,
              error: call.error,
            })
          }
          this.emit({ type: 'tool_call_complete', call: { ...call } })
          return
        }
        case 'agent_end': {
          if (this.runFailed) {
            const message = this.runFailureMessage ?? '生成失败'
            recordAgentFailure(this.modelIdentity, message)
            logFailure('Agent', 'run failed', undefined, {
              conversationId: this.conversationId,
              error: message,
            })
            this.runFailed = false
            this.runFailureMessage = null
            return
          }
          this.emit({ type: 'done', fullText: this.fullText })
          return
        }
        default:
          return
      }
    }))
  }

  /** 把 Agent 新产生的非 system 消息依次追加到持久会话。 */
  private async persistNewMessages(): Promise<void> {
    try {
      const pending = this.agent.state.messages.filter(message => (
        message.role !== 'system' && !this.persistedMessages.has(message)
      ))
      for (const message of pending) {
        await this.session.appendMessage(message)
        this.persistedMessages.add(message)
        this.persistedMessageCount += 1
      }
    } catch (error) {
      logFailure('Agent', 'failed to persist agent message', error, {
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

  /** 技能目录与项目事实每轮重建，下一次请求就会拿到新的系统提示词。 */
  setSystemPrompt(systemPrompt: string): void {
    this.systemPrompt = systemPrompt
  }

  async setTools(tools: AnyAgentTool[]): Promise<void> {
    this.domainTools = [...tools]
    this.toolsMap.clear()
    for (const tool of tools) {
      this.toolsMap.set(tool.name, tool)
    }
    // 领域工具每轮重建（技能目录、范围会变），但执行工具必须一起保留。
    this.agent.state.tools = composeSessionTools(this.domainTools, this.executionEnv) as unknown as AgentTool[]
  }

  /** 存档里已有的消息条数；0 表示这是一段全新的会话。 */
  async transcriptLength(): Promise<number> {
    return this.persistedMessageCount
  }

  /**
   * 旧存档（渲染层纯文本历史）灌进空会话：有 Pi 会话文件时以文件为准，
   * 只有文件缺失才走这里。
   */
  async seedHistory(history: readonly AgentPromptHistoryTurn[]): Promise<void> {
    if (history.length === 0) return
    try {
      const messages = history.map(turn => this.historyMessage(turn))
      for (const message of messages) {
        await this.session.appendMessage(message)
      }
      this.agent.state.messages = [...this.agent.state.messages, ...messages]
      for (const message of messages) {
        this.persistedMessages.add(message)
        this.persistedMessageCount += 1
      }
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

  /**
   * 旧存档只有纯文本：助手回合也要补成完整的 `AssistantMessage`，
   * 否则 Pi 的上下文投影会把它当成非法消息。它是历史种子，不参与记账。
   */
  private historyMessage(turn: AgentPromptHistoryTurn): AgentMessage {
    if (turn.role !== 'assistant') {
      return { role: 'user', content: turn.content, timestamp: Date.now() }
    }
    return {
      role: 'assistant',
      content: [{ type: 'text', text: turn.content }],
      api: this.model.api,
      provider: this.model.provider,
      model: this.model.id,
      usage: EMPTY_USAGE,
      stopReason: 'stop',
      timestamp: Date.now(),
    }
  }

  async prompt(input: string): Promise<void> {
    this.fullText = ''
    this.runFailed = false
    this.runFailureMessage = null
    this.busy = true
    // 存档直接保存带 <system_context> 的完整作者消息：同一轮的工具循环与后续回合
    // 都能看到当时的界面状态；侧栏展示时由 extractAuthorMessageText 还原作者原文。
    const envelope = buildAppContextEnvelope(this.editorSnapshot, this.language)
    const content = envelope ? composeUserMessageWithAppContext(input, envelope) : input
    const message: AgentMessage = { role: 'user', content, timestamp: Date.now() }
    try {
      await this.maybeCompact()
      await this.agent.prompt(message)
      await this.persistNewMessages()
    } catch (error) {
      const messageText = error instanceof Error ? error.message : String(error)
      recordAgentFailure(this.modelIdentity, messageText)
      logFailure('Agent', 'prompt rejected', undefined, {
        conversationId: this.conversationId,
        error: messageText,
      })
      this.emit({ type: 'error', message: messageText })
      throw new Error(messageText)
    } finally {
      this.busy = false
    }
  }

  /** 获取当前轮累积生成的完整正文 */
  getFullText(): string {
    return this.fullText
  }

  /** 是否有一轮生成正在进行；换模型/思考等级要重建会话时用它判断能不能安全关掉。 */
  isBusy(): boolean {
    return this.busy || this.agent.state.isStreaming
  }

  /** 拒绝执行的统一措辞（界面与工具结果保持同一句话）。 */
  private confirmationRejectedReason(): string {
    return this.language === 'en-US' ? 'Rejected by the user' : '用户拒绝执行'
  }

  /**
   * Resolve a pending tool confirmation from the renderer.
   *
   * 确认一落定就先把卡片翻到执行态：需要确认的工具，其真实执行由
   * `tool_execution_end` 收尾；少了这次状态推送，渲染层只能等工具真正跑完
   * 才看得到变化。
   */
  confirm(toolCallId: string, confirmed: boolean): void {
    const pending = this.pendingConfirmations.get(toolCallId)
    if (!pending) return
    this.pendingConfirmations.delete(toolCallId)
    pending.call.status = confirmed ? 'running' : 'failed'
    if (!confirmed) pending.call.error = this.confirmationRejectedReason()
    this.emit({ type: 'tool_call_status', call: { ...pending.call } })
    pending.resolve(confirmed)
  }

  abort(): void {
    for (const pending of this.pendingConfirmations.values()) {
      pending.call.status = 'failed'
      pending.call.error = this.language === 'en-US' ? 'Cancelled' : '已取消'
      this.emit({ type: 'tool_call_status', call: { ...pending.call } })
      pending.resolve(false)
    }
    this.pendingConfirmations.clear()
    try {
      this.agent.abort()
    } catch (error) {
      logFailure('Agent', 'failed to abort agent run', error, {
        conversationId: this.conversationId,
      })
    }
  }

  /**
   * 关掉会话：解除订阅并等待当前运行结束（若仍在跑）。成功与否都要让调用方知道。
   */
  async close(): Promise<boolean> {
    if (this.closed) return true
    this.closed = true
    for (const pending of this.pendingConfirmations.values()) pending.resolve(false)
    this.pendingConfirmations.clear()
    for (const unsubscribe of this.unsubscribes) unsubscribe()
    try {
      await this.agent.waitForIdle()
      return true
    } catch (error) {
      logFailure('Agent', 'failed to close agent session', error, {
        conversationId: this.conversationId,
      })
      return false
    }
  }
}

/** 工具失败时给渲染层的原因文本。 */
function toolResultErrorText(result: unknown): string {
  if (!result || typeof result !== 'object') return '工具执行失败'
  const record = result as {
    details?: unknown
    content?: Array<{ type?: string; text?: string }>
  }
  if (typeof record.details === 'string' && record.details.trim()) return record.details
  const text = (record.content ?? [])
    .filter(block => block.type === 'text' && typeof block.text === 'string')
    .map(block => block.text)
    .join('\n')
    .trim()
  return text || '工具执行失败'
}

/** manage_mcp 的写入判定兜底：若装配的工具未附带 isWriteOperation（例如测试 mock），按此兜底。 */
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
