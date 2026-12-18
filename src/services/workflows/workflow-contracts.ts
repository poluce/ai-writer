import type { Locale } from '../../i18n/types'
import type { ProjectSessionContext } from '../../shared/ipc-channels'
import type { WritingLanguage } from '../../shared/writing-language'
import type { WorkflowResourceKind } from '../../shared/workflow-resource-claims'
import type { WorkflowStatus } from '../../shared/workflow-status'
import type { BoundedCompletionFailureCode } from './bounded-completion'
import type { PromptBudgetReport } from '../generation/generation-harness'
import type { PromptBudgetFailureCode } from '../generation/prompt-budget-failure'

// ===== 工作流领域契约（store-free，供应用层、命令、store 与测试共享） =====

/** 工作流步骤状态 */
export type StepStatus = 'pending' | 'running' | 'completed' | 'failed' | 'skipped'

export type { WorkflowStatus } from '../../shared/workflow-status'

/** Stable non-success terminal state supplied by a bounded model completion. */
export type WorkflowFailureCode = BoundedCompletionFailureCode | PromptBudgetFailureCode

/** 工作流步骤 */
export interface WorkflowStep {
  id: string
  name: string
  description: string
  status: StepStatus
  progress?: number
  result?: string
  error?: string
  /** Non-empty machine-readable code supplied by the thrown error. */
  errorCode?: string
  /** Structured failure cause when a bounded model completion stopped early. */
  failureCode?: WorkflowFailureCode
  /** Safe structured byte attribution for a prompt-budget preflight failure. */
  promptBudgetReport?: PromptBudgetReport
  startedAt?: string
  completedAt?: string
  logs: string[]
}

/** 工作流运行实例 */
export interface WorkflowRun {
  id: string
  /** 工作流启动时冻结的项目身份。 */
  projectPath: string
  /** 启动时从当前项目冻结；缺失时该 run 只能失败，不能执行项目级副作用。 */
  projectSession: ProjectSessionContext | null
  /** Agent 明确选择并随本次工作流冻结的模型；缺失时使用默认模型。 */
  generationModelId?: string
  /** 该运行将生成或改写的逻辑资源；同项目内写入与任何其他声明互斥。 */
  resourceKeys?: readonly string[]
  /** 该运行只读取的逻辑资源；多个读取者可以并发。 */
  readResourceKeys?: readonly string[]
  /** Project writing language frozen when the workflow starts. */
  writingLanguage: WritingLanguage
  /** Visible interface locale frozen when the workflow starts. */
  uiLocale: Locale
  type: WorkflowType
  title: string
  status: WorkflowStatus
  steps: WorkflowStep[]
  currentStepIndex: number
  createdAt: string
  completedAt?: string
  error?: string
  /** Machine-readable error code mirrored from the failed current step. */
  errorCode?: string
  /** Structured terminal cause mirrored from the failed current step. */
  failureCode?: WorkflowFailureCode
  /** Safe structured byte attribution mirrored from the failed current step. */
  promptBudgetReport?: PromptBudgetReport
  /** 已请求在当前步骤完成后的安全边界暂停 */
  pauseRequested?: boolean
}

/** 工作流类型（仅保留章节定稿与后处理） */
export type WorkflowType =
  | 'chapter_finalize'        // 章节定稿与后处理修复
  | 'post_process'            // 后处理任务（资料导入、角色名录修复等）

/** 工作流步骤执行器 */
export type StepExecutor = (
  step: WorkflowStep,
  context: WorkflowContext,
  callbacks: StepCallbacks,
) => Promise<string | void>

/** 工作流上下文（共享数据） */
export interface WorkflowContext {
  /** 本次运行的稳定身份，供事件消费者排除其他并发任务。 */
  runId: string
  /** 工作流启动时冻结的项目身份。 */
  projectPath: string
  /** 工作流启动时冻结的 IPC 会话，禁止在执行器内重新读取 currentProject。 */
  projectSession: ProjectSessionContext
  /** Agent 明确选择并随本次工作流冻结的模型；缺失时使用默认模型。 */
  generationModelId?: string
  /** Project writing language frozen when the workflow starts. */
  writingLanguage: WritingLanguage
  /** Visible interface locale frozen when the workflow starts. */
  uiLocale: Locale
  /** 步骤间传递的数据 */
  data: Record<string, unknown>
  /** 是否已取消 */
  cancelled: boolean
  /** 是否已请求在当前步骤完成后的安全边界暂停 */
  pauseRequested?: boolean
}

/** 步骤回调 */
export interface StepCallbacks {
  /** 追加日志 */
  log: (message: string) => void
  /** 更新进度 (0-100) */
  setProgress: (progress: number) => void
  /** 保存本步骤最近一次模型调用的安全提示词预算摘要。 */
  setPromptBudgetReport?: (report: PromptBudgetReport) => void
  /** 流式文本追加 */
  appendText: (text: string) => void
  /** 用一份安全的临时或终态文本替换当前步骤输出。 */
  replaceText?: (text: string) => void
}

// ===== 工作流定义 =====

/** 工作流完成后的通知/跳转动作 */
export interface WorkflowCompleteAction {
  /** 通知策略：open=直接打开 | silent=仅内部状态不额外动作 */
  mode: 'open' | 'silent'
  /** 成功时的提示文案（备用，供日志用） */
  message?: string
  /** 打开结果的回调（open 模式直接调用） */
  openResult?: () => void | Promise<void>
}

export interface WorkflowDefinition {
  /** 可由需要同步订阅事件的调用方预先分配。 */
  runId?: string
  type: WorkflowType
  title: string
  /** 工作流启动时冻结的项目身份。 */
  projectPath: string
  /**
   * 工作流来源会话。缺失、过期或与项目路径不匹配的定义必须在执行前被拒绝，
   * 禁止按路径借用当前项目的新 lease。
   */
  projectSession: ProjectSessionContext
  /**
   * Renderer-owned model selection for a draft workflow. It must never be
   * populated from LLM tool arguments.
   */
  generationModelId?: string
  /** 同一项目内由本工作流写入的逻辑资源。 */
  resourceKeys?: readonly string[]
  /** 同一项目内由本工作流读取的逻辑资源。 */
  readResourceKeys?: readonly string[]
  /** Persisted workflows may freeze the UI locale independently of the current app setting. */
  uiLocale?: Locale
  steps: Array<{
    name: string
    description: string
    executor: StepExecutor
  }>
  /** Persist cancellation before waiting for the current operation to yield. */
  onCancelRequested?: (context: WorkflowContext) => void | Promise<void>
  /** Commit terminal cancellation after a step/pause boundary is reached. */
  onCancelledAtBoundary?: (context: WorkflowContext) => void | Promise<void>
  /** 工作流完成后的通知/跳转动作（可选） */
  onComplete?: WorkflowCompleteAction
}

export function workflowResourceKey(
  kind: WorkflowResourceKind,
  identifier?: string | number,
): string {
  return identifier === undefined ? kind : `${kind}:${identifier}`
}

export function workflowResourceConflictMessage(locale: Locale, activeTitle: string): string {
  return locale === 'en-US'
    ? `The same project content is already being generated by "${activeTitle}". Wait for it to finish or cancel it before retrying.`
    : `该项目的相同内容正在由「${activeTitle}」生成。请等待完成或取消任务后再试。`
}
