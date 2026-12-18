/**
 * 服务商预设查询与切换的纯映射。
 *
 * 能力与默认值只来自共享 ProviderPreset 数据，表单不复制一份映射。
 */
import type { ModelProfile } from '../../../shared/ipc-channels'
import type { ModelCapabilities, ProviderPreset } from '../../../shared/provider-presets'

export function findProviderPreset(
  presets: readonly ProviderPreset[],
  provider: string,
): ProviderPreset | undefined {
  // Matches the original form's preset map lookup (last duplicate wins).
  return new Map(presets.map((preset) => [preset.provider, preset])).get(provider)
}

export function capabilitiesForPresetModel(
  presets: readonly ProviderPreset[],
  provider: string,
  modelName: string,
  isEmbedding: boolean,
): ModelCapabilities | undefined {
  const preset = findProviderPreset(presets, provider)
  if (isEmbedding) return preset?.embeddingModelCapabilities?.[modelName]
  return preset?.models.find((candidate) => candidate.name === modelName)?.capabilities
}

/**
 * 切换服务商：从预设填入 baseUrl / protocol，并把模型名重置为该服务商的
 * 第一个预设模型（向量模型取第一个向量模型）。模型行与渠道名称保持不变。
 */
export function applyProviderSelection(
  model: ModelProfile,
  provider: ModelProfile['provider'],
  presets: readonly ProviderPreset[],
  isEmbedding: boolean,
): ModelProfile {
  const preset = findProviderPreset(presets, provider)
  const firstModel = isEmbedding ? null : (preset?.models[0] ?? null)
  const defaultModelName = isEmbedding
    ? (preset?.embeddingModels[0] ?? '')
    : (firstModel?.name ?? '')
  const capabilities = isEmbedding
    ? preset?.embeddingModelCapabilities?.[defaultModelName]
    : firstModel?.capabilities
  return {
    ...model,
    provider,
    protocol: (preset?.protocol ?? 'openai') as 'openai' | 'gemini',
    baseUrl: preset?.baseUrl ?? '',
    modelName: defaultModelName,
    maxTokens: capabilities?.maxOutputTokens ?? firstModel?.maxTokens ?? 4096,
    capabilities: capabilities ? { ...capabilities } : undefined,
  }
}
