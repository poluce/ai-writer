import { useEffect, useState } from 'react'

import { useLLMStore } from '../../../stores/llm-store'
import { useI18n } from '../../i18n/use-i18n'
import {
  resolveAnalysisModelError,
  resolveDefaultGenerationModelId,
  resolveGenerationModelSelection,
  resolvePlotTreeModelError,
  selectGenerationModels,
} from './narrative-thread-models'

/**
 * Owns model-store subscription and the editor's two transient per-analysis
 * overrides. Neither override writes back to the global default model.
 */
export function useNarrativeThreadModels() {
  const { text } = useI18n()
  const models = useLLMStore(state => state.models)
  const defaultModelId = useLLMStore(state => state.defaultModelId)
  const loadedModels = useLLMStore(state => state.loaded)
  const loadModels = useLLMStore(state => state.loadModels)
  const [aiModelId, setAiModelId] = useState<string | null>(null)
  const [plotModelId, setPlotModelId] = useState<string | null>(null)

  useEffect(() => {
    if (!loadedModels) void loadModels()
  }, [loadModels, loadedModels])

  const generationModels = selectGenerationModels(models)
  const fallbackModelId = resolveDefaultGenerationModelId(generationModels, defaultModelId)
  const analysisSelection = resolveGenerationModelSelection(generationModels, aiModelId, fallbackModelId)
  const plotSelection = resolveGenerationModelSelection(generationModels, plotModelId, fallbackModelId)
  const modelSelectionError = resolveAnalysisModelError(generationModels, analysisSelection.selectedModel, text)
  const plotModelSelectionError = resolvePlotTreeModelError(
    generationModels,
    plotSelection.selectedModel,
    modelSelectionError,
    text,
  )

  return {
    generationModels,
    fallbackModelId,
    selectedModelId: analysisSelection.selectedModelId,
    selectedModel: analysisSelection.selectedModel,
    setAiModelId,
    setPlotModelId,
    selectedPlotModel: plotSelection.selectedModel,
    modelSelectionError,
    plotModelSelectionError,
  }
}
