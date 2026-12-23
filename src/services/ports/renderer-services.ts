import type { AgentEditorSnapshot, RendererAction, RendererActionResult } from '../../shared/agent-events'
import type { EditorTab, EditorTabSaveSnapshot } from '../../shared/contracts/editor-tab'
import type { CreationTaskKey, ModelProfile, ProjectSessionContext } from '../../shared/ipc-channels'
import type { DraftTabWriter } from '../../shared/project-editor-draft-ledger'
import type { AssistantThinkingLevel } from '../../shared/agent-runtime'
import type { GenerationRuntimeEnvironment } from '../generation/generation-runtime'

/**
 * project-store 在创建/打开/关闭项目前调用应用层工作流门禁的端口。
 */
export type ProjectLifecycleOperation = 'create' | 'open' | 'close'

export interface ProjectWorkflowGate {
  confirmAndCancelProjectWorkflows(
    projectPath: string,
    operation: ProjectLifecycleOperation,
    shouldContinue?: () => boolean,
  ): Promise<boolean>
  cancelProjectWorkflowsAndWait(projectPath: string): Promise<void>
}

/**
 * 应用层向 agent-store 提供编辑器快照的端口。
 */
export type AgentEditorSnapshotProvider = (options?: { commitSurface?: boolean }) => AgentEditorSnapshot

/**
 * agent 事件监听器（仍留在 agent-store 的 transport 边界）与应用层 renderer 动作编排之间的端口。
 */
export type AgentRendererActionHandler = (
  action: RendererAction,
) => Promise<RendererActionResult | void>

/**
 * services 层的生成运行时不读取 Zustand store；渲染侧具体模型/项目环境由
 * application/generation/renderer-environment.ts 在组合根注册。
 */
export type GenerationRuntimeEnvironmentProvider = () => GenerationRuntimeEnvironment

/**
 * 工作流启动后的界面副作用端口。
 */
export type WorkflowRunStartedListener = (runId: string) => void

/**
 * project-store 在项目打开/关闭期间交给应用层编排的生命周期钩子。
 */
export interface ProjectLifecycleHooks {
  onProjectOpening(projectSession: ProjectSessionContext): Promise<void>
  /** 分层加载结果；实现方返回 undefined 表示没有分层告警。 */
  onProjectOpened(projectSession: ProjectSessionContext): Promise<{ warnings: string[] } | undefined>
  onProjectClosed(projectPath: string | null): Promise<void>
  disableProjectBindingsPreservingDrafts(projectPath: string | null): void
}

/**
 * 助手选择模型/思考档后，把选择写回创作环节路由，并提供当前模型目录。
 * agent-store 不再直接依赖 llm-store。
 */
export interface AssistantTaskRoutingPort {
  persistModelId(taskKey: CreationTaskKey, modelId: string): void
  persistThinkingLevel(taskKey: CreationTaskKey, thinkingLevel: AssistantThinkingLevel): void
  listModels(): readonly Pick<ModelProfile, 'id' | 'modelName'>[]
}

/**
 * 角色/项目草稿账本的统一读写口。领域 store 通过它访问后台账本，
 * 不再直接依赖 editor-store 门面。
 */
export interface EditorDraftLedgerPort {
  readLedger(tabId: string): string | undefined
  readLedgers(): Record<string, string>
  replaceLedgers(draftLedgers: Record<string, string>): void
  clearProjectLedgers(projectKey: string): void
  composeWriter(): DraftTabWriter
}

/**
 * 修稿合并需要在第一次 await 前冻结已打开草稿 Tab，并在回执后结算同一 Tab。
 */
export interface DraftEditorTabSyncPort {
  readTabs(): readonly EditorTab[]
  settleMergedRevision(
    tabId: string,
    snapshot: EditorTabSaveSnapshot,
    mergedContent: string,
  ): void
}

/**
 * 渲染层组合根一次性装配的全部应用服务。
 *
 * store/service 只读取这一个显式契约；具体实现由
 * src/application/create-renderer-services.ts 构建，在 bootstrap 中安装。
 */
export interface RendererServices {
  readonly projectLifecycleHooks: ProjectLifecycleHooks
  readonly projectWorkflowGate: ProjectWorkflowGate
  readonly agentEditorSnapshotProvider: AgentEditorSnapshotProvider
  readonly agentRendererActionHandler: AgentRendererActionHandler
  readonly generationRuntimeEnvironment: GenerationRuntimeEnvironmentProvider
  readonly workflowRunStartedListener: WorkflowRunStartedListener
  readonly assistantTaskRouting: AssistantTaskRoutingPort
  readonly editorDraftLedger: EditorDraftLedgerPort
  readonly draftEditorTabSync: DraftEditorTabSyncPort
}

let activeServices: RendererServices | null = null

function requireFunction(name: string, value: unknown): void {
  if (typeof value !== 'function') {
    throw new Error(`Renderer service port "${name}" is missing or not callable.`)
  }
}

function validateRendererServices(services: RendererServices): void {
  const candidate = services as Partial<RendererServices> | null | undefined
  if (!candidate || typeof candidate !== 'object') {
    throw new Error('Renderer services composition is missing.')
  }
  const gate = candidate.projectWorkflowGate
  const hooks = candidate.projectLifecycleHooks
  requireFunction('projectLifecycleHooks.onProjectOpening', hooks?.onProjectOpening)
  requireFunction('projectLifecycleHooks.onProjectOpened', hooks?.onProjectOpened)
  requireFunction('projectLifecycleHooks.onProjectClosed', hooks?.onProjectClosed)
  requireFunction('projectLifecycleHooks.disableProjectBindingsPreservingDrafts', hooks?.disableProjectBindingsPreservingDrafts)
  requireFunction('projectWorkflowGate.confirmAndCancelProjectWorkflows', gate?.confirmAndCancelProjectWorkflows)
  requireFunction('projectWorkflowGate.cancelProjectWorkflowsAndWait', gate?.cancelProjectWorkflowsAndWait)
  requireFunction('agentEditorSnapshotProvider', candidate.agentEditorSnapshotProvider)
  requireFunction('agentRendererActionHandler', candidate.agentRendererActionHandler)
  requireFunction('generationRuntimeEnvironment', candidate.generationRuntimeEnvironment)
  requireFunction('workflowRunStartedListener', candidate.workflowRunStartedListener)
  const assistantTaskRouting = candidate.assistantTaskRouting
  requireFunction('assistantTaskRouting.persistModelId', assistantTaskRouting?.persistModelId)
  requireFunction('assistantTaskRouting.persistThinkingLevel', assistantTaskRouting?.persistThinkingLevel)
  requireFunction('assistantTaskRouting.listModels', assistantTaskRouting?.listModels)
  const editorDraftLedger = candidate.editorDraftLedger
  requireFunction('editorDraftLedger.readLedger', editorDraftLedger?.readLedger)
  requireFunction('editorDraftLedger.readLedgers', editorDraftLedger?.readLedgers)
  requireFunction('editorDraftLedger.replaceLedgers', editorDraftLedger?.replaceLedgers)
  requireFunction('editorDraftLedger.clearProjectLedgers', editorDraftLedger?.clearProjectLedgers)
  requireFunction('editorDraftLedger.composeWriter', editorDraftLedger?.composeWriter)
  const draftEditorTabSync = candidate.draftEditorTabSync
  requireFunction('draftEditorTabSync.readTabs', draftEditorTabSync?.readTabs)
  requireFunction('draftEditorTabSync.settleMergedRevision', draftEditorTabSync?.settleMergedRevision)
}

/**
 * 在启动 React 之前安装渲染层组合根服务。
 *
 * 安装前会校验全部端口；缺失时立即抛错，而不是让 store 在运行中静默跳过门禁/动作。
 * 返回的清理函数只卸载自己安装的那一份，重复安装会直接报错以暴露启动/测试泄漏。
 */
export function installRendererServices(next: RendererServices): () => void {
  if (activeServices) {
    throw new Error(
      'Renderer services are already installed. Dispose the previous composition before installing another one.',
    )
  }
  validateRendererServices(next)
  const installedServices = Object.freeze({ ...next })
  activeServices = installedServices
  let disposed = false
  return () => {
    if (disposed) return
    disposed = true
    if (activeServices === installedServices) activeServices = null
  }
}

export function getRendererServices(): RendererServices {
  if (!activeServices) {
    throw new Error(
      'Renderer services are not installed. Compose them in the renderer bootstrap before starting the app.',
    )
  }
  return activeServices
}

export function isRendererServicesInstalled(): boolean {
  return activeServices !== null
}
