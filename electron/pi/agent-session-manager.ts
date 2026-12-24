import { randomUUID } from 'node:crypto'

import { AgentSession } from './agent-session'
import { BACKGROUND_CONTEXT } from './runtime-context'
import type { ExecutionEnv } from './execution-env'
import { abortAllPiInFlight, registerPiInFlight } from './in-flight'
import { ConversationQueue } from './conversation-queue'
import { createPiModels } from './pi-models'
import { buildToolsForAssistantType, confirmationToolNames, type AssistantDelegateHandler, type DelegatableAssistantType, type ReportToLeadHandler } from './tool-builder'
import type { AgentConversationStore } from './agent-conversation-store'

import type { AgentEditorSnapshot, PiAgentEvent, RendererActionSink } from '../../src/shared/agent-events'
import type { AgentSkillCatalogEntry } from '../../src/shared/agent-skills'
import type { AssistantThinkingLevel } from '../../src/shared/agent-runtime'
import type { AgentTurnRefusalCode } from '../../src/shared/agent-turn-refusal'
import type { AgentPromptHistoryTurn, AssistantType, PersistedAgentConversation } from '../../src/shared/agent-conversation-archive'
import { assistantTypeFromConversationId } from '../../src/shared/agent-conversation-archive'
import { PENDING_LEAD_REPORT_VALUE, parsePendingLeadReport } from './pending-lead-report'
import type { ModelProfile } from '../../src/shared/ipc-channels'
import { writingLanguageText, type WritingLanguage } from '../../src/shared/writing-language'
import { formatReviewFocus, normalizeReviewDimensions, type ReviewDimensionKey } from '../../src/shared/review-dimensions'
import { logFailure, logInfo } from '../../src/shared/fail-log'
import { isProjectDatabaseOpen } from '../database-lifecycle'
import { ReviewRepository } from '../repositories/review-repository'
import { UpdateLedgerRepository } from '../repositories/update-ledger-repository'

/** 会话的运行时身份：换模型、凭据、端点或思考等级都算换运行时，会话要重建。 */
function agentRuntimeKey(profile: ModelProfile, thinkingLevel: AssistantThinkingLevel): string {
  return [
    profile.id,
    profile.provider,
    profile.protocol,
    profile.modelName,
    profile.baseUrl,
    profile.apiKey,
    thinkingLevel,
  ].join('\u0000')
}

/**
 * 我们自己拒绝这一轮时抛的错。
 *
 * 带上原因码，渲染层才能给出一句人能读的话；未知异常的原文不会走到界面上
 * （旧行为是统一显示"生成失败"，这里保持不放宽）。
 */
export class AgentTurnRefusal extends Error {
  constructor(readonly code: AgentTurnRefusalCode, message: string) {
    super(message)
    this.name = 'AgentTurnRefusal'
  }
}

export interface AgentSessionManagerOptions {
  /** Resolve a persisted model profile for a turn (modelId may be undefined). */
  resolveModel: (modelId: string | undefined, assistantType?: AssistantType) => ModelProfile | null
  resolveSystemPrompt: (
    conversationId: string,
    skills?: readonly AgentSkillCatalogEntry[],
    assistantType?: AssistantType,
  ) => string
  resolveLanguage: (conversationId: string) => WritingLanguage
  /** Forward a normalized agent event toward the renderer. */
  emit: (conversationId: string, event: PiAgentEvent) => void
  rendererAction: RendererActionSink
  /** Durable Pi session of the open project; absent means the turn must be refused. */
  resolveConversationStore?: () => AgentConversationStore | null
  /** Pi harness 执行工具的沙箱环境；不返回就不挂这些工具。 */
  resolveToolEnvironment?: () => ExecutionEnv | null
  /** 允许直读正文的技能根（用户级 + 项目级）；不返回就只用目录快照。 */
  resolveSkillRoots?: () => readonly string[]
}

/**
 * Owns one long-lived Pi Agent harness per conversation. The IPC handler
 * delegates prompt/confirm/abort here; sessions stay warm for context-cache
 * reuse and are aborted on book switch.
 */

/** 当前章节最新一份审稿报告 ID；0 表示还没有报告。 */
function latestReviewId(chapterNumber: number): number {
  const summaries = ReviewRepository.listSummaries({ chapterNumber })
  return summaries.reduce((max, summary) => Math.max(max, summary.id), 0)
}

export class AgentSessionManager {
  private readonly sessions = new Map<string, AgentSession>()
  /** 每个会话由哪个 store 提供存档，关会话时要让它忘掉这个已关闭的 session。 */
  private readonly stores = new Map<string, AgentConversationStore | null>()
  /** 会话当前的运行时身份（模型 + 思考等级），用来判断要不要重建。 */
  private readonly runtimeKeys = new Map<string, string>()
  /** 每个会话最近一次收到的技能目录；委派时供子助手复用并按阶段过滤。 */
  private readonly conversationSkills = new Map<string, readonly AgentSkillCatalogEntry[]>()
  /** 每个会话专属的消息与任务接收队列（FIFO 保证顺序执行与忙碌排队缓冲） */
  private readonly queues = new Map<string, ConversationQueue>()
  /** 被委派会话对应的主助手会话；只有对方调用回报工具时才会把消息送回这里。 */
  private readonly delegationParents = new Map<string, string>()

  constructor(private readonly options: AgentSessionManagerOptions) {}

  private getQueue(conversationId: string): ConversationQueue {
    let queue = this.queues.get(conversationId)
    if (!queue) {
      queue = new ConversationQueue()
      this.queues.set(conversationId, queue)
    }
    return queue
  }

  async prompt(
    conversationId: string,
    input: string,
    modelId?: string,
    editorSnapshot?: AgentEditorSnapshot,
    history?: readonly AgentPromptHistoryTurn[],
    skills?: readonly AgentSkillCatalogEntry[],
    thinkingLevel?: AssistantThinkingLevel,
    executionMode?: 'plan' | 'writing',
    assistantType: AssistantType = assistantTypeFromConversationId(conversationId),
  ): Promise<{ success: boolean; error?: string; code?: AgentTurnRefusalCode }> {
    const queue = this.getQueue(conversationId)
    return queue.enqueue(async () => {
      try {
        this.conversationSkills.set(conversationId, skills ?? [])
        const session = await this.getOrCreate(conversationId, modelId, history, skills, thinkingLevel, assistantType)
        const language = this.options.resolveLanguage(conversationId)
        session.setEditorSnapshot(editorSnapshot)
        session.setExecutionMode(executionMode)
        session.setSystemPrompt(this.options.resolveSystemPrompt(conversationId, skills, assistantType))
        await session.applyAgentsFilePrompt()
        const tools = buildToolsForAssistantType(assistantType, language, this.options.rendererAction, {
          skills,
          skillRoots: this.options.resolveSkillRoots?.() ?? [],
          delegateHandler: this.createDelegateHandler(conversationId),
          reportToLeadHandler: this.createReportToLeadHandler(conversationId),
        })
        await session.setTools(tools)
        await session.prompt(input)
        return { success: true }
      } catch (error) {
        logFailure('Agent', 'prompt failed', error, { conversationId, modelId })
        return {
          success: false,
          error: error instanceof Error ? error.message : String(error),
          ...(error instanceof AgentTurnRefusal ? { code: error.code } : {}),
        }
      }
    }, `prompt:${conversationId}`)
  }

  confirm(conversationId: string, toolCallId: string, confirmed: boolean): { success: boolean } {
    const session = this.sessions.get(conversationId)
    if (!session) return { success: false }
    session.confirm(toolCallId, confirmed)
    return { success: true }
  }

  abort(conversationId: string): { success: boolean } {
    this.queues.get(conversationId)?.abortPending('会话已终止生成')
    const session = this.sessions.get(conversationId)
    if (!session) return { success: false }
    session.abort()
    return { success: true }
  }

  async steer(conversationId: string, input: string): Promise<{ success: boolean; error?: string }> {
    const session = this.sessions.get(conversationId)
    if (!session) {
      return { success: false, error: '当前会话还没有开始生成，引导没有插入。' }
    }
    if (!session.isBusy()) {
      return { success: false, error: '当前会话没有正在进行的回合，引导没有插入。' }
    }
    try {
      await session.steer(input)
      return { success: true }
    } catch (error) {
      logFailure('Agent', 'steer failed', error, { conversationId })
      return {
        success: false,
        error: error instanceof Error ? error.message : String(error),
      }
    }
  }

  private createDelegateHandler(parentConversationId: string): AssistantDelegateHandler {
    return (params) => this.delegateTask(params, parentConversationId)
  }

  private createReportToLeadHandler(fromConversationId: string): ReportToLeadHandler {
    return (message) => this.reportToLead(fromConversationId, message)
  }

  /**
   * 向专门领域助手（架构助手、章节蓝图助手、写作助手或审稿助手）委派任务。
   * 任务送进目标助手会话后立即返回，不等待对方跑完。
   * 引入消息排队机制（Mailbox Queue）：
   * - 优先复用目标助手的已有会话；
   * - 若目标助手已有会话处于忙碌状态，任务平滑压入其消息队列排队等待，严禁并发新建碎片会话；
   * - 仅在完全不存在任何历史会话时，才创建初始会话。
   */
  async delegateTask(
    params: {
      target: DelegatableAssistantType
      task: string
      chapter_number?: number
      instructions?: string
      review_dimensions?: readonly ReviewDimensionKey[]
      model_id?: string
      context?: string
    },
    parentConversationId?: string,
  ): Promise<{
    success: boolean
    result?: string
    conversationId?: string
    reviewId?: number
    queued?: boolean
    error?: string
  }> {
    const store = this.options.resolveConversationStore?.() ?? null
    if (!store) {
      return { success: false, error: '打开项目后助手才可用' }
    }

    try {
      // 1. 查找或创建目标助手的会话
      const convs = await store.listConversations()
      const targetConvs = convs.filter(c => c.assistantType === params.target)
      let targetConvId: string

      if (targetConvs.length > 0) {
        // 优先复用目标助手的已有会话（取最近活跃会话）
        targetConvId = targetConvs[0].id
      } else {
        // 仅在目标助手完全不存在任何已有会话时，才创建初始新会话
        const uid = randomUUID().slice(0, 8)
        targetConvId = `${params.target}-${uid}`
        const session = await store.open(targetConvId, { create: true })
        if (session) {
          const shortTitle = params.task.trim().slice(0, 18)
          await session.setName(`[委派] ${shortTitle}`, BACKGROUND_CONTEXT)
        }
      }

      const language = this.options.resolveLanguage(targetConvId)
      const input = this.buildDelegatedTaskInput(params, language)
      if (parentConversationId) {
        this.delegationParents.set(targetConvId, parentConversationId)
        await this.writePendingLeadReport(targetConvId, parentConversationId)
      }
      const queue = this.getQueue(targetConvId)
      const queued = queue.isBusy()
      if (queued) {
        logInfo('Agent', 'target assistant is busy, queuing delegated message in mailbox', {
          target: params.target,
          conversationId: targetConvId,
          pendingTasks: queue.pendingCount,
        })
      }

      // 先通知界面：目标助手已经收到委派。真正执行仍走队列，但不阻塞主助手。
      this.options.emit(targetConvId, {
        type: 'delegated_turn',
        assistantType: params.target,
        userText: input,
        queued,
      })

      void queue.enqueue(async () => {
        await this.runDelegatedTurn(targetConvId, params, parentConversationId, input)
      }, `delegate:${params.target}`).catch((error) => {
        const message = error instanceof Error ? error.message : String(error)
        logFailure('Agent', 'delegated task failed', error, { target: params.target })
        this.options.emit(targetConvId, { type: 'error', message })
      })

      return {
        success: true,
        conversationId: targetConvId,
        queued,
      }
    } catch (error) {
      logFailure('Agent', 'delegated task failed', error, { target: params.target })
      return {
        success: false,
        error: error instanceof Error ? error.message : String(error),
      }
    }
  }

  private buildDelegatedTaskInput(
    params: {
      target: DelegatableAssistantType
      task: string
      chapter_number?: number
      instructions?: string
      review_dimensions?: readonly ReviewDimensionKey[]
      context?: string
    },
    language: WritingLanguage,
  ): string {
    const chapterPart = typeof params.chapter_number === 'number'
      ? writingLanguageText(language, `\n目标章节：第 ${params.chapter_number} 章`, `\nTarget Chapter: Chapter ${params.chapter_number}`)
      : ''
    const instructionText = params.instructions || params.context
    const instructionPart = instructionText
      ? writingLanguageText(language, `\n关注重点与指示：\n${instructionText}`, `\nSpecific Instructions & Focus:\n${instructionText}`)
      : ''
    const reviewDimensions = params.target === 'review'
      ? normalizeReviewDimensions(params.review_dimensions)
      : []
    const focusPart = reviewDimensions.length === 0
      ? ''
      : `\n${formatReviewFocus(reviewDimensions, language)}`

    let targetGuidance = ''
    if (params.target === 'review') {
      targetGuidance = writingLanguageText(
        language,
        `\n【重要交付规约】\n1. 请直接调用专属工具读取权威事实（manage_drafts 读取正文，read_blueprint、read_continuity_facts 核验事实）。\n2. 审查结论必须调用 submit_chapter_review 工具落盘生成审稿报告（系统会自动在主编辑区展开全屏审稿看板，供作者交互勾选与一键修稿）。严禁仅在对话框用纯文本输出审查清单而不落盘！\n3. submit_chapter_review 提交完成后，你的文字回复只需提供极简的定性总结（150字以内），引导作者移步主界面的审稿看板查阅详情与勾选，绝不要在对话框中重复罗列清单。`,
        `\n[Crucial Deliverable Contract]\n1. Directly call your dedicated tools (manage_drafts to read prose, read_blueprint and read_continuity_facts to verify facts).\n2. You MUST call the submit_chapter_review tool to persist the review report (the system automatically opens the interactive review dashboard in the main editor area for checkbox confirmation and revision). NEVER reply only with plain text without calling submit_chapter_review!\n3. After calling submit_chapter_review, your text response should only provide a concise qualitative summary (under 150 words) directing the author to the main review report tab, without duplicating the whole checklist in text.`,
      )
    } else if (params.target === 'blueprint') {
      targetGuidance = writingLanguageText(
        language,
        `\n【重要交付规约】\n1. 请调用 read_blueprint、read_continuity_facts、read_architecture 获取前文事实与设定。\n2. 推演确定的故事大纲必须调用 story_architecture（section: "synopsis"）写入；不要改故事前提或世界观。\n3. 推演确定的细纲必须调用 propose_chapter_blueprint 工具持久化写入项目。\n4. 文字回复保持清晰精炼，侧重场景节拍与冲突设计。`,
        `\n[Crucial Deliverable Contract]\n1. Call read_blueprint, read_continuity_facts, and read_architecture for established facts.\n2. Persist the finalized plot outline with story_architecture (section: "synopsis"); do not change the premise or worldbuilding.\n3. Persist the finalized blueprint using propose_chapter_blueprint.\n4. Keep text response concise and focused on beats and dramatic conflict.`,
      )
    } else if (params.target === 'writer') {
      targetGuidance = writingLanguageText(
        language,
        `\n【重要交付规约】\n1. 动笔前先调用 read_blueprint、read_continuity_facts、read_architecture、manage_characters、read_narrative_threads 与 manage_drafts（action: "read"）了解本章细纲、前文事实、人物近况与现有草稿批注。系统会拒绝基于过期源信息的写入：若收到「写入被拒绝」，请重新读取对应工具后再写。\n2. 撰写或修订的章节正文必须直接调用 manage_drafts（write 或 replace_excerpt，并按需 resolve_annotation）持久化落盘；严禁只在对话框输出大段正文而不落盘。\n3. 若本章剧情导致角色状态变化或伏笔推进，同步使用 manage_characters 或 manage_narrative_threads 更新记录；不要篡改大纲、设定或蓝图。\n4. 落盘后可按需调用 open_editor（target: "draft"）打开草稿，文字回复保持精简概要（不超过 150 字）。\n5. 每章字数是下限：达到项目设定的最少字数即可，可以多写。不要为了贴近某个数字或满足上下浮动百分比而反复改稿。`,
        `\n[Crucial Deliverable Contract]\n1. Before drafting or revising, call read_blueprint, read_continuity_facts, read_architecture, manage_characters, read_narrative_threads, and manage_drafts (action: "read") to inspect the blueprint, prior facts, character states, and active annotations. Writes based on stale sources are refused: when a write is refused, re-read the named tool before retrying.\n2. Persist the drafted or revised prose directly using manage_drafts (write or replace_excerpt, plus resolve_annotation if applicable); never dump long prose only into chat without saving.\n3. If chapter events change character states or advance foreshadowing, update them via manage_characters or manage_narrative_threads without altering outline, worldbuilding, or blueprints.\n4. Optionally open the draft with open_editor (target: "draft") and keep your text summary concise (under 150 words).\n5. The per-chapter word count is a minimum: meet the configured floor and write more if needed. Do not keep revising just to stay near a number or inside a plus-or-minus percentage.`,
      )
    } else {
      targetGuidance = writingLanguageText(
        language,
        `\n【重要交付规约】\n1. 充分使用架构与设定读取工具理解当前事实。\n2. 推演确定的世界观、前提或人物设定必须调用相应工具（story_architecture、novel_config、manage_characters 等）持久化写入项目。不要改故事大纲。\n3. 文字回复保持清晰精炼。`,
        `\n[Crucial Deliverable Contract]\n1. Utilize architecture and lore tools to understand current facts.\n2. Persist agreed settings, premise, worldbuilding, or characters with appropriate tools (story_architecture, novel_config, manage_characters, etc.). Do not change the plot outline.\n3. Keep text response clear and concise.`,
      )
    }

    const reportContract = writingLanguageText(
      language,
      `\n【和主助手互通】\n你可以随时调用 report_to_lead 给主助手发消息，不必等待新的委派。任务完成之后也必须调用它回报。如果你没有调用这个工具，主助手一定收不到。只在本会话里写文字回复，主助手同样收不到。`,
      `\n[Talk With the Lead Assistant]\nYou may call report_to_lead at any time to message the lead assistant; you do not need a new delegation. After finishing the task, you must also call it to report back. If you do not call this tool, the lead assistant will definitely not receive the message. A text reply in this conversation alone also does not reach the lead assistant.`,
    )

    return writingLanguageText(
      language,
      `【来自项目助手的任务委派】\n\n核心任务：\n${params.task}${chapterPart}${focusPart}${instructionPart}\n${targetGuidance}${reportContract}`,
      `[Task Delegated from Project Assistant]\n\nTask:\n${params.task}${chapterPart}${focusPart}${instructionPart}\n${targetGuidance}${reportContract}`,
    )
  }

  /**
   * 被委派助手把完成简报送回主助手。
   * 消息进入主助手会话后立即返回，不等待主助手回复结束。
   */
  async reportToLead(
    fromConversationId: string,
    message: string,
  ): Promise<{ success: boolean; queued?: boolean; error?: string }> {
    const language = this.options.resolveLanguage(fromConversationId)
    const parentConversationId = await this.resolveLeadConversation(fromConversationId)
    if (!parentConversationId) {
      return {
        success: false,
        error: writingLanguageText(
          language,
          '当前项目还没有可接收消息的主助手会话。主助手不会收到这条消息。',
          'This project has no lead assistant conversation that can receive the message. The lead assistant will not receive this message.',
        ),
      }
    }

    const fromType = assistantTypeFromConversationId(fromConversationId)
    if (fromType === 'general') {
      return {
        success: false,
        error: writingLanguageText(
          language,
          '主助手会话不能向自己回报。主助手不会收到这条消息。',
          'The lead assistant conversation cannot report to itself. The lead assistant will not receive this message.',
        ),
      }
    }

    const fromLabel = fromType === 'architect'
      ? writingLanguageText(language, '架构助手', 'Architecture Assistant')
      : fromType === 'blueprint'
        ? writingLanguageText(language, '细纲助手', 'Brief Assistant')
        : fromType === 'writer'
          ? writingLanguageText(language, '写作助手', 'Writing Assistant')
          : writingLanguageText(language, '审稿助手', 'Review Assistant')
    const parentLanguage = this.options.resolveLanguage(parentConversationId)
    const input = writingLanguageText(
      parentLanguage,
      `【来自${fromLabel}的消息】\n\n${message.trim()}`,
      `[Message from the ${fromLabel}]\n\n${message.trim()}`,
    )
    const queued = this.getQueue(parentConversationId).isBusy()

    this.options.emit(parentConversationId, {
      type: 'assistant_report',
      fromAssistantType: fromType,
      userText: input,
      queued,
    })

    void this.getQueue(parentConversationId).enqueue(async () => {
      await this.runLeadReportTurn(parentConversationId, input)
    }, `report:${fromConversationId}`).catch((error) => {
      const text = error instanceof Error ? error.message : String(error)
      logFailure('Agent', 'lead assistant failed to receive delegated report', error, {
        fromConversationId,
        parentConversationId,
      })
      this.options.emit(parentConversationId, { type: 'error', message: text })
    })

    return { success: true, queued }
  }

  /**
   * 专职助手随时都可以给主助手发消息。
   * 先找最近一次委派记下的主助手；没有记录时，用当前项目里最近的主助手会话。
   */
  private async resolveLeadConversation(fromConversationId: string): Promise<string | undefined> {
    const remembered = this.delegationParents.get(fromConversationId)
    if (remembered) return remembered
    const store = this.options.resolveConversationStore?.() ?? null
    if (!store) return undefined
    try {
      const session = await store.open(fromConversationId, { create: false })
      const stored = await session?.getValue?.(PENDING_LEAD_REPORT_VALUE)
      const pending = parsePendingLeadReport(stored?.value)
      if (pending) {
        this.delegationParents.set(fromConversationId, pending.leadConversationId)
        return pending.leadConversationId
      }
      const conversations = await store.listConversations()
      const lead = conversations.find(conversation => (
        (conversation.assistantType ?? assistantTypeFromConversationId(conversation.id)) === 'general'
      ))
      return lead?.id
    } catch (error) {
      logFailure('Agent', 'failed to resolve lead assistant conversation', error, { fromConversationId })
      return undefined
    }
  }

  private async writePendingLeadReport(
    conversationId: string,
    leadConversationId: string | null,
  ): Promise<void> {
    const store = this.options.resolveConversationStore?.() ?? null
    if (!store) return
    try {
      const session = await store.open(conversationId, { create: false })
      if (!session?.setValue) return
      await session.setValue(
        PENDING_LEAD_REPORT_VALUE,
        leadConversationId ? { leadConversationId } : undefined,
      )
    } catch (error) {
      logFailure('Agent', 'failed to persist pending lead report channel', error, {
        conversationId,
        leadConversationId,
      })
    }
  }

  private async runLeadReportTurn(parentConversationId: string, input: string): Promise<void> {
    const skills = this.conversationSkills.get(parentConversationId) ?? []
    const session = this.sessions.get(parentConversationId) ?? await this.getOrCreate(
      parentConversationId,
      undefined,
      undefined,
      skills,
      undefined,
      'general',
    )
    const language = this.options.resolveLanguage(parentConversationId)
    session.setSystemPrompt(this.options.resolveSystemPrompt(parentConversationId, skills, 'general'))
    await session.applyAgentsFilePrompt()
    const tools = buildToolsForAssistantType('general', language, this.options.rendererAction, {
      skills,
      skillRoots: this.options.resolveSkillRoots?.() ?? [],
      delegateHandler: this.createDelegateHandler(parentConversationId),
    })
    await session.setTools(tools)
    await session.prompt(input)
  }

  private async runDelegatedTurn(
    targetConvId: string,
    params: {
      target: DelegatableAssistantType
      chapter_number?: number
      model_id?: string
    },
    parentConversationId: string | undefined,
    input: string,
  ): Promise<void> {
    const language = this.options.resolveLanguage(targetConvId)
    const session = await this.getOrCreate(
      targetConvId,
      params.model_id?.trim() || undefined,
      undefined,
      undefined,
      undefined,
      params.target,
    )

    const skills = (parentConversationId ? this.conversationSkills.get(parentConversationId) : undefined) ?? []
    session.setExecutionMode('writing')
    session.setSystemPrompt(this.options.resolveSystemPrompt(targetConvId, skills, params.target))
    await session.applyAgentsFilePrompt()
    const tools = buildToolsForAssistantType(params.target, language, this.options.rendererAction, {
      skills,
      skillRoots: this.options.resolveSkillRoots?.() ?? [],
      reportToLeadHandler: this.createReportToLeadHandler(targetConvId),
    })
    await session.setTools(tools)

    const verifyReview = params.target === 'review'
      && typeof params.chapter_number === 'number'
      && isProjectDatabaseOpen()
    const reviewIdBefore = verifyReview ? latestReviewId(params.chapter_number!) : 0

    await session.prompt(input)
    const firstFailure = session.getLastRunFailure()
    if (firstFailure) return

    if (!verifyReview) return

    let reviewIdAfter = latestReviewId(params.chapter_number!)
    if (reviewIdAfter <= reviewIdBefore) {
      await session.prompt(writingLanguageText(
        language,
        '【系统校验】尚未检测到本章新的审稿报告落盘。请立即调用 submit_chapter_review 提交审稿报告；不要只输出文字清单，也不要重复已完成的阅读步骤。',
        '[System check] No new review report has been persisted for this chapter. Call submit_chapter_review now; do not reply with a plain-text checklist or repeat the reading steps.',
      ))
      const retryFailure = session.getLastRunFailure()
      if (retryFailure) {
        this.options.emit(targetConvId, { type: 'error', message: retryFailure })
        return
      }
      reviewIdAfter = latestReviewId(params.chapter_number!)
    }
    if (reviewIdAfter <= reviewIdBefore) {
      this.options.emit(targetConvId, {
        type: 'error',
        message: writingLanguageText(
          language,
          '审稿助手没有提交正式审稿报告；请确认草稿已保存后重新委派，或改用手动「AI 审稿」。',
          'The review assistant did not submit a formal review report. Save the draft and delegate again, or use the manual AI review button.',
        ),
      })
    }
  }

  /**
   * 丢弃一个对话：内存会话与 Pi 会话存档一起删。用户删除会话时才调用，
   * 切书走 `abortAll`（保留存档，下次打开还在）。
   */
  async discard(conversationId: string): Promise<{ success: boolean }> {
    await this.closeSession(conversationId)
    const store = this.options.resolveConversationStore?.() ?? null
    if (store) {
      try {
        await store.delete(conversationId)
      } catch (error) {
        logFailure('Agent', 'failed to delete conversation session', error, { conversationId })
      }
    }
    try {
      UpdateLedgerRepository.deleteConversationCursor(conversationId)
    } catch (error) {
      logFailure('Agent', 'failed to delete conversation update cursor', error, { conversationId })
    }
    return { success: true }
  }

  async listConversations(): Promise<{
    conversations: PersistedAgentConversation[]
    activeConversationId: string | null
  }> {
    const store = this.options.resolveConversationStore?.() ?? null
    if (!store) return { conversations: [], activeConversationId: null }
    try {
      const conversations = await store.listConversations()
      const activeConversationId = conversations[0]?.id ?? null
      return { conversations, activeConversationId }
    } catch (error) {
      logFailure('Agent', 'failed to list conversations from store', error)
      return { conversations: [], activeConversationId: null }
    }
  }

  async renameConversation(conversationId: string, title: string): Promise<{ success: boolean }> {
    const store = this.options.resolveConversationStore?.() ?? null
    if (!store) return { success: false }
    try {
      const success = await store.renameConversation(conversationId, title)
      return { success }
    } catch (error) {
      logFailure('Agent', 'failed to rename conversation in store', error, { conversationId })
      return { success: false }
    }
  }

  /** Abort every Agent session and every one-shot stream. Sessions are dropped. */
  abortAll(): void {
    for (const [conversationId, session] of [...this.sessions]) {
      session.abort()
      void this.closeSession(conversationId)
    }
    abortAllPiInFlight()
  }

  /** 关掉内存里的 harness，并让 store 忘掉这个已关闭的会话。 */
  private async closeSession(conversationId: string): Promise<boolean> {
    this.queues.get(conversationId)?.clear()
    this.queues.delete(conversationId)
    const session = this.sessions.get(conversationId)
    const store = this.stores.get(conversationId) ?? null
    this.sessions.delete(conversationId)
    this.stores.delete(conversationId)
    this.runtimeKeys.delete(conversationId)
    this.conversationSkills.delete(conversationId)
    this.delegationParents.delete(conversationId)
    if (!session) return true
    const closed = await session.close()
    store?.forget(conversationId)
    return closed
  }

  private async getOrCreate(
    conversationId: string,
    modelId?: string,
    history?: readonly AgentPromptHistoryTurn[],
    skills?: readonly AgentSkillCatalogEntry[],
    requestedThinkingLevel?: AssistantThinkingLevel,
    assistantType: AssistantType = assistantTypeFromConversationId(conversationId),
  ): Promise<AgentSession> {
    const existing = this.sessions.get(conversationId)
    const profile = this.options.resolveModel(modelId, assistantType)
    // 档案被删掉时不让老会话跟着失效：沿用现有运行时，一个会话都没有才报错。
    if (!profile) {
      if (existing) return existing
      throw new AgentTurnRefusal('model-missing', '模型未找到')
    }

    const thinkingLevel = requestedThinkingLevel ?? 'off'
    const runtimeKey = agentRuntimeKey(profile, thinkingLevel)
    if (existing) {
      if (this.runtimeKeys.get(conversationId) === runtimeKey) return existing
      await this.rebuildSession(conversationId, existing)
    }

    // 助手只在项目内工作：没有项目就没有存档，这一轮直接拒绝，不做内存兜底。
    const store = this.options.resolveConversationStore?.() ?? null
    if (!store) {
      throw new AgentTurnRefusal('no-project', '打开项目后助手才可用')
    }

    // 助手会话只保留 pi-durable / pi-ai 原生支持的运行时参数（模型与思考等级）。
    // 温度、产品侧思考预算补丁等自定义采样不再进入助手请求；工作流单次生成仍按自己的策略走。
    const { models, model } = createPiModels(profile)
    this.conversationSkills.set(conversationId, skills ?? [])
    const language = this.options.resolveLanguage(conversationId)
    const harnessSession = await store.open(conversationId, { create: true })
    if (!harnessSession) {
      throw new AgentTurnRefusal('session-store-unavailable', '会话存档不可用')
    }

    // 架构/蓝图/写作/审稿助手均不挂载底层 bash/write/edit 沙箱工具：
    // 写作助手只能走受控 Domain Tool（manage_drafts / manage_characters / manage_narrative_threads）。
    const executionEnv = assistantType === 'general'
      ? (this.options.resolveToolEnvironment?.() ?? null)
      : null
    const tools = buildToolsForAssistantType(assistantType, language, this.options.rendererAction, {
      skills,
      skillRoots: this.options.resolveSkillRoots?.() ?? [],
      delegateHandler: this.createDelegateHandler(conversationId),
      reportToLeadHandler: this.createReportToLeadHandler(conversationId),
    })

    const session = await AgentSession.create({
      models,
      model,
      modelIdentity: {
        modelId: profile.id,
        modelName: profile.modelName,
      },
      systemPrompt: this.options.resolveSystemPrompt(conversationId, skills, assistantType),
      tools,
      confirmationToolNames: confirmationToolNames(),
      ...(executionEnv ? { executionEnv } : {}),
      thinkingLevel,
      assistantType,
      language,
      emit: (event) => this.options.emit(conversationId, event),
      session: harnessSession,
      conversationId,
    })
    // Pi 会话为空（首次运行、旧数据、文件被删）才用渲染层发来的纯文本历史播种。
    if (history && history.length > 0 && await session.transcriptLength() === 0) {
      await session.seedHistory(history)
    }

    this.sessions.set(conversationId, session)
    this.stores.set(conversationId, store)
    this.runtimeKeys.set(conversationId, runtimeKey)
    registerPiInFlight(`agent:${conversationId}`, session)
    return session
  }

  /**
   * 换模型 / 换思考等级就地重建会话。
   *
   * 这两项都是 harness 的创建期配置（`Models` 集合与请求选项都绑在创建时），
   * 重建比原地改更不容易出错：对话正文在 store 的存档里，重开的会话照样带着
   * 完整历史，只是上下文缓存会重新建立。
   */
  private async rebuildSession(conversationId: string, existing: AgentSession): Promise<void> {
    if (existing.isBusy()) {
      throw new AgentTurnRefusal('session-busy', '这一轮还在生成，结束后再切换模型或思考等级')
    }
    logInfo('Agent', 'agent runtime changed, rebuilding session', {
      conversationId,
      previous: this.runtimeKeys.get(conversationId),
    })
    const closed = await this.closeSession(conversationId)
    if (!closed) throw new AgentTurnRefusal('switch-failed', '会话未能安全关闭，稍后再试')
  }
}
