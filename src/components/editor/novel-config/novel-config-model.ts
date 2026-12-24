import type { NovelConfig } from '../../../shared/ipc-channels'
import { AUDIENCE_EN, localizeNovelConfigFacts } from '../../../shared/novel-config-localization'
import { isGoldenFingerEnabled } from '../../../shared/novel-config-fields'
import { resolveNarrativeThreadDormantThreshold } from '../../../shared/narrative-thread'
import { resolveWritingLanguage, type WritingLanguage } from '../../../shared/writing-language'
import type { I18nLocale, I18nText } from '../../i18n/use-i18n'
import {
  DEFAULT_TOTAL_CHAPTERS,
  DEFAULT_WORDS_PER_CHAPTER,
  FIELD_META,
  GENRES,
  NOVEL_CONFIG_FIELD_IDS,
  type ProseFieldKey,
} from './novel-config-content'

export const PLOT_STRUCTURE_VALUES: readonly NovelConfig['plotStructure'][] = [
  'three_act',
  'heros_journey',
  'save_the_cat',
  'kishotenketsu',
  'multi_thread',
  'freeform',
]

export const NARRATIVE_POV_VALUES: readonly NovelConfig['narrativePOV'][] = [
  'first_person',
  'third_limited',
  'third_omniscient',
  'multi_pov',
]

export interface TrackedNovelConfigField {
  key: ProseFieldKey
  label: readonly [string, string]
  filled: boolean
}

export interface NovelConfigProgress {
  goldenFingerEnabled: boolean
  trackedFields: TrackedNovelConfigField[]
  filledCount: number
  missingFields: TrackedNovelConfigField[]
  completionPercent: number
}

export interface LocalizedNovelConfigFacts {
  genre: string
  targetAudience: string
  plotStructure: string
  narrativePOV: string
}

const EMPTY_LOCALIZED_FACTS: LocalizedNovelConfigFacts = {
  genre: '',
  targetAudience: '',
  plotStructure: '',
  narrativePOV: '',
}

/** 空白判定：只有去除首尾空白后仍有内容才算已填写。 */
export function hasFieldContent(value: string | null | undefined): boolean {
  return Boolean(value?.trim())
}

/** 正文字数提示：忽略所有空白后按界面语言格式化。 */
export function formatFieldSize(value: string, locale: string): string {
  const count = value.replace(/\s+/g, '').length
  if (count === 0) return ''
  if (locale === 'zh-CN') return `${count.toLocaleString('zh-CN')} 字`
  return `${count.toLocaleString('en-US')} chars`
}

/** 把单字段编辑序列化为项目 store 接受的局部 NovelConfig patch。 */
export function buildNovelConfigFieldPatch<K extends keyof NovelConfig>(
  key: K,
  value: NovelConfig[K],
): Pick<NovelConfig, K> {
  return { [key]: value } as Pick<NovelConfig, K>
}

/** 数字输入框的即时值：空串保持为空，其余沿用 parseInt 语义。 */
export function parseNumericFieldInput(raw: string): number | '' {
  return raw === '' ? '' : parseInt(raw)
}

/**
 * 总章数失焦校验：无效或小于 1 时恢复默认值。
 * 返回 null 表示当前值无需改写。
 */
export function normalizeTotalChaptersOnBlur(value: number | '' | undefined): number | null {
  const parsed = Number(value)
  if (!parsed || parsed < 1) return DEFAULT_TOTAL_CHAPTERS
  return null
}

/**
 * 每章字数失焦校验：无效或小于 100 时恢复默认值。
 * 返回 null 表示当前值无需改写。
 */
export function normalizeWordsPerChapterOnBlur(value: number | '' | undefined): number | null {
  const parsed = Number(value)
  if (!parsed || parsed < 100) return DEFAULT_WORDS_PER_CHAPTER
  return null
}

export function resolveGoldenFingerEnabled(config: NovelConfig | null | undefined): boolean {
  return config ? isGoldenFingerEnabled(config) : true
}

export function resolveDormantThreshold(
  config: Pick<NovelConfig, 'narrativeThreadDormantChapterThreshold'> | null | undefined,
): number {
  return resolveNarrativeThreadDormantThreshold(config?.narrativeThreadDormantChapterThreshold)
}

/** 设置文档的完成度视图模型；配置缺失时保持与原始派生值一致的空摘要。 */
export function summarizeNovelConfigProgress(config: NovelConfig | null): NovelConfigProgress {
  if (!config) {
    return {
      goldenFingerEnabled: true,
      trackedFields: [],
      filledCount: 0,
      missingFields: [],
      completionPercent: 0,
    }
  }

  const goldenFingerEnabled = isGoldenFingerEnabled(config)
  const trackedFields: TrackedNovelConfigField[] = [
    { key: 'coreOutline', label: FIELD_META.coreOutline.meta, filled: hasFieldContent(config.coreOutline) },
    { key: 'worldSetting', label: FIELD_META.worldSetting.meta, filled: hasFieldContent(config.worldSetting) },
    ...(goldenFingerEnabled
      ? [{ key: 'goldenFinger' as const, label: FIELD_META.goldenFinger.meta, filled: hasFieldContent(config.goldenFinger) }]
      : []),
    { key: 'protagonistProfile', label: FIELD_META.protagonistProfile.meta, filled: hasFieldContent(config.protagonistProfile) },
    { key: 'globalGuidance', label: FIELD_META.globalGuidance.meta, filled: hasFieldContent(config.globalGuidance) },
    { key: 'writingStyle', label: FIELD_META.writingStyle.meta, filled: hasFieldContent(config.writingStyle) },
  ]
  const filledCount = trackedFields.filter(field => field.filled).length
  const missingFields = trackedFields.filter(field => !field.filled)
  const completionPercent = trackedFields.length > 0
    ? Math.round((filledCount / trackedFields.length) * 100)
    : 0
  return { goldenFingerEnabled, trackedFields, filledCount, missingFields, completionPercent }
}

/** 依据界面语言本地化作品坐标事实；用于顶部坐标摘要。 */
export function localizeFactsForLocale(
  config: NovelConfig | null,
  locale: I18nLocale,
): LocalizedNovelConfigFacts {
  return config
    ? localizeNovelConfigFacts(config, locale as WritingLanguage)
    : EMPTY_LOCALIZED_FACTS
}

export interface NovelConfigCoordinateGroup {
  key: 'genre' | 'audience' | 'structure' | 'pov' | 'language' | 'length'
  label: readonly [string, string]
  text: string
}

/** 顶部标题下的作品坐标摘要：按表单顺序分组，空组不出现。 */
export function buildCoordinateSummary(
  config: NovelConfig | null,
  locale: I18nLocale,
  text: I18nText,
): NovelConfigCoordinateGroup[] {
  if (!config) return []
  const localizedFacts = localizeFactsForLocale(config, locale)
  const genreText = [localizedFacts.genre, config.subGenre?.trim()].filter(Boolean).join(' / ')
  const lengthText = [
    config.totalChapters ? text(`${config.totalChapters} 章`, `${config.totalChapters} chapters`) : '',
    config.wordsPerChapter ? text(`每章至少 ${config.wordsPerChapter} 字`, `at least ${config.wordsPerChapter} words/chapter`) : '',
  ].filter(Boolean).join(' · ')
  const languageText = resolveWritingLanguage(config.writingLanguage) === 'en-US'
    ? 'English'
    : text('简体中文', 'Simplified Chinese')

  const groups: NovelConfigCoordinateGroup[] = [
    { key: 'genre', label: ['类型', 'Genre'], text: genreText },
    { key: 'audience', label: ['受众', 'Audience'], text: localizedFacts.targetAudience },
    { key: 'structure', label: ['结构', 'Structure'], text: localizedFacts.plotStructure },
    { key: 'pov', label: ['视角', 'POV'], text: localizedFacts.narrativePOV },
    { key: 'language', label: ['语言', 'Language'], text: languageText },
    { key: 'length', label: ['篇幅', 'Length'], text: lengthText },
  ]
  return groups.filter(group => group.text)
}

/** 目录/滚动监听使用的章节锚点顺序（金手指关闭时跳过其锚点）。 */
export function navigationSectionIds(goldenFingerEnabled: boolean): string[] {
  return [
    NOVEL_CONFIG_FIELD_IDS.coreOutline,
    NOVEL_CONFIG_FIELD_IDS.worldSetting,
    ...(goldenFingerEnabled ? [NOVEL_CONFIG_FIELD_IDS.goldenFinger] : []),
    NOVEL_CONFIG_FIELD_IDS.protagonistProfile,
    NOVEL_CONFIG_FIELD_IDS.globalGuidance,
    NOVEL_CONFIG_FIELD_IDS.writingStyle,
  ]
}

export const SCROLL_SPY_TOP_OFFSET = 96
export const SCROLL_SPY_BOTTOM_TOLERANCE = 24
export const SCOPE_STICKY_TOP_TOLERANCE = 2

export interface ActiveSectionInput {
  current: string
  sectionIds: readonly string[]
  sectionTops: Readonly<Record<string, number | null | undefined>>
  containerTop: number
  scrollTop: number
  clientHeight: number
  scrollHeight: number
}

/**
 * 纯滚动监听判定：文档顶部 96px 为当前章节阈值；滚动到底部时锁定最后一节。
 * sectionTops 中缺失/非数值表示对应锚点不在 DOM 中。
 */
export function resolveActiveSectionId({
  current,
  sectionIds,
  sectionTops,
  containerTop,
  scrollTop,
  clientHeight,
  scrollHeight,
}: ActiveSectionInput): string {
  if (sectionIds.length === 0) return current
  const threshold = containerTop + SCROLL_SPY_TOP_OFFSET
  let next = sectionIds[0]
  for (const id of sectionIds) {
    const top = sectionTops[id]
    if (typeof top === 'number' && top <= threshold) next = id
  }
  if (scrollTop + clientHeight >= scrollHeight - SCROLL_SPY_BOTTOM_TOLERANCE) {
    next = sectionIds[sectionIds.length - 1]
  }
  return next
}

/**
 * 正文顶部当前作用域：只钉住已经到达顶部的那一节。
 * 下一节标题还没到顶时，继续保留上一节，避免两个章节头叠在一起。
 */
export function resolveScopeSectionId({
  current,
  sectionIds,
  sectionTops,
  containerTop,
}: ActiveSectionInput): string {
  if (sectionIds.length === 0) return current
  const threshold = containerTop + SCOPE_STICKY_TOP_TOLERANCE
  let next = sectionIds[0]
  for (const id of sectionIds) {
    const top = sectionTops[id]
    if (typeof top === 'number' && top <= threshold) next = id
  }
  return next
}

export function resolvePlotStructureSelection(value: string): NovelConfig['plotStructure'] {
  return PLOT_STRUCTURE_VALUES.includes(value as NovelConfig['plotStructure'])
    ? value as NovelConfig['plotStructure']
    : 'three_act'
}

export function resolveNarrativePOVSelection(value: string): NovelConfig['narrativePOV'] {
  return NARRATIVE_POV_VALUES.includes(value as NovelConfig['narrativePOV'])
    ? value as NovelConfig['narrativePOV']
    : 'third_limited'
}

export function resolveWritingLanguageSelection(value: string): WritingLanguage {
  return value === 'en-US' ? 'en-US' : 'zh-CN'
}

/** 模型生成或历史数据里的非内置类型需要原样保留为可见选项。 */
export function isCustomGenreOption(genre: string): boolean {
  return Boolean(genre) && !GENRES.includes(genre)
}

export function isCustomAudienceOption(audience: string): boolean {
  return Boolean(audience) && !Object.hasOwn(AUDIENCE_EN, audience)
}
