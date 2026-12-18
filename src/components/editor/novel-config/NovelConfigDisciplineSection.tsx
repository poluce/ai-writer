import type { NovelConfig } from '../../../shared/ipc-channels'
import type { GeneratableField } from '../../../shared/novel-config-generation'
import type { I18nText } from '../../i18n/use-i18n'
import { NovelConfigDocSection } from './NovelConfigDocSection'
import {
  DISCIPLINE_SECTION_ID,
  EMPTY_COPY,
  NOVEL_CONFIG_FIELD_IDS,
  type ProseFieldKey,
} from './novel-config-content'
import { countDisciplineFilled } from './novel-config-model'

export interface NovelConfigDisciplineSectionProps {
  config: NovelConfig
  text: I18nText
  locale: string
  editingField: ProseFieldKey | null
  generatingField: GeneratableField | null
  startEditing: (field: ProseFieldKey) => void
  setEditingField: (field: ProseFieldKey | null) => void
  update: <K extends keyof NovelConfig>(key: K, value: NovelConfig[K]) => void
  onGenerateGlobal: () => void
  onGenerateStyle: () => void
  onClearGlobal: () => void
  onClearStyle: () => void
  onClearReference: () => void
  contextFor: (field: GeneratableField) => string
}

/** 写作纪律分组：全局写作要求、文风配置与仅支持手写的参考作品。 */
export function NovelConfigDisciplineSection({
  config,
  text,
  locale,
  editingField,
  generatingField,
  startEditing,
  setEditingField,
  update,
  onGenerateGlobal,
  onGenerateStyle,
  onClearGlobal,
  onClearStyle,
  onClearReference,
  contextFor,
}: NovelConfigDisciplineSectionProps) {
  const filled = countDisciplineFilled(config)

  return (
    <section id={DISCIPLINE_SECTION_ID} className="novel-settings-section">
      <div className="novel-settings-section-head">
        <h2 className="novel-settings-section-title">{text('写作纪律', 'Writing discipline')}</h2>
        <span className="novel-settings-meta">{filled} / 3</span>
      </div>
      <NovelConfigDocSection
        sub
        id={NOVEL_CONFIG_FIELD_IDS.globalGuidance}
        title={text('全局写作要求', 'Global writing guidance')}
        value={config.globalGuidance}
        editing={editingField === 'globalGuidance'}
        generating={generatingField === 'globalGuidance'}
        placeholder={text('跨章节长期有效的规则……', 'Stable cross-chapter rules…')}
        emptyTitle={text(EMPTY_COPY.globalGuidance[0], EMPTY_COPY.globalGuidance[2])}
        emptyCopy={text(EMPTY_COPY.globalGuidance[1], EMPTY_COPY.globalGuidance[3])}
        emptyGenerateLabel={text('生成写作要求', 'Generate rules')}
        context={contextFor('globalGuidance')}
        onEdit={() => startEditing('globalGuidance')}
        onDone={() => setEditingField(null)}
        onChange={value => update('globalGuidance', value)}
        onGenerate={onGenerateGlobal}
        onClear={onClearGlobal}
        text={text}
        locale={locale}
      />
      <NovelConfigDocSection
        sub
        id={NOVEL_CONFIG_FIELD_IDS.writingStyle}
        title={text('文风配置', 'Writing style')}
        value={config.writingStyle || ''}
        editing={editingField === 'writingStyle'}
        generating={generatingField === 'writingStyle'}
        placeholder={text('节奏、对话、描写密度……', 'Pacing, dialogue, and descriptive density…')}
        emptyTitle={text(EMPTY_COPY.writingStyle[0], EMPTY_COPY.writingStyle[2])}
        emptyCopy={text(EMPTY_COPY.writingStyle[1], EMPTY_COPY.writingStyle[3])}
        emptyGenerateLabel={text('生成文风配置', 'Generate style')}
        context={contextFor('writingStyle')}
        onEdit={() => startEditing('writingStyle')}
        onDone={() => setEditingField(null)}
        onChange={value => update('writingStyle', value)}
        onGenerate={onGenerateStyle}
        onClear={onClearStyle}
        text={text}
        locale={locale}
      />
      <NovelConfigDocSection
        sub
        id={NOVEL_CONFIG_FIELD_IDS.referenceWorks}
        title={text('参考作品', 'Reference works')}
        value={config.referenceWorks || ''}
        editing={editingField === 'referenceWorks'}
        generating={false}
        placeholder={text('参考哪些作品的风格或体系……', 'Which works should inform style or systems…')}
        emptyTitle={text(EMPTY_COPY.referenceWorks[0], EMPTY_COPY.referenceWorks[2])}
        emptyCopy={text(EMPTY_COPY.referenceWorks[1], EMPTY_COPY.referenceWorks[3])}
        onEdit={() => startEditing('referenceWorks')}
        onDone={() => setEditingField(null)}
        onChange={value => update('referenceWorks', value)}
        onClear={onClearReference}
        text={text}
        locale={locale}
      />
    </section>
  )
}
