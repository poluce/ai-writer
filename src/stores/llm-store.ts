import { create } from 'zustand'
import { requireIpcSuccess } from '../services/ipc-result'
import { alertError } from '../shared/dialog-port'
import type {
  CreationTaskKey,
  GlobalConfig,
  LLMFinishReason,
  LLMRequest,
  LLMStreamEvents,
  ModelDiscoveryResult,
  ModelDiscoveryRequest,
  ModelProfile,
  ProjectSessionContext,
  TaskModelConfig,
  TaskModelRouting,
  TokenUsage,
} from '../shared/ipc-channels'
import type { CreativeStrategy, GenerationReasoningStage, ReasoningEffort } from '../shared/reasoning-types'
import type { SubmitToolName } from '../shared/submit-contract'
import { readActiveProject, readActiveProjectSession } from '../services/active-project'
import { normalizeModelProfiles } from '../shared/model-profile'
import { configGet, configSet } from '../services/clients/config-client'
import { isElectron } from '../services/clients/environment-client'
import { llmCancel, llmDeleteModel, llmDiscoverModels, llmGenerateStream, llmGetDefaultEmbeddingModel, llmGetDefaultModel, llmListModels, llmSaveModel, llmSetDefaultEmbeddingModel, llmSetDefaultModel, llmTestConnection, onLlmStreamDone, onLlmStreamError } from '../services/clients/llm-client'


/** 一次性生成回调：主进程只在完成时回一次。 */
interface StreamCallbacks {
  onDone?: (
    fullText: string,
    usage: TokenUsage | undefined,
    finishReason: LLMFinishReason,
    artifact?: Record<string, unknown>,
  ) => void
  onError?: (error: string) => void
}

interface GenerateStreamOptions {
  responseFormat?: { type: string }
  maxTokens?: number
  purpose?: string
  projectSession?: ProjectSessionContext
  creativeStrategy?: CreativeStrategy
  reasoningStage?: GenerationReasoningStage
  taskKey?: CreationTaskKey
  reasoningEffort?: ReasoningEffort
  submitTool?: SubmitToolName
}

type StreamMessage = { role: 'system' | 'user' | 'assistant'; content: string }
type ActiveRequest = { status: 'running' | 'done' | 'error'; text: string }
type DefaultModelChannel = 'llm:set-default-model' | 'llm:set-default-embedding-model'

interface LLMState {
  models: ModelProfile[]
  defaultModelId: string | null
  defaultEmbeddingModelId: string | null
  defaultThinkingLevel: ReasoningEffort
  taskModelRouting: TaskModelRouting
  activeRequests: Map<string, ActiveRequest>
  loaded: boolean

  init: () => Promise<void>
  loadModels: () => Promise<void>
  /** 主进程改写全局配置后，重新读取任务模型路由。 */
  reloadTaskRouting: () => Promise<void>
  saveModel: (model: ModelProfile) => Promise<boolean>
  deleteModel: (modelId: string) => Promise<boolean>
  /** 设置默认生成模型（立即持久化到 ~/.vela/config.json） */
  setDefaultModel: (modelId: string) => Promise<boolean>
  /** 设置默认向量模型（立即持久化到 ~/.vela/config.json） */
  setDefaultEmbeddingModel: (modelId: string) => Promise<boolean>
  /** 设置全局默认思考强度（立即持久化到 ~/.vela/config.json） */
  setDefaultThinkingLevel: (level: ReasoningEffort) => Promise<boolean>
  resolveTaskModelId: (taskKey: CreationTaskKey) => string | null
  resolveTaskThinkingLevel: (taskKey: CreationTaskKey) => ReasoningEffort
  /** 设置指定任务的模型与思考配置（立即持久化到 config.json） */
  setTaskConfig: (taskKey: CreationTaskKey, config: TaskModelConfig) => Promise<boolean>
  resetTaskModelRouting: () => Promise<boolean>
  generateStream: (
    messages: StreamMessage[],
    callbacks: StreamCallbacks,
    modelId?: string,
    options?: GenerateStreamOptions,
  ) => Promise<string>
  cancelGeneration: (requestId: string) => Promise<void>
  testConnection: (model: ModelProfile) => Promise<{ success: boolean; error?: string }>
  discoverModels: (request: ModelDiscoveryRequest) => Promise<ModelDiscoveryResult>
}

let initializationFlight: Promise<void> | null = null

function firstGenerationModelId(models: ModelProfile[]): string | null {
  return models.find((model) => model.purposes?.includes('generation'))?.id ?? null
}

async function persistTaskRouting(routing: TaskModelRouting): Promise<boolean> {
  if (!isElectron()) return true
  try {
    await configSet({ taskModelRouting: routing })
    return true
  } catch (error) {
    console.error('[LLMStore] Failed to save task model routing:', error)
    return false
  }
}

async function persistDefaultModelId(
  channel: DefaultModelChannel,
  modelId: string,
  action: string,
): Promise<boolean> {
  try {
    const result = channel === 'llm:set-default-model'
      ? await llmSetDefaultModel(modelId)
      : await llmSetDefaultEmbeddingModel(modelId)
    requireIpcSuccess(result, action)
    return true
  } catch (error) {
    alertError(String(error), { title: '模型设置保存失败' })
    return false
  }
}

function notifyStreamDone(
  callbacks: StreamCallbacks,
  data: LLMStreamEvents['llm:stream-done'],
): void {
  const finishReason = data.finishReason ?? 'unknown'
  if (data.artifact !== undefined) {
    callbacks.onDone?.(data.fullText, data.usage, finishReason, data.artifact)
    return
  }
  callbacks.onDone?.(data.fullText, data.usage, finishReason)
}

function resolveStreamReasoningStage(
  options: GenerateStreamOptions | undefined,
): GenerationReasoningStage {
  if (options?.reasoningStage) return options.reasoningStage
  if (options?.responseFormat) return 'planning'
  return 'drafting'
}

function buildStreamRequest(
  modelId: string,
  messages: StreamMessage[],
  options: GenerateStreamOptions | undefined,
  extras: {
    creativeStrategy: CreativeStrategy
    projectSession: ProjectSessionContext | undefined
    taskKey: CreationTaskKey | undefined
    reasoningEffort: ReasoningEffort | undefined
  },
): LLMRequest {
  const request: LLMRequest = {
    modelId,
    purpose: options?.purpose ?? 'generation',
    creativeStrategy: extras.creativeStrategy,
    reasoningStage: resolveStreamReasoningStage(options),
    taskKey: extras.taskKey,
    reasoningEffort: extras.reasoningEffort,
    projectSession: extras.projectSession,
    messages,
    stream: true,
    responseFormat: options?.responseFormat as { type: 'json_object' | 'text' } | undefined,
    maxTokens: options?.maxTokens,
  }
  if (options?.submitTool) {
    request.submitTool = options.submitTool
  }
  return request
}

export const useLLMStore = create<LLMState>()((set, get) => {
  function patchActiveRequests(mutate: (requests: Map<string, ActiveRequest>) => void): void {
    const requests = new Map(get().activeRequests)
    mutate(requests)
    set({ activeRequests: requests })
  }

  async function loadInitialState(): Promise<void> {
    if (!isElectron()) {
      set({ loaded: true })
      return
    }
    const [rawModels, defaultModelId, defaultEmbeddingModelId, config] = await Promise.all([
      llmListModels(),
      llmGetDefaultModel(),
      llmGetDefaultEmbeddingModel(),
      configGet().catch(() => null),
    ])
    const models = normalizeModelProfiles(rawModels)
    const configObj = config as GlobalConfig | null
    set({
      models,
      defaultModelId: defaultModelId ?? firstGenerationModelId(models),
      defaultEmbeddingModelId,
      defaultThinkingLevel: configObj?.defaultThinkingLevel ?? 'low',
      taskModelRouting: configObj?.taskModelRouting ?? {},
      loaded: true,
    })
  }

  function init(): Promise<void> {
    if (get().loaded) return Promise.resolve()
    if (initializationFlight) return initializationFlight
    const flight = loadInitialState().finally(() => {
      if (initializationFlight === flight) initializationFlight = null
    })
    initializationFlight = flight
    return flight
  }

  async function loadModels(): Promise<void> {
    if (!isElectron()) return
    const rawModels = await llmListModels()
    set({ models: normalizeModelProfiles(rawModels) })
  }

  async function reloadTaskRouting(): Promise<void> {
    if (!isElectron()) return
    const config = await configGet().catch(() => null)
    const configObj = config as GlobalConfig | null
    set({
      taskModelRouting: configObj?.taskModelRouting ?? {},
      defaultModelId: configObj?.defaultModelId ?? get().defaultModelId,
      defaultThinkingLevel: configObj?.defaultThinkingLevel ?? get().defaultThinkingLevel,
    })
  }

  async function saveModel(model: ModelProfile): Promise<boolean> {
    const result = await llmSaveModel(model)
    if (result.success) {
      await loadModels()
    } else {
      alertError('保存模型失败', { title: '模型设置保存失败' })
    }
    return result.success
  }

  async function deleteModel(modelId: string): Promise<boolean> {
    const result = await llmDeleteModel(modelId)
    if (!result.success) {
      alertError(result.error || '删除模型失败', { title: '模型删除失败' })
      return false
    }
    await loadModels()
    set({
      defaultModelId: result.defaultModelId ?? null,
      defaultEmbeddingModelId: result.defaultEmbeddingModelId ?? null,
    })
    return true
  }

  async function setDefaultModel(modelId: string): Promise<boolean> {
    const persisted = await persistDefaultModelId('llm:set-default-model', modelId, '保存默认模型')
    if (persisted) set({ defaultModelId: modelId })
    return persisted
  }

  async function setDefaultEmbeddingModel(modelId: string): Promise<boolean> {
    const persisted = await persistDefaultModelId(
      'llm:set-default-embedding-model',
      modelId,
      '保存默认向量模型',
    )
    if (persisted) set({ defaultEmbeddingModelId: modelId })
    return persisted
  }

  async function setDefaultThinkingLevel(level: ReasoningEffort): Promise<boolean> {
    try {
      set({ defaultThinkingLevel: level })
      if (isElectron()) {
        await configSet({ defaultThinkingLevel: level })
      }
      return true
    } catch (error) {
      alertError(String(error), { title: '思考强度设置保存失败' })
      return false
    }
  }

  function resolveTaskModelId(taskKey: CreationTaskKey): string | null {
    const routing = get().taskModelRouting
    const candidateId = routing[taskKey]?.modelId?.trim()
    if (candidateId) {
      const exists = get().models.some(m => m.id === candidateId)
      if (exists) return candidateId
    }
    return get().defaultModelId
      ?? get().models.find(m => m.purposes?.includes('generation'))?.id
      ?? null
  }

  function resolveTaskThinkingLevel(taskKey: CreationTaskKey): ReasoningEffort {
    const configured = get().taskModelRouting[taskKey]?.thinkingLevel
    if (configured && configured !== 'auto') {
      return configured
    }
    return get().defaultThinkingLevel ?? 'low'
  }

  async function setTaskConfig(
    taskKey: CreationTaskKey,
    taskConfig: TaskModelConfig,
  ): Promise<boolean> {
    const nextRouting: TaskModelRouting = {
      ...get().taskModelRouting,
      [taskKey]: taskConfig,
    }
    set({ taskModelRouting: nextRouting })
    return persistTaskRouting(nextRouting)
  }

  async function resetTaskModelRouting(): Promise<boolean> {
    set({ taskModelRouting: {} })
    return persistTaskRouting({})
  }

  async function generateStream(
    messages: StreamMessage[],
    callbacks: StreamCallbacks,
    modelId?: string,
    options?: GenerateStreamOptions,
  ): Promise<string> {
    const taskKey = options?.taskKey
    const taskModelId = taskKey ? resolveTaskModelId(taskKey) : null
    const mid = modelId ?? taskModelId ?? get().defaultModelId
    if (!mid) {
      callbacks.onError?.('未配置默认模型')
      return ''
    }

    let taskThinking: ReasoningEffort | 'auto'
    if (options?.reasoningEffort != null) {
      taskThinking = options.reasoningEffort
    } else if (taskKey) {
      taskThinking = resolveTaskThinkingLevel(taskKey)
    } else {
      taskThinking = 'auto'
    }
    const effectiveEffort = taskThinking === 'auto' ? undefined : taskThinking
    const requestId = crypto.randomUUID()
    const projectSession = options?.projectSession
      ?? readActiveProjectSession()
      ?? undefined
    const creativeStrategy = options?.creativeStrategy
      ?? readActiveProject()?.novelConfig.creativeStrategy
      ?? 'auto'

    let unsubDone = (): void => {}
    let unsubError = (): void => {}

    function cleanup(): void {
      unsubDone()
      unsubError()
      patchActiveRequests((requests) => {
        requests.delete(requestId)
      })
    }

    unsubDone = onLlmStreamDone((data) => {
      if (data.requestId !== requestId) return
      notifyStreamDone(callbacks, data)
      cleanup()
    })
    unsubError = onLlmStreamError((data) => {
      if (data.requestId !== requestId) return
      callbacks.onError?.(data.error)
      cleanup()
    })

    patchActiveRequests((requests) => {
      requests.set(requestId, { status: 'running', text: '' })
    })

    let started: { requestId: string; started: boolean; error?: string }
    try {
      started = await llmGenerateStream(requestId, buildStreamRequest(mid, messages, options, {
          creativeStrategy,
          projectSession,
          taskKey,
          reasoningEffort: effectiveEffort,
        }))
    } catch (error) {
      cleanup()
      callbacks.onError?.(String(error))
      throw error
    }
    if (!started.started) {
      cleanup()
      const startError = started.error || '模型流式生成未能启动'
      callbacks.onError?.(startError)
      throw new Error(startError)
    }

    return requestId
  }

  async function cancelGeneration(requestId: string): Promise<void> {
    await llmCancel(requestId)
  }

  function testConnection(
    model: ModelProfile,
  ): Promise<{ success: boolean; error?: string }> {
    return llmTestConnection(model, readActiveProject()?.novelConfig.creativeStrategy ?? 'auto')
  }

  function discoverModels(request: ModelDiscoveryRequest): Promise<ModelDiscoveryResult> {
    return llmDiscoverModels(request)
  }

  return {
    models: [],
    defaultModelId: null,
    defaultEmbeddingModelId: null,
    defaultThinkingLevel: 'low',
    taskModelRouting: {},
    activeRequests: new Map(),
    loaded: false,
    init,
    loadModels,
    reloadTaskRouting,
    saveModel,
    deleteModel,
    setDefaultModel,
    setDefaultEmbeddingModel,
    setDefaultThinkingLevel,
    resolveTaskModelId,
    resolveTaskThinkingLevel,
    setTaskConfig,
    resetTaskModelRouting,
    generateStream,
    cancelGeneration,
    testConnection,
    discoverModels,
  }
})
