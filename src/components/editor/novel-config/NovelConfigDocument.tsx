import type { NovelConfig } from '../../../shared/ipc-channels'
import type { GeneratableField } from '../../../shared/novel-config-generation'
import type { I18nText } from '../../i18n/use-i18n'
import { NovelConfigDisciplineSection } from './NovelConfigDisciplineSection'
import { NovelConfigDocSection } from './NovelConfigDocSection'
import {
  EMPTY_COPY,
  NOVEL_CONFIG_FIELD_IDS,
  type ProseFieldKey,
} from './novel-config-content'
import { buildFieldGenerationContext } from './novel-config-generation'

export interface NovelConfigDocumentProps {
  config: NovelConfig
  text: I18nText
  locale: string
  goldenFingerEnabled: boolean
  editingField: ProseFieldKey | null
  generatingField: GeneratableField | null
  startEditing: (field: ProseFieldKey) => void
  setEditingField: (field: ProseFieldKey | null) => void
  update: <K extends keyof NovelConfig>(key: K, value: NovelConfig[K]) => void
  handleFieldGenerate: (fieldKey: GeneratableField) => Promise<void>
  handleFieldClear: (fieldKey: ProseFieldKey, fieldLabel: string) => Promise<void>
}

/**
 * 设定文档正文：核心大纲 → 世界观 → 金手指（可选）→ 主角人设 → 写作纪律。
 * 字段渲染顺序与「补齐设定」的生成链条顺序一致。
 */
export function NovelConfigDocument({
  config,
  text,
  locale,
  goldenFingerEnabled,
  editingField,
  generatingField,
  startEditing,
  setEditingField,
  update,
  handleFieldGenerate,
  handleFieldClear,
}: NovelConfigDocumentProps) {
  const contextFor = (field: GeneratableField): string => (
    buildFieldGenerationContext(field, config, text)
  )

  return (
    <div>
      <NovelConfigDocSection
        id={NOVEL_CONFIG_FIELD_IDS.coreOutline}
        title={text('核心大纲', 'Core outline')}
        value={config.coreOutline}
        editing={editingField === 'coreOutline'}
        generating={generatingField === 'coreOutline'}
        placeholder={text('在标题下直接写正文，或点生成……', 'Write under this heading, or generate…')}
        emptyTitle={text(EMPTY_COPY.coreOutline[0], EMPTY_COPY.coreOutline[2])}
        emptyCopy={text(EMPTY_COPY.coreOutline[1], EMPTY_COPY.coreOutline[3])}
        emptyGenerateLabel={text('生成核心大纲', 'Generate outline')}
        context={contextFor('coreOutline')}
        onEdit={() => startEditing('coreOutline')}
        onDone={() => setEditingField(null)}
        onChange={value => update('coreOutline', value)}
        onGenerate={() => void handleFieldGenerate('coreOutline')}
        onClear={() => void handleFieldClear('coreOutline', text('核心大纲', 'Core outline'))}
        text={text}
        locale={locale}
      />
      <NovelConfigDocSection
        id={NOVEL_CONFIG_FIELD_IDS.worldSetting}
        title={text('世界观 / 初始设定', 'World / initial setting')}
        value={config.worldSetting}
        editing={editingField === 'worldSetting'}
        generating={generatingField === 'worldSetting'}
        placeholder={text('时代、地点、规则、冲突来源……', 'Era, place, rules, and sources of conflict…')}
        emptyTitle={text(EMPTY_COPY.worldSetting[0], EMPTY_COPY.worldSetting[2])}
        emptyCopy={text(EMPTY_COPY.worldSetting[1], EMPTY_COPY.worldSetting[3])}
        emptyGenerateLabel={text('生成世界观', 'Generate world')}
        context={contextFor('worldSetting')}
        onEdit={() => startEditing('worldSetting')}
        onDone={() => setEditingField(null)}
        onChange={value => update('worldSetting', value)}
        onGenerate={() => void handleFieldGenerate('worldSetting')}
        onClear={() => void handleFieldClear('worldSetting', text('世界观 / 初始设定', 'World / initial setting'))}
        text={text}
        locale={locale}
      />
      {goldenFingerEnabled && (
        <NovelConfigDocSection
          id={NOVEL_CONFIG_FIELD_IDS.goldenFinger}
          title={text('金手指 / 核心卖点', 'Protagonist advantage / core hook')}
          value={config.goldenFinger}
          editing={editingField === 'goldenFinger'}
          generating={generatingField === 'goldenFinger'}
          placeholder={text('来源、机制、限制与代价……', 'Origin, mechanism, limits, and cost…')}
          emptyTitle={text(EMPTY_COPY.goldenFinger[0], EMPTY_COPY.goldenFinger[2])}
          emptyCopy={text(EMPTY_COPY.goldenFinger[1], EMPTY_COPY.goldenFinger[3])}
          emptyGenerateLabel={text('生成金手指', 'Generate hook')}
          context={contextFor('goldenFinger')}
          onEdit={() => startEditing('goldenFinger')}
          onDone={() => setEditingField(null)}
          onChange={value => update('goldenFinger', value)}
          onGenerate={() => void handleFieldGenerate('goldenFinger')}
          onClear={() => void handleFieldClear('goldenFinger', text('金手指 / 核心卖点', 'Protagonist advantage / core hook'))}
          text={text}
          locale={locale}
        />
      )}
      <NovelConfigDocSection
        id={NOVEL_CONFIG_FIELD_IDS.protagonistProfile}
        title={text('主角人设', 'Protagonist profile')}
        value={config.protagonistProfile}
        editing={editingField === 'protagonistProfile'}
        generating={generatingField === 'protagonistProfile'}
        placeholder={text('性格、背景、目标、弱点……', 'Personality, backstory, goal, and weakness…')}
        emptyTitle={text(EMPTY_COPY.protagonistProfile[0], EMPTY_COPY.protagonistProfile[2])}
        emptyCopy={text(EMPTY_COPY.protagonistProfile[1], EMPTY_COPY.protagonistProfile[3])}
        emptyGenerateLabel={text('生成主角人设', 'Generate protagonist')}
        context={contextFor('protagonistProfile')}
        onEdit={() => startEditing('protagonistProfile')}
        onDone={() => setEditingField(null)}
        onChange={value => update('protagonistProfile', value)}
        onGenerate={() => void handleFieldGenerate('protagonistProfile')}
        onClear={() => void handleFieldClear('protagonistProfile', text('主角人设', 'Protagonist profile'))}
        text={text}
        locale={locale}
      />

      <NovelConfigDisciplineSection
        config={config}
        text={text}
        locale={locale}
        editingField={editingField}
        generatingField={generatingField}
        startEditing={startEditing}
        setEditingField={setEditingField}
        update={update}
        onGenerateGlobal={() => void handleFieldGenerate('globalGuidance')}
        onGenerateStyle={() => void handleFieldGenerate('writingStyle')}
        onClearGlobal={() => void handleFieldClear('globalGuidance', text('全局写作要求', 'Global writing guidance'))}
        onClearStyle={() => void handleFieldClear('writingStyle', text('文风配置', 'Writing style'))}
        onClearReference={() => void handleFieldClear('referenceWorks', text('参考作品', 'Reference works'))}
        contextFor={contextFor}
      />
    </div>
  )
}
