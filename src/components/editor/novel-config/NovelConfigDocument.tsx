import type { NovelConfig } from '../../../shared/ipc-channels'
import type { NovelConfigFieldKey } from '../../../shared/novel-config-fields'
import type { I18nText } from '../../i18n/use-i18n'
import { NovelConfigDocSection } from './NovelConfigDocSection'
import {
  EMPTY_COPY,
  NOVEL_CONFIG_FIELD_IDS,
  type ProseFieldKey,
} from './novel-config-content'
import { buildNovelConfigContextHint } from './novel-config-handoff'

export interface NovelConfigDocumentProps {
  config: NovelConfig
  text: I18nText
  locale: string
  goldenFingerEnabled: boolean
  editingField: ProseFieldKey | null
  startEditing: (field: ProseFieldKey) => void
  setEditingField: (field: ProseFieldKey | null) => void
  update: <K extends keyof NovelConfig>(key: K, value: NovelConfig[K]) => void
  onAskAssistant: (fieldKey: NovelConfigFieldKey) => void
  scopeSection: string
}

/**
 * 设定文档正文：核心大纲 → 世界观 → 金手指（可选）→ 主角人设 → 写作要求 → 文风配置。
 * 字段渲染顺序与「补齐设定」的查找顺序一致。
 */
export function NovelConfigDocument({
  config,
  text,
  locale,
  goldenFingerEnabled,
  editingField,
  startEditing,
  setEditingField,
  update,
  onAskAssistant,
  scopeSection,
}: NovelConfigDocumentProps) {
  const contextFor = (field: NovelConfigFieldKey): string => (
    buildNovelConfigContextHint(field, config, text)
  )

  return (
    <div>
      <NovelConfigDocSection
        id={NOVEL_CONFIG_FIELD_IDS.coreOutline}
        title={text('核心大纲', 'Core outline')}
        value={config.coreOutline}
        editing={editingField === 'coreOutline'}
        placeholder={text('在标题下直接写正文，或点生成……', 'Write under this heading, or generate…')}
        emptyTitle={text(EMPTY_COPY.coreOutline[0], EMPTY_COPY.coreOutline[2])}
        emptyCopy={text(EMPTY_COPY.coreOutline[1], EMPTY_COPY.coreOutline[3])}
        emptyGenerateLabel={text('生成核心大纲', 'Generate outline')}
        context={contextFor('coreOutline')}
        onEdit={() => startEditing('coreOutline')}
        onDone={() => setEditingField(null)}
        onChange={value => update('coreOutline', value)}
        onGenerate={() => onAskAssistant('coreOutline')}
        text={text}
        locale={locale}
        scope={scopeSection === NOVEL_CONFIG_FIELD_IDS.coreOutline}
      />
      <NovelConfigDocSection
        id={NOVEL_CONFIG_FIELD_IDS.worldSetting}
        title={text('世界观 / 初始设定', 'World / initial setting')}
        value={config.worldSetting}
        editing={editingField === 'worldSetting'}
        placeholder={text('时代、地点、规则、冲突来源……', 'Era, place, rules, and sources of conflict…')}
        emptyTitle={text(EMPTY_COPY.worldSetting[0], EMPTY_COPY.worldSetting[2])}
        emptyCopy={text(EMPTY_COPY.worldSetting[1], EMPTY_COPY.worldSetting[3])}
        emptyGenerateLabel={text('生成世界观', 'Generate world')}
        context={contextFor('worldSetting')}
        onEdit={() => startEditing('worldSetting')}
        onDone={() => setEditingField(null)}
        onChange={value => update('worldSetting', value)}
        onGenerate={() => onAskAssistant('worldSetting')}
        text={text}
        locale={locale}
        scope={scopeSection === NOVEL_CONFIG_FIELD_IDS.worldSetting}
      />
      {goldenFingerEnabled && (
        <NovelConfigDocSection
          id={NOVEL_CONFIG_FIELD_IDS.goldenFinger}
          title={text('金手指 / 核心卖点', 'Protagonist advantage / core hook')}
          value={config.goldenFinger}
          editing={editingField === 'goldenFinger'}
          placeholder={text('来源、机制、限制与代价……', 'Origin, mechanism, limits, and cost…')}
          emptyTitle={text(EMPTY_COPY.goldenFinger[0], EMPTY_COPY.goldenFinger[2])}
          emptyCopy={text(EMPTY_COPY.goldenFinger[1], EMPTY_COPY.goldenFinger[3])}
          emptyGenerateLabel={text('生成金手指', 'Generate hook')}
          context={contextFor('goldenFinger')}
          onEdit={() => startEditing('goldenFinger')}
          onDone={() => setEditingField(null)}
          onChange={value => update('goldenFinger', value)}
          onGenerate={() => onAskAssistant('goldenFinger')}
          text={text}
          locale={locale}
          scope={scopeSection === NOVEL_CONFIG_FIELD_IDS.goldenFinger}
        />
      )}
      <NovelConfigDocSection
        id={NOVEL_CONFIG_FIELD_IDS.protagonistProfile}
        title={text('主角人设', 'Protagonist profile')}
        value={config.protagonistProfile}
        editing={editingField === 'protagonistProfile'}
        placeholder={text('性格、背景、目标、弱点……', 'Personality, backstory, goal, and weakness…')}
        emptyTitle={text(EMPTY_COPY.protagonistProfile[0], EMPTY_COPY.protagonistProfile[2])}
        emptyCopy={text(EMPTY_COPY.protagonistProfile[1], EMPTY_COPY.protagonistProfile[3])}
        emptyGenerateLabel={text('生成主角人设', 'Generate protagonist')}
        context={contextFor('protagonistProfile')}
        onEdit={() => startEditing('protagonistProfile')}
        onDone={() => setEditingField(null)}
        onChange={value => update('protagonistProfile', value)}
        onGenerate={() => onAskAssistant('protagonistProfile')}
        text={text}
        locale={locale}
        scope={scopeSection === NOVEL_CONFIG_FIELD_IDS.protagonistProfile}
      />

      <NovelConfigDocSection
        id={NOVEL_CONFIG_FIELD_IDS.globalGuidance}
        title={text('写作要求', 'Writing rules')}
        value={config.globalGuidance}
        editing={editingField === 'globalGuidance'}
        placeholder={text('跨章节长期有效的规则……', 'Stable cross-chapter rules…')}
        emptyTitle={text(EMPTY_COPY.globalGuidance[0], EMPTY_COPY.globalGuidance[2])}
        emptyCopy={text(EMPTY_COPY.globalGuidance[1], EMPTY_COPY.globalGuidance[3])}
        emptyGenerateLabel={text('生成写作要求', 'Generate rules')}
        context={contextFor('globalGuidance')}
        onEdit={() => startEditing('globalGuidance')}
        onDone={() => setEditingField(null)}
        onChange={value => update('globalGuidance', value)}
        onGenerate={() => onAskAssistant('globalGuidance')}
        text={text}
        locale={locale}
        scope={scopeSection === NOVEL_CONFIG_FIELD_IDS.globalGuidance}
      />
      <NovelConfigDocSection
        id={NOVEL_CONFIG_FIELD_IDS.writingStyle}
        title={text('文风配置', 'Writing style')}
        value={config.writingStyle || ''}
        editing={editingField === 'writingStyle'}
        placeholder={text('节奏、对话、描写密度……', 'Pacing, dialogue, and descriptive density…')}
        emptyTitle={text(EMPTY_COPY.writingStyle[0], EMPTY_COPY.writingStyle[2])}
        emptyCopy={text(EMPTY_COPY.writingStyle[1], EMPTY_COPY.writingStyle[3])}
        emptyGenerateLabel={text('生成文风配置', 'Generate style')}
        context={contextFor('writingStyle')}
        onEdit={() => startEditing('writingStyle')}
        onDone={() => setEditingField(null)}
        onChange={value => update('writingStyle', value)}
        onGenerate={() => onAskAssistant('writingStyle')}
        text={text}
        locale={locale}
        scope={scopeSection === NOVEL_CONFIG_FIELD_IDS.writingStyle}
      />
    </div>
  )
}
