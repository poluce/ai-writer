import { describe, expect, it } from 'vitest'

import type { NovelConfig, ProjectSessionContext } from '../../../../../../src/shared/ipc-channels'
import {
  buildFieldGenerationContext,
  buildFieldGenerationStep,
  buildFieldGenerationWorkflowContext,
  resolveFillGapsAction,
} from '../../../../../../src/components/editor/novel-config/novel-config-generation'

function config(overrides: Partial<NovelConfig> = {}): NovelConfig {
  return {
    writingLanguage: 'zh-CN',
    genre: '仙侠',
    subGenre: '',
    targetAudience: '男频',
    totalChapters: 100,
    wordsPerChapter: 3000,
    plotStructure: 'freeform',
    narrativePOV: 'third_limited',
    coreOutline: '',
    worldSetting: '',
    goldenFinger: '',
    protagonistProfile: '',
    globalGuidance: '',
    writingStyle: '',
    referenceWorks: '',
    needsGoldenFinger: true,
    ...overrides,
  }
}

const zhText = (zh: string) => zh
const enText = (_zh: string, en: string) => en

describe('novel config generation helpers', () => {
  it('serializes the previous enabled generation steps into the field context', () => {
    const filled = config({
      coreOutline: '大纲',
      worldSetting: '世界',
      goldenFinger: '金手指',
      protagonistProfile: '主角',
      globalGuidance: '规则',
    })
    expect(buildFieldGenerationContext('coreOutline', filled, zhText))
      .toBe('类型 · 目标受众 · 故事结构 · 叙事视角 · 篇幅')
    expect(buildFieldGenerationContext('goldenFinger', filled, zhText))
      .toBe('类型 · 目标受众 · 故事结构 · 叙事视角 · 篇幅 · 核心大纲 · 世界观设定')
    expect(buildFieldGenerationContext('writingStyle', filled, zhText))
      .toBe('类型 · 目标受众 · 故事结构 · 叙事视角 · 篇幅 · 核心大纲 · 世界观设定 · 金手指/核心卖点 · 主角人设 · 全局写作要求')
    expect(buildFieldGenerationContext('writingStyle', filled, enText))
      .toBe('Genre · Audience · Story structure · Point of view · Length · Core outline · World setting · Special advantage / core story engine · Protagonist profile · Global writing guidance')
  })

  it('skips the golden-finger step in context when the project disabled it', () => {
    const disabled = config({ needsGoldenFinger: false, goldenFinger: '不应进入上下文' })
    expect(buildFieldGenerationContext('writingStyle', disabled, zhText))
      .not.toContain('金手指')
    expect(buildFieldGenerationContext('protagonistProfile', disabled, zhText))
      .toBe('类型 · 目标受众 · 故事结构 · 叙事视角 · 篇幅 · 核心大纲 · 世界观设定')
  })

  it('chooses the next gap in generation-chain order', () => {
    expect(resolveFillGapsAction(config())).toEqual({ kind: 'generate', field: 'coreOutline' })
    expect(resolveFillGapsAction(config({ coreOutline: '大纲' })))
      .toEqual({ kind: 'generate', field: 'worldSetting' })
    expect(resolveFillGapsAction(config({
      coreOutline: '大纲',
      worldSetting: '世界',
      goldenFinger: '   ',
    }))).toEqual({ kind: 'generate', field: 'goldenFinger' })
    expect(resolveFillGapsAction(config({
      coreOutline: '大纲',
      worldSetting: '世界',
      goldenFinger: '',
      needsGoldenFinger: false,
    }))).toEqual({ kind: 'generate', field: 'protagonistProfile' })
    expect(resolveFillGapsAction(config({
      coreOutline: '大纲',
      worldSetting: '世界',
      goldenFinger: '金手指',
      protagonistProfile: '主角',
      globalGuidance: '全局',
      writingStyle: '文风',
      referenceWorks: '',
    }))).toEqual({ kind: 'manual-reference' })
    expect(resolveFillGapsAction(config({
      coreOutline: '大纲',
      worldSetting: '世界',
      goldenFinger: '金手指',
      protagonistProfile: '主角',
      globalGuidance: '全局',
      writingStyle: '文风',
      referenceWorks: '参考',
    }))).toEqual({ kind: 'complete' })
  })

  it('builds the generated-field workflow step', () => {
    expect(buildFieldGenerationStep('coreOutline', '核心大纲')).toEqual({
      id: 'step-coreOutline',
      commandId: 'generate-field',
      name: '核心大纲',
      params: {},
    })
    expect(buildFieldGenerationStep('writingStyle', 'Writing style')).toEqual({
      id: 'step-writingStyle',
      commandId: 'generate-field',
      name: 'Writing style',
      params: {},
    })
  })

  it('freezes the project session into a serializable workflow context', () => {
    const projectSession: ProjectSessionContext = {
      projectId: 'project-a',
      projectPath: 'C:\\novels\\project-a',
    }
    const context = buildFieldGenerationWorkflowContext({
      projectSession,
      writingLanguage: 'en-US',
      uiLocale: 'zh-CN',
      generationModelId: 'model-outline',
      runId: 'field-fixed',
    })
    expect(context).toEqual({
      runId: 'field-fixed',
      projectPath: 'C:\\novels\\project-a',
      projectSession,
      writingLanguage: 'en-US',
      uiLocale: 'zh-CN',
      data: {},
      cancelled: false,
      generationModelId: 'model-outline',
    })
    expect(context.projectSession).toBe(projectSession)
    expect(buildFieldGenerationWorkflowContext({
      projectSession,
      writingLanguage: 'zh-CN',
      uiLocale: 'en-US',
      generationModelId: 'model-a',
    }).runId).toMatch(/^field-\d+$/)
  })
})
