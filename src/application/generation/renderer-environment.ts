import type { CreationTaskKey } from '../../shared/ipc-channels'
import { projectSessionContextFromProject } from '../../shared/project-session-context'
import { logFailure } from '../../shared/fail-log'
import { useLLMStore } from '../../stores/llm-store'
import { useProjectStore } from '../../stores/project-store'
import type {
  GenerationCompletionRequest,
  GenerationRuntimeEnvironment,
} from '../../services/generation/generation-runtime'

function resolveEffectiveTaskKey(request: GenerationCompletionRequest): CreationTaskKey {
  if (request.taskKey) return request.taskKey
  if (request.reasoningStage === 'drafting') return 'drafting'
  if (request.reasoningStage === 'review') return 'review'
  if (request.reasoningStage === 'general') return 'assistant'
  if (
    request.purpose.includes('field')
    || request.purpose.includes('core-seed')
    || request.purpose.includes('world-building')
  ) {
    return 'outline'
  }
  return 'planning'
}

/**
 * 渲染层默认生成环境：把当前 LLM/项目 store 快照适配为 services 生成运行时的端口。
 * 真正的流式传输、取消、模型快照与预算执行仍由 generation-runtime/harness 负责。
 */
export function createRendererGenerationRuntimeEnvironment(): GenerationRuntimeEnvironment {
  return {
    snapshotDefaultModelId: (taskKey?: CreationTaskKey) => {
      const store = useLLMStore.getState()
      if (taskKey) {
        const candidate = store.resolveTaskModelId(taskKey)
        if (candidate) return candidate
      }
      return store.defaultModelId
        ?? store.models.find(m => m.purposes?.includes('generation'))?.id
        ?? null
    },
    snapshotCreativeStrategy: () => (
      useProjectStore.getState().currentProject?.novelConfig.creativeStrategy ?? 'auto'
    ),
    snapshotProjectSession: () => (
      projectSessionContextFromProject(useProjectStore.getState().currentProject)
    ),
    snapshotModel: (modelId) => (
      useLLMStore.getState().models.find(model => model.id === modelId) ?? null
    ),
    complete(request) {
      const llmStore = useLLMStore.getState()
      return new Promise((resolve, reject) => {
        let requestId: string | null = null
        let settled = false
        const cleanup = () => request.signal.removeEventListener('abort', cancel)
        const succeed = (completion: Awaited<ReturnType<GenerationRuntimeEnvironment['complete']>>) => {
          if (settled) return
          settled = true
          cleanup()
          resolve(completion)
        }
        const fail = (error?: unknown) => {
          if (settled) return
          settled = true
          cleanup()
          logFailure('Generation', 'stream failed', error, {
            purpose: request.purpose,
            modelId: request.modelId,
          })
          reject(new Error('模型请求失败'))
        }
        const cancel = () => {
          if (requestId) {
            llmStore.cancelGeneration(requestId).catch((cancelError) => {
              logFailure('Generation', 'cancel stream failed', cancelError, {
                purpose: request.purpose,
                requestId,
              })
            })
          }
          fail(request.signal.reason ?? new Error('aborted'))
        }
        request.signal.addEventListener('abort', cancel, { once: true })
        if (request.signal.aborted) {
          cancel()
          return
        }

        const effectiveTaskKey = resolveEffectiveTaskKey(request)

        llmStore.generateStream(
          [...request.messages],
          {
            onDone: (content, usage, finishReason, artifact) => succeed({ content, usage, finishReason, artifact }),
            onError: fail,
          },
          request.modelId,
          {
            projectSession: request.projectSession,
            purpose: request.purpose,
            creativeStrategy: request.creativeStrategy,
            reasoningStage: request.reasoningStage,
            taskKey: effectiveTaskKey,
            maxTokens: request.plan.maxOutputTokens,
            responseFormat: request.plan.responseFormat,
            ...(request.submitTool ? { submitTool: request.submitTool } : {}),
          },
        ).then(id => {
          requestId = id
          if (request.signal.aborted) cancel()
        }).catch(fail)
      })
    },
  }
}
