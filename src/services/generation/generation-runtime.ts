import type {
  CreationTaskKey,
  ModelProfile,
  ProjectSessionContext,
} from '../../shared/ipc-channels'
import type { CreativeStrategy, GenerationReasoningStage } from '../../shared/reasoning-types'
import type { SubmitToolName } from '../../shared/submit-contract'
import { getGenerationRuntimeEnvironment } from '../ports/generation-runtime-environment-port'
import {
  createGenerationHarness,
  type GenerationMessage,
  type GenerationSession,
  type PhysicalGenerationPlan,
  type ProviderCompletion,
} from './generation-harness'

export interface GenerationCompletionRequest {
  modelId: string
  projectSession?: ProjectSessionContext
  purpose: string
  creativeStrategy: CreativeStrategy
  reasoningStage: GenerationReasoningStage
  taskKey?: CreationTaskKey
  messages: readonly GenerationMessage[]
  plan: Readonly<PhysicalGenerationPlan>
  signal: AbortSignal
  submitTool?: SubmitToolName
}

/** Renderer adapter that resolves the current model id and runs completions. */
export interface GenerationRuntimeEnvironment {
  snapshotDefaultModelId(taskKey?: CreationTaskKey): string | null
  snapshotCreativeStrategy?(): CreativeStrategy
  snapshotProjectSession?(): ProjectSessionContext | null | undefined
  snapshotModel?(modelId: string): ModelProfile | null
  complete(request: GenerationCompletionRequest): Promise<ProviderCompletion>
}

export interface GenerationRuntimeScope {
  session: GenerationSession
}

export interface GenerationRuntime {
  execute<T>(operation: (scope: GenerationRuntimeScope) => Promise<T>): Promise<T>
  close(): Promise<void>
}

export interface CreateGenerationRuntimeOptions {
  /** Optional semantic model identity; omitted means snapshot the renderer default once. */
  modelId?: string
  /** Optional creation task key to route stage-specific models. */
  taskKey?: CreationTaskKey
  /** Project identity captured by the caller before asynchronous preparation. */
  projectSession?: ProjectSessionContext
  /** Project writing policy captured by the caller before asynchronous preparation. */
  creativeStrategy?: CreativeStrategy
  /** Alternate physical budget inputs are forbidden; one budget owns both consumers. */
  policy?: never
  structuredLimits?: never
}

export class GenerationRuntimeError extends Error {
  constructor(
    readonly code:
      | 'NO_DEFAULT_MODEL'
      | 'MODEL_NOT_FOUND'
      | 'RUNTIME_CLOSED',
    message: string,
  ) {
    super(message)
    this.name = 'GenerationRuntimeError'
  }
}

function publicModelRevision(model: ModelProfile): string {
  return [
    model.id,
    model.provider,
    model.protocol,
    model.modelName,
    model.baseUrl,
    String(model.maxTokens ?? ''),
  ].join('\u0000')
}

/** 一次生成运行：按当前模型 id 现查档案，不再签发执行租约。 */
export async function createGenerationRuntime(
  options: CreateGenerationRuntimeOptions,
  environment: GenerationRuntimeEnvironment = getGenerationRuntimeEnvironment(),
): Promise<GenerationRuntime> {
  const sessionCandidate = options.projectSession
    ?? environment.snapshotProjectSession?.()
  const projectSession = sessionCandidate
    ? Object.freeze({ ...sessionCandidate })
    : undefined
  const explicitModelId = options.modelId?.trim()
  if (Object.hasOwn(options, 'modelId') && !explicitModelId) {
    throw new GenerationRuntimeError('MODEL_NOT_FOUND', '指定的生成模型不存在或已被删除。')
  }
  const frozenCreativeStrategy = options.creativeStrategy
    ?? environment.snapshotCreativeStrategy?.()
    ?? 'auto'

  const resolveModelId = () => {
    const modelId = explicitModelId ?? environment.snapshotDefaultModelId(options.taskKey)
    if (!modelId) {
      throw new GenerationRuntimeError('NO_DEFAULT_MODEL', '未配置默认生成模型。')
    }
    return modelId
  }

  const harness = createGenerationHarness({
    modelSource: {
      snapshotDefaultModel: () => {
        const modelId = resolveModelId()
        const model = environment.snapshotModel?.(modelId)
        if (!model) return null
        return {
          revision: publicModelRevision(model),
          model: {
            id: model.id,
            provider: model.provider,
            protocol: model.protocol,
            modelName: model.modelName,
            baseUrl: model.baseUrl,
            maxTokens: model.maxTokens,
            capabilities: model.capabilities,
          },
        }
      },
    },
    completionPort: {
      complete(request) {
        return environment.complete({
          modelId: request.modelId,
          projectSession,
          purpose: request.purpose,
          creativeStrategy: request.creativeStrategy,
          reasoningStage: request.reasoningStage,
          messages: request.messages,
          plan: request.plan,
          signal: request.signal,
          ...(request.submitTool ? { submitTool: request.submitTool } : {}),
        })
      },
    },
    creativeStrategy: frozenCreativeStrategy,
  })

  let closed = false
  const close = async () => { closed = true }

  return {
    async execute<T>(operation: (scope: GenerationRuntimeScope) => Promise<T>): Promise<T> {
      if (closed) throw new GenerationRuntimeError('RUNTIME_CLOSED', '模型生成运行时已关闭。')
      resolveModelId()
      const session = harness.openSession()
      return operation({ session })
    },
    close,
  }
}
