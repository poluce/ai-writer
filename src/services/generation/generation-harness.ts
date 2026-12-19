import type {
  LLMFinishReason,
  ModelProfile,
  TokenUsage,
} from '../../shared/ipc-channels'
import type { CreativeStrategy, GenerationReasoningStage } from '../../shared/reasoning-types'
import type { SubmitToolName } from '../../shared/submit-contract'

export type GenerationOutput = 'visible-text' | 'structured-data'

export interface GenerationMessage {
  role: 'system' | 'user' | 'assistant'
  content: string
}

/** A semantic generation contract. Physical provider parameters are deliberately absent. */
export interface GenerationTask {
  purpose: string
  /** Explicit product semantics; omitted stages derive only from output shape. */
  reasoningStage?: GenerationReasoningStage
  output: GenerationOutput
  messages: readonly GenerationMessage[]
  /** One-shot submit_* contract; omitted means legacy visible-text completion. */
  submitTool?: SubmitToolName
  /** Physical request controls belong exclusively to this module's plan. */
  maxTokens?: never
  maxOutputTokens?: never
  responseFormat?: never
  thinking?: never
  plan?: never
}

export interface DefaultModelSnapshot {
  revision: string
  model: Pick<
    ModelProfile,
    'id' | 'provider' | 'protocol' | 'modelName' | 'baseUrl' | 'maxTokens' | 'capabilities'
  >
  endpointFingerprint?: string
  resolvedCapabilities?: ResolvedCapabilityEvidence
}

export interface DefaultModelSource {
  snapshotDefaultModel(): DefaultModelSnapshot | null
}

export type CapabilityEvidenceSource =
  | 'verified-provider-preset'
  | 'pi-ai-model-registry'
  | 'user-operational-cap'
  | 'legacy-profile'
  | 'unknown'

export interface ResolvedCapabilityEvidence {
  contextWindowTokens: number | null
  maxOutputTokens: number
  reasoning: boolean | null
  structuredOutput: boolean | null
  usage: boolean | null
  source: {
    contextWindowTokens: CapabilityEvidenceSource
    maxOutputTokens: CapabilityEvidenceSource
    featureFlags: CapabilityEvidenceSource
  }
}

export interface FrozenGenerationModelIdentity {
  id: string
  configurationRevision: string
  endpointFingerprint: string
}

export interface PhysicalGenerationPlan {
  attempt: number
  output: GenerationOutput
  maxOutputTokens: number
  contextWindowTokens: number | null
  estimatedInputTokens: number
  responseFormat?: { type: 'json_object' }
}

export interface PhysicalGenerationRequest {
  modelId: string
  purpose: string
  creativeStrategy: CreativeStrategy
  reasoningStage: GenerationReasoningStage
  messages: readonly GenerationMessage[]
  plan: Readonly<PhysicalGenerationPlan>
  signal: AbortSignal
  /** One-shot submit_* contract forwarded to the main-process pi-ai path. */
  submitTool?: SubmitToolName
}

export interface ProviderCompletion {
  content: string
  artifact?: Record<string, unknown>
  finishReason?: LLMFinishReason
  usage?: TokenUsage
}

/** The only true-external seam owned by the generation module. */
export interface CompletionPort {
  complete(request: PhysicalGenerationRequest): Promise<ProviderCompletion>
}

export interface GenerationAttemptReceipt {
  /** Safe semantic task label; never contains prompt, output, endpoint, or credentials. */
  purpose?: string
  model: FrozenGenerationModelIdentity
  capabilities: ResolvedCapabilityEvidence
  requestedOutputTokens: number
  finishReason: LLMFinishReason
  usage?: TokenUsage
}

export type GenerationOutcome =
  | {
      status: 'completed'
      content: string
      artifact?: Record<string, unknown>
      finishReason: 'stop'
      receipt: GenerationAttemptReceipt
    }
  | {
      status: 'incomplete'
      content: string
      artifact?: Record<string, unknown>
      finishReason: Exclude<LLMFinishReason, 'stop'>
      receipt: GenerationAttemptReceipt
    }

export interface GenerationExecutionOptions {
  signal?: AbortSignal
}

export interface GenerationSession {
  complete(task: GenerationTask, options?: GenerationExecutionOptions): Promise<GenerationOutcome>
}

export interface GenerationHarness {
  openSession(): GenerationSession
}

export class GenerationHarnessError extends Error {
  constructor(
    readonly code:
      | 'NO_DEFAULT_MODEL'
      | 'INVALID_MODEL_REVISION'
      | 'UNTRUSTED_CAPABILITY_EVIDENCE'
      | 'INVALID_POLICY'
      | 'CANCELLED'
      | 'PROVIDER_REQUEST_FAILED',
    message: string,
  ) {
    super(message)
    this.name = 'GenerationHarnessError'
  }
}

/** Failed physical attempt with a non-sensitive budget receipt for orchestration and audit. */
export class GenerationAttemptError extends GenerationHarnessError {
  constructor(
    code: 'CANCELLED' | 'PROVIDER_REQUEST_FAILED',
    message: string,
    readonly receipt: GenerationAttemptReceipt,
  ) {
    super(code, message)
    this.name = 'GenerationAttemptError'
  }
}

function resolveHarnessReasoningStage(task: GenerationTask): GenerationReasoningStage {
  if (task.reasoningStage) return task.reasoningStage
  if (task.output === 'structured-data') return 'planning'
  return 'drafting'
}

export function safeReceiptPurpose(purpose: string): string {
  return /^[a-z0-9][a-z0-9:_-]{0,127}$/u.test(purpose) ? purpose : 'unknown'
}

function positiveInteger(value: unknown): number | null {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0
    ? value
    : null
}

type GenerationModelDescriptor = DefaultModelSnapshot['model']

function freezeModel(model: GenerationModelDescriptor): Readonly<GenerationModelDescriptor> {
  const clone: GenerationModelDescriptor = {
    id: model.id,
    provider: model.provider,
    protocol: model.protocol,
    modelName: model.modelName,
    baseUrl: model.baseUrl,
    maxTokens: model.maxTokens,
    ...(model.capabilities ? { capabilities: { ...model.capabilities } } : {}),
  }
  if (clone.capabilities) Object.freeze(clone.capabilities)
  return Object.freeze(clone)
}

function normalizedBaseUrl(baseUrl: string): string {
  const trimmed = baseUrl.trim().replace(/\/+$/u, '')
  try {
    const endpoint = new URL(trimmed)
    endpoint.username = ''
    endpoint.password = ''
    endpoint.hash = ''
    endpoint.search = ''
    return endpoint.toString().replace(/\/+$/u, '')
  } catch {
    return trimmed
  }
}

function endpointFingerprint(model: GenerationModelDescriptor): string {
  return [
    model.protocol,
    model.provider,
    normalizedBaseUrl(model.baseUrl),
    model.modelName.trim(),
  ].join('|')
}

function resolveInitialCapabilities(model: Readonly<GenerationModelDescriptor>): ResolvedCapabilityEvidence {
  const legacyMaxOutputTokens = positiveInteger(model.maxTokens)
  const maxOutputTokens = legacyMaxOutputTokens ?? 1
  return {
    contextWindowTokens: null,
    maxOutputTokens,
    reasoning: null,
    structuredOutput: null,
    usage: null,
    source: {
      contextWindowTokens: 'unknown',
      maxOutputTokens: legacyMaxOutputTokens ? 'legacy-profile' : 'unknown',
      featureFlags: 'unknown',
    },
  }
}

function estimateInputTokens(messages: readonly GenerationMessage[]): number {
  let total = 0
  for (const message of messages) {
    const text = message.content
    if (!text) continue
    // CJK characters average ~1.5 - 1.8 tokens in modern BPE tokenizers (DeepSeek, Qwen, Claude, GPT-4o)
    const cjk = (text.match(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu) || []).length
    const other = text.length - cjk
    total += Math.ceil(cjk * 1.6 + other * 0.35)
  }
  return Math.max(1, total)
}

function copyCapabilities(capabilities: ResolvedCapabilityEvidence): ResolvedCapabilityEvidence {
  return {
    ...capabilities,
    source: { ...capabilities.source },
  }
}

export function createGenerationHarness(dependencies: {
  modelSource: DefaultModelSource
  completionPort: CompletionPort
  creativeStrategy?: CreativeStrategy
}): GenerationHarness {
  const { modelSource, completionPort } = dependencies
  const creativeStrategy = dependencies.creativeStrategy ?? 'auto'


  return {
    openSession(): GenerationSession {
      const selected = modelSource.snapshotDefaultModel()
      if (!selected) {
        throw new GenerationHarnessError('NO_DEFAULT_MODEL', '未配置默认生成模型。')
      }
      if (!selected.revision.trim()) {
        throw new GenerationHarnessError('INVALID_MODEL_REVISION', '默认模型配置缺少 revision。')
      }

      const frozenModel = freezeModel(selected.model)
      const frozenIdentity = Object.freeze({
        id: frozenModel.id,
        configurationRevision: selected.revision,
        endpointFingerprint: selected.endpointFingerprint ?? endpointFingerprint(frozenModel),
      })
      const capabilities = selected.resolvedCapabilities
        ? copyCapabilities(selected.resolvedCapabilities)
        : resolveInitialCapabilities(frozenModel)
      let attempts = 0

      const attemptReceipt = (
        purpose: string,
        requestedOutputTokens: number,
        finishReason: LLMFinishReason,
        usage?: TokenUsage,
      ): GenerationAttemptReceipt => ({
        purpose: safeReceiptPurpose(purpose),
        model: { ...frozenIdentity },
        capabilities: copyCapabilities(capabilities),
        requestedOutputTokens,
        finishReason,
        ...(usage ? { usage: { ...usage } } : {}),
      })

      return {
        async complete(
          task: GenerationTask,
          options?: GenerationExecutionOptions,
        ): Promise<GenerationOutcome> {
          if (options?.signal?.aborted) {
            throw new GenerationHarnessError('CANCELLED', '生成请求已取消。')
          }
          const estimatedInputTokens = estimateInputTokens(task.messages)
          // Single-turn requests are bounded by the model's own output capability,
          // never by a workflow-level token budget or by leftover context.
          const maxOutputTokens = capabilities.maxOutputTokens
          const attempt = attempts + 1
          const plan = Object.freeze({
            attempt,
            output: task.output,
            maxOutputTokens,
            contextWindowTokens: capabilities.contextWindowTokens,
            estimatedInputTokens,
            ...(task.output === 'structured-data' && capabilities.structuredOutput === true
              ? { responseFormat: { type: 'json_object' as const } }
              : {}),
          })
          attempts = attempt

          const controller = new AbortController()
          let rejectCancellation: ((reason: Error) => void) | undefined
          const cancellation = new Promise<never>((_resolve, reject) => {
            rejectCancellation = reject
          })
          const cancel = () => {
            controller.abort()
            rejectCancellation?.(new GenerationHarnessError('CANCELLED', '生成请求已取消。'))
          }
          options?.signal?.addEventListener('abort', cancel, { once: true })

          let completion: ProviderCompletion
          try {
            completion = await Promise.race([
              completionPort.complete({
                modelId: frozenModel.id,
                purpose: task.purpose,
                creativeStrategy,
                reasoningStage: resolveHarnessReasoningStage(task),
                messages: task.messages.map(message => Object.freeze({ ...message })),
                plan,
                signal: controller.signal,
                ...(task.submitTool ? { submitTool: task.submitTool } : {}),
              }),
              cancellation,
            ])
          } catch {
            const cancelled = options?.signal?.aborted === true
            throw new GenerationAttemptError(
              cancelled ? 'CANCELLED' : 'PROVIDER_REQUEST_FAILED',
              cancelled ? '生成请求已取消。' : '模型请求失败。',
              attemptReceipt(
                task.purpose,
                maxOutputTokens,
                cancelled ? 'cancelled' : 'error',
                undefined,
              ),
            )
          } finally {
            options?.signal?.removeEventListener('abort', cancel)
          }

          // Missing terminal evidence is never equivalent to a completed
          // creative fact. Provider adapters may preserve omitted values and
          // this seam normalizes them fail-closed.
          const finishReason = completion.finishReason ?? 'unknown'
          const receipt = attemptReceipt(
            task.purpose,
            maxOutputTokens,
            finishReason,
            completion.usage,
          )

          if (finishReason === 'stop') {
            return {
              status: 'completed',
              content: completion.content,
              artifact: completion.artifact,
              finishReason,
              receipt,
            }
          }
          return {
            status: 'incomplete',
            content: completion.content,
            artifact: completion.artifact,
            finishReason,
            receipt,
          }
        },
      }
    },
  }
}
