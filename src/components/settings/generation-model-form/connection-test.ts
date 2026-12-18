/**
 * 单模型连通性测试的请求映射与结果汇总。
 *
 * 测试请求以渠道档案为基底、覆盖行内模型配置，不把行内参数写回档案；
 * 汇总只描述通过/失败分布，具体文案与 toast 由测试 hook 负责。
 */
import type { ModelProfile } from '../../../shared/ipc-channels'
import type { ChannelModelRow } from '../generation-model-settings-shared'

export function buildConnectionTestRequest(model: ModelProfile, row: ChannelModelRow): ModelProfile {
  const targetModelName = (row.modelName ?? '').trim()
  const targetName = (row.name ?? '').trim()
  return {
    ...model,
    modelName: targetModelName,
    name: targetName || targetModelName,
    temperature: row.temperature ?? 0.7,
    maxTokens: row.maxOutputTokens ?? 4096,
    capabilities: {
      reasoning: model.capabilities?.reasoning ?? false,
      structuredOutput: model.capabilities?.structuredOutput ?? false,
      usage: model.capabilities?.usage ?? false,
      ...(model.capabilities?.toolCalling !== undefined ? { toolCalling: model.capabilities.toolCalling } : {}),
      ...(model.capabilities?.reasoningAdapter ? { reasoningAdapter: model.capabilities.reasoningAdapter } : {}),
      contextWindowTokens: row.contextWindowTokens ?? null,
      maxOutputTokens: row.maxOutputTokens ?? 4096,
    },
  }
}

export type ConnectionTestOutcome = 'all-passed' | 'partial' | 'all-failed'

export interface ConnectionTestSummary {
  passedCount: number
  failedCount: number
  totalCount: number
  outcome: ConnectionTestOutcome
}

export function summarizeConnectionTestResults(results: readonly boolean[]): ConnectionTestSummary {
  const totalCount = results.length
  const passedCount = results.filter(Boolean).length
  let outcome: ConnectionTestOutcome = 'all-failed'
  if (passedCount === totalCount) outcome = 'all-passed'
  else if (passedCount > 0) outcome = 'partial'
  return {
    passedCount,
    failedCount: totalCount - passedCount,
    totalCount,
    outcome,
  }
}
