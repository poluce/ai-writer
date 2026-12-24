import { describe, expect, it } from 'vitest'

import type { NovelConfig } from '../../../../../../src/shared/ipc-channels'
import {
  buildNovelConfigFieldPatch,
  buildCoordinateSummary,
  formatFieldSize,
  hasFieldContent,
  isCustomAudienceOption,
  isCustomGenreOption,
  localizeFactsForLocale,
  navigationSectionIds,
  normalizeTotalChaptersOnBlur,
  normalizeWordsPerChapterOnBlur,
  parseNumericFieldInput,
  resolveActiveSectionId,
  resolveScopeSectionId,
  resolveDormantThreshold,
  resolveGoldenFingerEnabled,
  resolveNarrativePOVSelection,
  resolvePlotStructureSelection,
  resolveWritingLanguageSelection,
  summarizeNovelConfigProgress,
} from '../../../../../../src/components/editor/novel-config/novel-config-model'

function baseConfig(overrides: Partial<NovelConfig> = {}): NovelConfig {
  return {
    writingLanguage: 'zh-CN',
    genre: '仙侠',
    subGenre: '修仙',
    targetAudience: '男频',
    totalChapters: 100,
    wordsPerChapter: 3000,
    plotStructure: 'freeform',
    narrativePOV: 'third_limited',
    coreOutline: '核心大纲',
    worldSetting: '世界规则',
    goldenFinger: '金手指',
    protagonistProfile: '主角人设',
    globalGuidance: '',
    writingStyle: '',
    referenceWorks: '',
    needsGoldenFinger: true,
    ...overrides,
  }
}

describe('novel config presentation model', () => {
  it('detects filled prose without counting whitespace', () => {
    expect(hasFieldContent(undefined)).toBe(false)
    expect(hasFieldContent(null)).toBe(false)
    expect(hasFieldContent('')).toBe(false)
    expect(hasFieldContent('  \n\t ')).toBe(false)
    expect(hasFieldContent(' 正文 ')).toBe(true)
  })

  it('formats prose size by locale while ignoring whitespace', () => {
    expect(formatFieldSize('', 'zh-CN')).toBe('')
    expect(formatFieldSize(' \n\t', 'en-US')).toBe('')
    expect(formatFieldSize('一二 三\n四', 'zh-CN')).toBe('4 字')
    expect(formatFieldSize('a b\nc d', 'en-US')).toBe('4 chars')
    expect(formatFieldSize('abcd', 'en-US')).toBe('4 chars')
    expect(formatFieldSize('a b', 'fr-FR')).toBe('2 chars')
  })

  it('serializes a typed single-field patch without touching other keys', () => {
    expect(buildNovelConfigFieldPatch('coreOutline', '新大纲')).toEqual({ coreOutline: '新大纲' })
    expect(buildNovelConfigFieldPatch('needsGoldenFinger', false)).toEqual({ needsGoldenFinger: false })
    expect(buildNovelConfigFieldPatch('totalChapters', 120)).toEqual({ totalChapters: 120 })
    expect(Object.keys(buildNovelConfigFieldPatch('genre', '科幻'))).toEqual(['genre'])
  })

  it('parses numeric inputs the same way as the controlled form fields', () => {
    expect(parseNumericFieldInput('')).toBe('')
    expect(parseNumericFieldInput('12')).toBe(12)
    expect(parseNumericFieldInput('1200')).toBe(1200)
    expect(parseNumericFieldInput('12.9')).toBe(12)
    expect(parseNumericFieldInput('-4')).toBe(-4)
    expect(parseNumericFieldInput('4abc')).toBe(4)
  })

  it('restores chapter-count defaults only when the blurred value is invalid', () => {
    expect(normalizeTotalChaptersOnBlur(0)).toBe(100)
    expect(normalizeTotalChaptersOnBlur('')).toBe(100)
    expect(normalizeTotalChaptersOnBlur(undefined)).toBe(100)
    expect(normalizeTotalChaptersOnBlur(-3)).toBe(100)
    expect(normalizeTotalChaptersOnBlur(1)).toBeNull()
    expect(normalizeTotalChaptersOnBlur(100)).toBeNull()
    expect(normalizeTotalChaptersOnBlur(250)).toBeNull()
  })

  it('restores words-per-chapter defaults only when the blurred value is invalid', () => {
    expect(normalizeWordsPerChapterOnBlur(0)).toBe(3000)
    expect(normalizeWordsPerChapterOnBlur('')).toBe(3000)
    expect(normalizeWordsPerChapterOnBlur(undefined)).toBe(3000)
    expect(normalizeWordsPerChapterOnBlur(99)).toBe(3000)
    expect(normalizeWordsPerChapterOnBlur(100)).toBeNull()
    expect(normalizeWordsPerChapterOnBlur(3000)).toBeNull()
  })

  it('resolves optional golden-finger and dormant-threshold settings safely', () => {
    expect(resolveGoldenFingerEnabled(null)).toBe(true)
    expect(resolveGoldenFingerEnabled(baseConfig({ needsGoldenFinger: undefined }))).toBe(true)
    expect(resolveGoldenFingerEnabled(baseConfig({ needsGoldenFinger: true }))).toBe(true)
    expect(resolveGoldenFingerEnabled(baseConfig({ needsGoldenFinger: false }))).toBe(false)

    expect(resolveDormantThreshold(null)).toBe(3)
    expect(resolveDormantThreshold(baseConfig({ narrativeThreadDormantChapterThreshold: 9 }))).toBe(9)
    expect(resolveDormantThreshold(baseConfig({ narrativeThreadDormantChapterThreshold: 0 }))).toBe(1)
    expect(resolveDormantThreshold(baseConfig({ narrativeThreadDormantChapterThreshold: 99 }))).toBe(50)
    expect(resolveDormantThreshold(baseConfig({ narrativeThreadDormantChapterThreshold: 4.8 }))).toBe(4)
    expect(resolveDormantThreshold(baseConfig({ narrativeThreadDormantChapterThreshold: Number.NaN }))).toBe(3)
  })

  it('summarizes completion over the visible checklist including the optional golden finger', () => {
    const enabled = summarizeNovelConfigProgress(baseConfig({ goldenFinger: '金手指' }))
    expect(enabled.goldenFingerEnabled).toBe(true)
    expect(enabled.trackedFields.map(field => field.key)).toEqual([
      'coreOutline',
      'worldSetting',
      'goldenFinger',
      'protagonistProfile',
      'globalGuidance',
      'writingStyle',
    ])
    expect(enabled.filledCount).toBe(4)
    expect(enabled.missingFields.map(field => field.label)).toEqual([
      ['写作要求', 'Writing rules'],
      ['文风配置', 'Writing style'],
    ])
    expect(enabled.completionPercent).toBe(67)

    const disabled = summarizeNovelConfigProgress(baseConfig({
      needsGoldenFinger: false,
      goldenFinger: '保留但不展示',
      globalGuidance: '规则',
      writingStyle: '文风',
      referenceWorks: '',
    }))
    expect(disabled.goldenFingerEnabled).toBe(false)
    expect(disabled.trackedFields.map(field => field.key)).toEqual([
      'coreOutline',
      'worldSetting',
      'protagonistProfile',
      'globalGuidance',
      'writingStyle',
    ])
    expect(disabled.filledCount).toBe(5)
    expect(disabled.missingFields).toEqual([])
    expect(disabled.completionPercent).toBe(100)
  })

  it('counts writing rules and writing style as required settings fields', () => {
    const progress = summarizeNovelConfigProgress(baseConfig({
      globalGuidance: '规则',
      writingStyle: '文风',
    }))
    expect(progress.missingFields).toEqual([])
    expect(progress.filledCount).toBe(6)
    expect(progress.completionPercent).toBe(100)
  })

  it('returns an empty completion summary when no config is loaded', () => {
    expect(summarizeNovelConfigProgress(null)).toEqual({
      goldenFingerEnabled: true,
      trackedFields: [],
      filledCount: 0,
      missingFields: [],
      completionPercent: 0,
    })
  })

  it('localizes project facts in the interface locale and preserves custom values', () => {
    expect(localizeFactsForLocale(null, 'zh-CN')).toEqual({
      genre: '',
      targetAudience: '',
      plotStructure: '',
      narrativePOV: '',
    })
    expect(localizeFactsForLocale(baseConfig(), 'zh-CN')).toEqual({
      genre: '仙侠',
      targetAudience: '男频',
      plotStructure: '自由结构',
      narrativePOV: '第三人称有限',
    })
    expect(localizeFactsForLocale(baseConfig(), 'en-US')).toEqual({
      genre: 'Xianxia',
      targetAudience: 'Male-oriented',
      plotStructure: 'Freeform',
      narrativePOV: 'Third-person limited',
    })
    expect(localizeFactsForLocale(baseConfig({
      genre: 'Contemporary Romance',
      targetAudience: 'Adult readers',
    }), 'en-US')).toMatchObject({
      genre: 'Contemporary Romance',
      targetAudience: 'Adult readers',
    })
  })

  it('groups the header coordinates in form order and drops empty groups', () => {
    expect(buildCoordinateSummary(null, 'zh-CN', (zh, en) => zh || en)).toEqual([])
    expect(buildCoordinateSummary(baseConfig(), 'zh-CN', (zh, en) => (zh || en))).toEqual([
      { key: 'genre', label: ['类型', 'Genre'], text: '仙侠 / 修仙' },
      { key: 'audience', label: ['受众', 'Audience'], text: '男频' },
      { key: 'structure', label: ['结构', 'Structure'], text: '自由结构' },
      { key: 'pov', label: ['视角', 'POV'], text: '第三人称有限' },
      { key: 'language', label: ['语言', 'Language'], text: '简体中文' },
      { key: 'length', label: ['篇幅', 'Length'], text: '100 章 · 每章至少 3000 字' },
    ])
    expect(buildCoordinateSummary(
      baseConfig({ writingLanguage: 'en-US', totalChapters: 0, wordsPerChapter: 0, subGenre: '' }),
      'en-US',
      (zh, en) => en || zh,
    )).toEqual([
      { key: 'genre', label: ['类型', 'Genre'], text: 'Xianxia' },
      { key: 'audience', label: ['受众', 'Audience'], text: 'Male-oriented' },
      { key: 'structure', label: ['结构', 'Structure'], text: 'Freeform' },
      { key: 'pov', label: ['视角', 'POV'], text: 'Third-person limited' },
      { key: 'language', label: ['语言', 'Language'], text: 'English' },
    ])
    expect(buildCoordinateSummary(
      baseConfig({ writingLanguage: 'zh-CN' }),
      'en-US',
      (zh, en) => en || zh,
    ).find(group => group.key === 'language')?.text).toBe('Simplified Chinese')
  })

  it('builds the scroll-spy anchor order with and without the golden finger', () => {
    expect(navigationSectionIds(true)).toEqual([
      'novel-settings-core',
      'novel-settings-world',
      'novel-settings-golden',
      'novel-settings-protagonist',
      'novel-settings-global',
      'novel-settings-style',
    ])
    expect(navigationSectionIds(false)).toEqual([
      'novel-settings-core',
      'novel-settings-world',
      'novel-settings-protagonist',
      'novel-settings-global',
      'novel-settings-style',
    ])
  })

  it('resolves the active section at the 96px document threshold', () => {
    const sectionIds = navigationSectionIds(true)
    const sectionTops = {
      'novel-settings-core': 10,
      'novel-settings-world': 200,
      'novel-settings-golden': 400,
      'novel-settings-protagonist': 700,
      'novel-settings-global': 1000,
      'novel-settings-style': 1300,
    }
    const base = {
      current: 'novel-settings-core',
      sectionIds,
      sectionTops,
      containerTop: 0,
      scrollTop: 0,
      clientHeight: 600,
      scrollHeight: 2000,
    }
    expect(resolveActiveSectionId(base)).toBe('novel-settings-core')
    expect(resolveActiveSectionId({ ...base, sectionTops: { ...sectionTops, 'novel-settings-world': 90 } }))
      .toBe('novel-settings-world')
    expect(resolveActiveSectionId({ ...base, sectionTops: { ...sectionTops, 'novel-settings-world': 97 } }))
      .toBe('novel-settings-core')
    expect(resolveActiveSectionId({ ...base, containerTop: 120, sectionTops: { ...sectionTops, 'novel-settings-world': 210 } }))
      .toBe('novel-settings-world')
    expect(resolveActiveSectionId({ ...base, scrollTop: 1400, scrollHeight: 2000, sectionTops: {} }))
      .toBe('novel-settings-style')
    expect(resolveActiveSectionId({ ...base, sectionTops: { 'novel-settings-core': null, 'novel-settings-world': undefined } }))
      .toBe('novel-settings-core')
    expect(resolveActiveSectionId({ ...base, sectionIds: [] })).toBe('novel-settings-core')
  })

  it('keeps the current section title pinned until the next section reaches the top', () => {
    const sectionIds = navigationSectionIds(true)
    const sectionTops = {
      'novel-settings-core': -200,
      'novel-settings-world': 40,
      'novel-settings-golden': 400,
      'novel-settings-protagonist': 700,
      'novel-settings-global': 1000,
      'novel-settings-style': 1300,
    }
    const base = {
      current: 'novel-settings-core',
      sectionIds,
      sectionTops,
      containerTop: 0,
      scrollTop: 200,
      clientHeight: 600,
      scrollHeight: 2000,
    }
    expect(resolveScopeSectionId(base)).toBe('novel-settings-core')
    expect(resolveScopeSectionId({ ...base, sectionTops: { ...sectionTops, 'novel-settings-world': 2 } }))
      .toBe('novel-settings-world')
    expect(resolveScopeSectionId({ ...base, sectionTops: { ...sectionTops, 'novel-settings-world': 3 } }))
      .toBe('novel-settings-core')
  })

  it('validates coordinate select values and keeps unknown options visible', () => {
    for (const value of ['three_act', 'heros_journey', 'save_the_cat', 'kishotenketsu', 'multi_thread', 'freeform'] as const) {
      expect(resolvePlotStructureSelection(value)).toBe(value)
    }
    expect(resolvePlotStructureSelection('unknown')).toBe('three_act')
    for (const value of ['first_person', 'third_limited', 'third_omniscient', 'multi_pov'] as const) {
      expect(resolveNarrativePOVSelection(value)).toBe(value)
    }
    expect(resolveNarrativePOVSelection('')).toBe('third_limited')
    expect(resolveWritingLanguageSelection('en-US')).toBe('en-US')
    expect(resolveWritingLanguageSelection('zh-CN')).toBe('zh-CN')
    expect(resolveWritingLanguageSelection('fr-FR')).toBe('zh-CN')

    expect(isCustomGenreOption('')).toBe(false)
    expect(isCustomGenreOption('仙侠')).toBe(false)
    expect(isCustomGenreOption('Contemporary Romance')).toBe(true)
    expect(isCustomAudienceOption('')).toBe(false)
    expect(isCustomAudienceOption('男频')).toBe(false)
    expect(isCustomAudienceOption('Adult readers interested in realistic relationships')).toBe(true)
  })
})
