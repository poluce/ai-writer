import { describe, expect, it } from 'vitest'

import {
  isGenerationModel,
  resolveAnalysisModelError,
  resolveDefaultGenerationModelId,
  resolveGenerationModelSelection,
  resolvePlotTreeModelError,
  selectGenerationModels,
  type LocaleText,
} from '../../../../../../src/components/editor/narrative-thread-editor/narrative-thread-models'
import type { ModelProfile } from '../../../../../../src/shared/ipc-channels'

const textZh: LocaleText = zhCNText => zhCNText
const textEn: LocaleText = (_zhCNText, enUSText) => enUSText

function model(id: string, purposes?: ModelProfile['purposes']): ModelProfile {
  return {
    id,
    name: id.toUpperCase(),
    provider: 'openai',
    protocol: 'openai',
    modelName: id,
    apiKey: 'fixture',
    baseUrl: 'https://example.invalid',
    temperature: 0.7,
    maxTokens: 4096,
    ...(purposes === undefined ? {} : { purposes }),
  } as ModelProfile
}

const GLM = model('glm', ['generation'])
const GROK = model('grok', ['generation', 'refinement'])
const EMBED = model('embed', ['embedding'])
const LEGACY = model('legacy', undefined)

describe('narrative thread model selection helpers', () => {
  it('keeps generation models and legacy profiles while excluding embedding-only models', () => {
    expect(isGenerationModel(GLM)).toBe(true)
    expect(isGenerationModel(GROK)).toBe(true)
    expect(isGenerationModel(EMBED)).toBe(false)
    expect(isGenerationModel(LEGACY)).toBe(true)

    expect(selectGenerationModels([GLM, EMBED, GROK, LEGACY])).toEqual([GLM, GROK, LEGACY])
    expect(selectGenerationModels([])).toEqual([])
    expect(selectGenerationModels([EMBED])).toEqual([])
  })

  it('uses the global default only when it is an eligible generation model', () => {
    const generationModels = [GLM, GROK]

    expect(resolveDefaultGenerationModelId(generationModels, 'grok')).toBe('grok')
    expect(resolveDefaultGenerationModelId(generationModels, 'glm')).toBe('glm')
    expect(resolveDefaultGenerationModelId(generationModels, 'embed')).toBe('glm')
    expect(resolveDefaultGenerationModelId(generationModels, 'removed-model')).toBe('glm')
    expect(resolveDefaultGenerationModelId(generationModels, null)).toBe('glm')
    expect(resolveDefaultGenerationModelId([], 'glm')).toBeNull()
    expect(resolveDefaultGenerationModelId([], null)).toBeNull()
  })

  it('applies a per-analysis override, falls back to the resolved default, and never silently replaces a stale override', () => {
    const generationModels = [GLM, GROK]

    expect(resolveGenerationModelSelection(generationModels, null, 'glm')).toEqual({
      selectedModelId: 'glm',
      selectedModel: GLM,
    })
    expect(resolveGenerationModelSelection(generationModels, 'grok', 'glm')).toEqual({
      selectedModelId: 'grok',
      selectedModel: GROK,
    })
    expect(resolveGenerationModelSelection(generationModels, null, null)).toEqual({
      selectedModelId: null,
      selectedModel: undefined,
    })
    expect(resolveGenerationModelSelection(generationModels, 'removed-model', 'glm')).toEqual({
      selectedModelId: 'removed-model',
      selectedModel: undefined,
    })
    expect(resolveGenerationModelSelection([EMBED], 'glm', 'glm')).toEqual({
      selectedModelId: 'glm',
      selectedModel: undefined,
    })
  })

  it('reports the missing-analysis-model and stale-selection errors in the active locale', () => {
    expect(resolveAnalysisModelError([], undefined, textZh)).toBe('没有已配置且可用于文本生成的模型。请先在设置中添加生成模型。')
    expect(resolveAnalysisModelError([], undefined, textEn)).toBe('No configured model can generate text. Add a generation model in Settings first.')
    expect(resolveAnalysisModelError([GLM], undefined, textZh)).toBe('所选识别模型已不可用，请重新选择。')
    expect(resolveAnalysisModelError([GLM], undefined, textEn)).toBe('The selected analysis model is unavailable. Select another model.')
    expect(resolveAnalysisModelError([GLM], GLM, textZh)).toBe('')
    expect(resolveAnalysisModelError([GLM], GLM, textEn)).toBe('')
  })

  it('reports plot-tree model errors separately while sharing the no-generation-model message', () => {
    const noModel = resolveAnalysisModelError([], undefined, textZh)
    expect(resolvePlotTreeModelError([], undefined, noModel, textZh)).toBe(noModel)
    expect(resolvePlotTreeModelError([], undefined, noModel, textEn)).toBe(noModel)
    expect(resolvePlotTreeModelError([GLM], undefined, '', textZh)).toBe('所选剧情总览模型已不可用，请重新选择。')
    expect(resolvePlotTreeModelError([GLM], undefined, '', textEn)).toBe('The selected plot-tree model is unavailable. Select another model.')
    expect(resolvePlotTreeModelError([GLM], GLM, '', textZh)).toBe('')
    expect(resolvePlotTreeModelError([GLM], GLM, '', textEn)).toBe('')
  })
})
