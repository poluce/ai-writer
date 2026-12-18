import type { ModelProfile } from '../../../shared/ipc-channels'

export type LocaleText = (zhCNText: string, enUSText: string) => string

/** Legacy model profiles without a `purposes` list remain eligible for text generation. */
export function isGenerationModel(model: ModelProfile): boolean {
  return Array.isArray(model?.purposes)
    ? model.purposes.includes('generation')
    : true
}

export function selectGenerationModels(models: ModelProfile[]): ModelProfile[] {
  return models.filter(isGenerationModel)
}

export function resolveDefaultGenerationModelId(
  generationModels: ModelProfile[],
  defaultModelId: string | null,
): string | null {
  return generationModels.some(model => model.id === defaultModelId)
    ? defaultModelId
    : generationModels[0]?.id ?? null
}

export interface GenerationModelSelection {
  selectedModelId: string | null
  selectedModel: ModelProfile | undefined
}

/**
 * A per-analysis override wins even if it has become stale; callers surface
 * the unavailable-selection error instead of silently switching models.
 */
export function resolveGenerationModelSelection(
  generationModels: ModelProfile[],
  requestedModelId: string | null,
  fallbackModelId: string | null,
): GenerationModelSelection {
  const selectedModelId = requestedModelId ?? fallbackModelId
  return {
    selectedModelId,
    selectedModel: generationModels.find(model => model.id === selectedModelId),
  }
}

export function resolveAnalysisModelError(
  generationModels: ModelProfile[],
  selectedModel: ModelProfile | undefined,
  text: LocaleText,
): string {
  if (generationModels.length === 0) {
    return text(
      '没有已配置且可用于文本生成的模型。请先在设置中添加生成模型。',
      'No configured model can generate text. Add a generation model in Settings first.',
    )
  }
  if (!selectedModel) {
    return text(
      '所选识别模型已不可用，请重新选择。',
      'The selected analysis model is unavailable. Select another model.',
    )
  }
  return ''
}

export function resolvePlotTreeModelError(
  generationModels: ModelProfile[],
  selectedPlotModel: ModelProfile | undefined,
  analysisModelError: string,
  text: LocaleText,
): string {
  if (generationModels.length === 0) return analysisModelError
  if (!selectedPlotModel) {
    return text(
      '所选剧情总览模型已不可用，请重新选择。',
      'The selected plot-tree model is unavailable. Select another model.',
    )
  }
  return ''
}
