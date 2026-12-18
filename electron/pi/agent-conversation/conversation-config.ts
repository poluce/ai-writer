import { isAssistantThinkingLevel, type AssistantThinkingLevel } from '../../../src/shared/agent-runtime'
import { isAssistantType, type AssistantType } from '../../../src/shared/agent-conversation-archive'
import type { ModelProfile } from '../../../src/shared/ipc-channels'
import { normalizeModelProfiles } from '../../../src/shared/model-profile'
import { MODELS_CONFIG_PATH, readJsonFile } from '../../utils/config-utils'
import { AGENT_LANE_NAME } from '../agent-session-store'
import type { DurableConversationValues } from '../durable-conversation-store'
import { isRecord } from './value-guards'

export interface ResolvedConversationConfig {
  modelId: string | null
  thinkingLevel: AssistantThinkingLevel | null
  assistantType?: AssistantType
}

/** 可注入的配置来源；默认读取全局 models.json，测试可传纯内存档案。 */
export interface ConversationConfigDependencies {
  loadModelProfiles?: () => readonly ModelProfile[]
}

function readConfiguredModelProfiles(): readonly ModelProfile[] {
  return normalizeModelProfiles(readJsonFile<unknown[]>(MODELS_CONFIG_PATH, []))
}

/**
 * 把旧 lane 配置里的 provider `modelName` 映射回 Vela 的 `ModelProfile.id`：
 * 先按 id 精确匹配，再按 modelName + provider 匹配，最后忽略 provider 按 modelName 匹配；
 * 都找不到时保留原始 modelId（与旧 store 的宽松回退一致）。
 */
export function resolveConversationModelId(
  rawModelId: string,
  provider: string | undefined,
  models: readonly ModelProfile[],
): string {
  const matched = models.find(m => m.id === rawModelId)
    ?? models.find(m => m.modelName === rawModelId && (!provider || m.provider === provider))
    ?? models.find(m => m.modelName === rawModelId)
  return matched ? matched.id : rawModelId
}

/**
 * 从侧车 `values` 解析会话配置：优先 `vela/session-config`（权威快照），
 * 缺 modelId/thinkingLevel 时回退旧 `pi.lane.config/main`，并按旧逻辑用
 * `normalizeModelProfiles` 把 provider 的 modelName 映射回 Vela 的 ModelProfile.id。
 *
 * 纯计算入口（文件读取可由 `deps.loadModelProfiles` 替换）；配置缺失、损坏或模型配置
 * 读不出来时保持默认值/原始 modelId，不影响会话本身展示。
 */
export function resolveConversationConfig(
  values: DurableConversationValues | undefined,
  deps: ConversationConfigDependencies = {},
): ResolvedConversationConfig {
  let modelId: string | null = null
  let thinkingLevel: AssistantThinkingLevel | null = null
  let storedAssistantType: AssistantType | undefined
  try {
    const velaBucket = values && Object.prototype.hasOwnProperty.call(values, 'vela') ? values.vela : undefined
    const velaVal = velaBucket && Object.prototype.hasOwnProperty.call(velaBucket, 'session-config')
      ? velaBucket['session-config']
      : undefined
    if (isRecord(velaVal)) {
      if (typeof velaVal.modelId === 'string' && velaVal.modelId) modelId = velaVal.modelId
      if (typeof velaVal.thinkingLevel === 'string' && isAssistantThinkingLevel(velaVal.thinkingLevel)) {
        thinkingLevel = velaVal.thinkingLevel
      }
      if (isAssistantType(velaVal.assistantType)) storedAssistantType = velaVal.assistantType
    }

    if (!modelId || !thinkingLevel) {
      const laneBucket = values && Object.prototype.hasOwnProperty.call(values, 'pi.lane.config')
        ? values['pi.lane.config']
        : undefined
      const laneVal = laneBucket && Object.prototype.hasOwnProperty.call(laneBucket, AGENT_LANE_NAME)
        ? laneBucket[AGENT_LANE_NAME]
        : undefined
      if (isRecord(laneVal)) {
        if (typeof laneVal.thinkingLevel === 'string' && isAssistantThinkingLevel(laneVal.thinkingLevel)) {
          if (!thinkingLevel) thinkingLevel = laneVal.thinkingLevel
        }
        const laneModel = isRecord(laneVal.model) ? laneVal.model : undefined
        if (!modelId && laneModel && typeof laneModel.modelId === 'string' && laneModel.modelId) {
          const rawModelId = laneModel.modelId
          const provider = typeof laneModel.provider === 'string' ? laneModel.provider : undefined
          let models: readonly ModelProfile[] = []
          try {
            models = (deps.loadModelProfiles ?? readConfiguredModelProfiles)()
          } catch {
            models = []
          }
          modelId = resolveConversationModelId(rawModelId, provider, models)
        }
      }
    }
  } catch {
    // 配置缺失或损坏时保持默认值；不影响会话本身展示。
  }
  return {
    modelId,
    thinkingLevel,
    ...(storedAssistantType !== undefined ? { assistantType: storedAssistantType } : {}),
  }
}
