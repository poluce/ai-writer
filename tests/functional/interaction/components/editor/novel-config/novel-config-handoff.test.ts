import { describe, expect, it } from 'vitest'

import type { NovelConfig } from '../../../../../../src/shared/ipc-channels'
import {
  buildNovelConfigContextHint,
  resolveFillGapsAction,
} from '../../../../../../src/components/editor/novel-config/novel-config-handoff'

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

describe('novel config assistant handoff helpers', () => {
  it('describes which existing settings the main assistant should read for a field', () => {
    const filled = config({
      coreOutline: '大纲',
      worldSetting: '世界',
      goldenFinger: '金手指',
      protagonistProfile: '主角',
      globalGuidance: '规则',
    })
    expect(buildNovelConfigContextHint('coreOutline', filled, zhText))
      .toBe('类型 · 目标受众 · 故事结构 · 叙事视角 · 篇幅')
    expect(buildNovelConfigContextHint('goldenFinger', filled, zhText))
      .toBe('类型 · 目标受众 · 故事结构 · 叙事视角 · 篇幅 · 核心大纲 · 世界观 / 初始设定')
    expect(buildNovelConfigContextHint('writingStyle', filled, zhText))
      .toBe('类型 · 目标受众 · 故事结构 · 叙事视角 · 篇幅 · 核心大纲 · 世界观 / 初始设定 · 金手指 / 核心卖点 · 主角人设 · 全局写作要求')
    expect(buildNovelConfigContextHint('writingStyle', filled, enText))
      .toBe('Genre · Audience · Story structure · Point of view · Length · Core outline · World / initial setting · Protagonist advantage / core hook · Protagonist profile · Global writing guidance')
  })

  it('skips the golden-finger step in the context hint when the project disabled it', () => {
    const disabled = config({ needsGoldenFinger: false, goldenFinger: '不应进入上下文' })
    expect(buildNovelConfigContextHint('writingStyle', disabled, zhText))
      .not.toContain('金手指')
    expect(buildNovelConfigContextHint('protagonistProfile', disabled, zhText))
      .toBe('类型 · 目标受众 · 故事结构 · 叙事视角 · 篇幅 · 核心大纲 · 世界观 / 初始设定')
  })

  it('chooses the next empty field to send to the assistant', () => {
    expect(resolveFillGapsAction(config())).toEqual({ kind: 'handoff', field: 'coreOutline' })
    expect(resolveFillGapsAction(config({ coreOutline: '大纲' })))
      .toEqual({ kind: 'handoff', field: 'worldSetting' })
    expect(resolveFillGapsAction(config({
      coreOutline: '大纲',
      worldSetting: '世界',
      goldenFinger: '   ',
    }))).toEqual({ kind: 'handoff', field: 'goldenFinger' })
    expect(resolveFillGapsAction(config({
      coreOutline: '大纲',
      worldSetting: '世界',
      goldenFinger: '',
      needsGoldenFinger: false,
    }))).toEqual({ kind: 'handoff', field: 'protagonistProfile' })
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
})
