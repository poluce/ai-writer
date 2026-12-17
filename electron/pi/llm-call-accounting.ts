import type { Usage } from '@earendil-works/pi-ai'

import { LLMHistoryRepository } from '../repositories/llm-repository'

/** Pi 1.10 不再导出 calculateContextTokens；沿用原口径：totalTokens 优先，否则四类 token 之和。 */
function calculateContextTokens(usage: Usage): number {
  return usage.totalTokens || usage.input + usage.output + usage.cacheRead + usage.cacheWrite
}

/** `llm_calls` 记账用的模型身份。 */
export interface AgentCallIdentity {
  modelId: string
  modelName: string
}

interface AgentCallRecord extends AgentCallIdentity {
  usage: Usage | undefined
  errorMessage?: string
}

function logAgentCall(record: AgentCallRecord, startedAt: number, success: boolean): void {
  try {
    LLMHistoryRepository.logCall({
      modelId: record.modelId,
      modelName: record.modelName,
      purpose: 'agent',
      promptTokens: record.usage?.input ?? null,
      completionTokens: record.usage?.output ?? null,
      totalTokens: record.usage ? calculateContextTokens(record.usage) : null,
      durationMs: Math.max(0, Date.now() - startedAt),
      success,
      errorMessage: record.errorMessage,
    })
  } catch (error) {
    console.warn('[AI Writer] Agent LLM call statistics were not recorded.', error)
  }
}

/**
 * 记一次成功的模型请求。
 *
 * `AgentSession` 用 pi-durable 的 `GenerationTask.afterResponse` 钩子记录普通
 * 生成请求，并用 `Models.completeSimple` 代理记录自动压缩摘要请求；两者都把
 * 终态消息的用量记进 `llm_calls`。
 */
export function recordAgentCall(
  identity: AgentCallIdentity,
  usage: Usage | undefined,
  startedAt: number,
  success: boolean,
): void {
  logAgentCall({ ...identity, usage }, startedAt, success)
}

/** 记一次失败的模型请求：提供方错误/中断的终态消息，或未作答的运行结局。 */
export function recordAgentFailure(identity: AgentCallIdentity, errorMessage: string): void {
  logAgentCall({ ...identity, usage: undefined, errorMessage }, Date.now(), false)
}
