import { RotateCcw } from 'lucide-react'
import type { NovelConfig } from '../../../shared/ipc-channels'
import {
  DEFAULT_NARRATIVE_THREAD_DORMANT_THRESHOLD,
  MAX_NARRATIVE_THREAD_DORMANT_THRESHOLD,
  MIN_NARRATIVE_THREAD_DORMANT_THRESHOLD,
  resolveNarrativeThreadDormantThreshold,
} from '../../../shared/narrative-thread'
import { resolveWritingLanguage } from '../../../shared/writing-language'
import type { I18nText } from '../../i18n/use-i18n'
import { Button } from '../../ui/Button'
import { Input } from '../../ui/Input'
import { NativeSelect } from '../../ui/NativeSelect'
import { AUDIENCE_EN, GENRE_EN } from '../novel-config-labels'
import { GENRES } from './novel-config-content'
import { NovelConfigCoordinatesField } from './NovelConfigCoordinatesField'
import {
  isCustomAudienceOption,
  isCustomGenreOption,
  normalizeTotalChaptersOnBlur,
  normalizeWordsPerChapterOnBlur,
  parseNumericFieldInput,
  resolveNarrativePOVSelection,
  resolvePlotStructureSelection,
  resolveWritingLanguageSelection,
} from './novel-config-model'

export interface NovelConfigCoordinatesPanelProps {
  config: NovelConfig
  text: I18nText
  update: <K extends keyof NovelConfig>(key: K, value: NovelConfig[K]) => void
  goldenFingerEnabled: boolean
  dormantThreshold: number
  onClose: () => void
}

/** 可折叠的作品坐标表单：类型、受众、结构、视角、语言、篇幅与长期约束开关。 */
export function NovelConfigCoordinatesPanel({
  config,
  text,
  update,
  goldenFingerEnabled,
  dormantThreshold,
  onClose,
}: NovelConfigCoordinatesPanelProps) {
  const customGenre = isCustomGenreOption(config.genre || '') ? config.genre : null
  const customAudience = isCustomAudienceOption(config.targetAudience || '') ? config.targetAudience : null

  return (
    <div className="novel-settings-coordinates">
      <div className="novel-settings-coordinates-head">
        <h2 className="novel-settings-coordinates-title">{text('作品坐标', 'Project coordinates')}</h2>
        <span className="novel-settings-coordinates-desc">
          {text('这些参数会作为 AI 生成与写作的长期约束', 'These parameters constrain AI generation and writing')}
        </span>
        <button type="button" className="novel-settings-coordinates-close" onClick={onClose}>
          {text('收起', 'Hide')}
        </button>
      </div>
      <div className="novel-settings-coordinates-grid">
        <NovelConfigCoordinatesField label={text('类型', 'Genre')}>
          <NativeSelect value={config.genre || ''} onChange={(e) => update('genre', e.target.value)}>
            <option value="" disabled>{text('请选择类型', 'Select a genre')}</option>
            {customGenre && (
              <option value={customGenre}>{customGenre}</option>
            )}
            {GENRES.map((g) => <option key={g} value={g}>{text(g, GENRE_EN[g] ?? g)}</option>)}
          </NativeSelect>
        </NovelConfigCoordinatesField>
        <NovelConfigCoordinatesField label={text('细分类型', 'Subgenre')}>
          <Input value={config.subGenre || ''} onChange={(e) => update('subGenre', e.target.value)} placeholder={text('如：修仙/重生/末世', 'e.g. cultivation / rebirth / post-apocalyptic')} />
        </NovelConfigCoordinatesField>
        <NovelConfigCoordinatesField label={text('目标受众', 'Audience')}>
          <NativeSelect value={config.targetAudience || ''} onChange={(e) => update('targetAudience', e.target.value)}>
            <option value="" disabled>{text('请选择目标受众', 'Select an audience')}</option>
            {customAudience && (
              <option value={customAudience}>{customAudience}</option>
            )}
            {Object.entries(AUDIENCE_EN).map(([value, labelEn]) => (
              <option key={value} value={value}>{text(value, labelEn)}</option>
            ))}
          </NativeSelect>
        </NovelConfigCoordinatesField>
        <NovelConfigCoordinatesField label={text('故事结构', 'Story structure')} tipItems={[
          '三幕结构：经典的“建置→对抗→高潮”，适合大多数网文类型',
          '英雄之旅：神话学十二阶段，适合冒险/成长类，强调内在蜕变',
          '节拍表：好莱坞十五拍结构，节奏最精细，适合情感张力强的故事',
          '起承转合：中国传统四段式结构，适合古言/武侠/仙侠',
          '多线叙事：多条故事线并进交织，适合群像或复杂情节',
          '自由结构：不限定特定框架，AI 根据内容自适应，适合日常/轻小说',
        ].map((item, index) => text(item, [
          'Three-act structure: setup, confrontation, and climax; suitable for most genres',
          'Hero’s journey: a transformation-focused adventure structure',
          'Beat sheet: detailed pacing for emotionally intense stories',
          'Kishōtenketsu: a four-part East Asian structure',
          'Multi-thread: interwoven story lines for ensembles and complex plots',
          'Freeform: AI adapts the structure to the content',
        ][index]))}>
          <NativeSelect value={config.plotStructure || 'three_act'} onChange={(e) => update('plotStructure', resolvePlotStructureSelection(e.target.value))}>
            <option value="three_act">{text('三幕结构', 'Three-act')}</option>
            <option value="heros_journey">{text('英雄之旅', 'Hero’s journey')}</option>
            <option value="save_the_cat">{text('节拍表', 'Beat sheet')}</option>
            <option value="kishotenketsu">{text('起承转合', 'Kishōtenketsu')}</option>
            <option value="multi_thread">{text('多线叙事', 'Multi-thread')}</option>
            <option value="freeform">{text('自由结构', 'Freeform')}</option>
          </NativeSelect>
        </NovelConfigCoordinatesField>
        <NovelConfigCoordinatesField label={text('叙事视角', 'Point of view')} tipItems={[
          '第一人称："我"视角叙事，代入感最强，信息受限',
          '第三人称有限视角：跟随主角视角，兼顾代入感和灵活性，最常用',
          '第三人称全知视角：可自由切换角色内心，适合群像叙事',
          '多视角轮换：多名角色交替叙事，适合复杂群像故事',
        ].map((item, index) => text(item, [
          'First person: immersive and intentionally limited information',
          'Third-person limited: follows one viewpoint with flexibility',
          'Third-person omniscient: can enter any character’s perspective',
          'Multiple POV: alternates between several viewpoint characters',
        ][index]))}>
          <NativeSelect value={config.narrativePOV || 'third_limited'} onChange={(e) => update('narrativePOV', resolveNarrativePOVSelection(e.target.value))}>
            <option value="first_person">{text('第一人称', 'First person')}</option>
            <option value="third_limited">{text('第三人称有限视角', 'Third-person limited')}</option>
            <option value="third_omniscient">{text('第三人称全知视角', 'Third-person omniscient')}</option>
            <option value="multi_pov">{text('多视角轮换', 'Multiple POV')}</option>
          </NativeSelect>
        </NovelConfigCoordinatesField>
        <NovelConfigCoordinatesField
          label={text('写作语言', 'Writing language')}
          htmlFor="project-writing-language"
          tipItems={[
            text(
              '用途：控制后续 AI 创作使用的内置指令语言',
              'Purpose: controls the built-in instruction language for later AI writing',
            ),
            text(
              '界面：不会改变软件界面语言',
              'Interface: does not change the app language',
            ),
            text(
              '已有内容：不会翻译已经写好的文字',
              'Existing text: does not translate what you already wrote',
            ),
          ]}
        >
          <NativeSelect
            id="project-writing-language"
            value={resolveWritingLanguage(config.writingLanguage)}
            onChange={(e) => update('writingLanguage', resolveWritingLanguageSelection(e.target.value))}
          >
            <option value="zh-CN">{text('简体中文', 'Simplified Chinese')}</option>
            <option value="en-US">English</option>
          </NativeSelect>
        </NovelConfigCoordinatesField>
        <NovelConfigCoordinatesField label={text('总章数', 'Total chapters')}>
          <Input
            type="number"
            value={config.totalChapters ?? ''}
            onChange={(e) => update('totalChapters', parseNumericFieldInput(e.target.value) as number)}
            onBlur={() => {
              const next = normalizeTotalChaptersOnBlur(config.totalChapters)
              if (next !== null) update('totalChapters', next)
            }}
            placeholder="100"
            min={1}
          />
        </NovelConfigCoordinatesField>
        <NovelConfigCoordinatesField label={text('每章最少字数', 'Minimum words per chapter')}>
          <Input
            type="number"
            value={config.wordsPerChapter ?? ''}
            onChange={(e) => update('wordsPerChapter', parseNumericFieldInput(e.target.value) as number)}
            onBlur={() => {
              const next = normalizeWordsPerChapterOnBlur(config.wordsPerChapter)
              if (next !== null) update('wordsPerChapter', next)
            }}
            placeholder="3000"
            min={100}
          />
        </NovelConfigCoordinatesField>
        <NovelConfigCoordinatesField
          label={text('沉寂提醒阈值（章）', 'Dormant reminder threshold (chapters)')}
          htmlFor="narrative-thread-dormant-threshold"
          tipItems={[
            text(
              '提醒：线索连续若干章未推进后，在剧情「伏笔与线索」上显示沉寂提醒',
              'Reminder: after several chapters without progress, the plot plan list flags the thread as dormant',
            ),
            text(
              '逾期：仍按该线索的预计回收章节即时计算，与此阈值无关',
              'Overdue: still computed from the thread’s expected payoff chapter, independent of this threshold',
            ),
            text(
              `默认：${DEFAULT_NARRATIVE_THREAD_DORMANT_THRESHOLD} 章，仅作用于当前项目`,
              `Default: ${DEFAULT_NARRATIVE_THREAD_DORMANT_THRESHOLD} chapters, this project only`,
            ),
          ]}
        >
          <div className="flex items-center gap-1.5">
            <Input
              id="narrative-thread-dormant-threshold"
              type="number"
              min={MIN_NARRATIVE_THREAD_DORMANT_THRESHOLD}
              max={MAX_NARRATIVE_THREAD_DORMANT_THRESHOLD}
              value={dormantThreshold}
              onChange={event => update(
                'narrativeThreadDormantChapterThreshold',
                resolveNarrativeThreadDormantThreshold(Number(event.target.value)),
              )}
            />
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={() => update(
                'narrativeThreadDormantChapterThreshold',
                DEFAULT_NARRATIVE_THREAD_DORMANT_THRESHOLD,
              )}
              title={text('恢复默认值', 'Restore default')}
              aria-label={text('恢复默认值', 'Restore default')}
            >
              <RotateCcw size={13} />
            </Button>
          </div>
        </NovelConfigCoordinatesField>
        <NovelConfigCoordinatesField
          label={text('金手指', 'Special advantage')}
          htmlFor="project-golden-finger"
          tipItems={[
            text(
              '不需要：隐藏「金手指 / 核心卖点」，且不进入 AI 生成上下文',
              'Not needed: hides the section and keeps it out of AI generation context',
            ),
            text(
              '已写内容保留，切换回「需要」即可恢复',
              'Existing text is kept and restored when switched back',
            ),
          ]}
        >
          <NativeSelect
            id="project-golden-finger"
            value={goldenFingerEnabled ? 'yes' : 'no'}
            onChange={(event) => update('needsGoldenFinger', event.target.value === 'yes')}
          >
            <option value="yes">{text('需要', 'Needed')}</option>
            <option value="no">{text('不需要', 'Not needed')}</option>
          </NativeSelect>
        </NovelConfigCoordinatesField>
      </div>
    </div>
  )
}
