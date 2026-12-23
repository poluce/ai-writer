import { PenLine, RefreshCw, Trash2 } from 'lucide-react'
import type { NovelConfig } from '../../../shared/ipc-channels'
import type { NovelConfigFieldKey } from '../../../shared/novel-config-fields'
import type { I18nText } from '../../i18n/use-i18n'
import { FIELD_META, NOVEL_CONFIG_FIELD_IDS, type ProseFieldKey } from './novel-config-content'
import { formatFieldSize, hasFieldContent } from './novel-config-model'

export interface NovelConfigScopeHeadProps {
  config: NovelConfig
  scopeSection: string
  goldenFingerEnabled: boolean
  editingField: ProseFieldKey | null
  text: I18nText
  locale: string
  startEditing: (field: ProseFieldKey) => void
  setEditingField: (field: ProseFieldKey | null) => void
  onAskAssistant: (field: NovelConfigFieldKey) => void
  onClear: (field: ProseFieldKey, fieldLabel: string) => void
}

function proseScope(scopeSection: string, goldenFingerEnabled: boolean): ProseFieldKey {
  if (scopeSection === NOVEL_CONFIG_FIELD_IDS.worldSetting) return 'worldSetting'
  if (goldenFingerEnabled && scopeSection === NOVEL_CONFIG_FIELD_IDS.goldenFinger) return 'goldenFinger'
  if (scopeSection === NOVEL_CONFIG_FIELD_IDS.protagonistProfile) return 'protagonistProfile'
  if (scopeSection === NOVEL_CONFIG_FIELD_IDS.globalGuidance) return 'globalGuidance'
  if (scopeSection === NOVEL_CONFIG_FIELD_IDS.writingStyle) return 'writingStyle'
  return 'coreOutline'
}

function emptyGenerateLabel(field: ProseFieldKey, text: I18nText): string {
  if (field === 'coreOutline') return text('生成核心大纲', 'Generate outline')
  if (field === 'worldSetting') return text('生成世界观', 'Generate world')
  if (field === 'goldenFinger') return text('生成金手指', 'Generate hook')
  if (field === 'protagonistProfile') return text('生成主角人设', 'Generate protagonist')
  if (field === 'globalGuidance') return text('生成写作要求', 'Generate rules')
  return text('生成文风配置', 'Generate style')
}

/** 正文顶部固定的当前目录标题：换节时只替换内容，位置保持不动。 */
export function NovelConfigScopeHead({
  config,
  scopeSection,
  goldenFingerEnabled,
  editingField,
  text,
  locale,
  startEditing,
  setEditingField,
  onAskAssistant,
  onClear,
}: NovelConfigScopeHeadProps) {
  const field = proseScope(scopeSection, goldenFingerEnabled)
  const value = config[field] ?? ''
  const hasContent = hasFieldContent(value)
  const editing = editingField === field
  const title = text(FIELD_META[field].title[0], FIELD_META[field].title[1])
  const meta = hasContent ? formatFieldSize(value, locale) : text('未填写', 'Not filled')

  return (
    <div className="novel-settings-scope-head">
      <div className="novel-settings-section-head">
        <h2 className="novel-settings-section-title">{title}</h2>
        <span className="novel-settings-meta">{meta}</span>
        <div className="novel-settings-section-actions">
          {(hasContent || editing) && (
            <button
              type="button"
              className="novel-settings-action"
              onClick={() => onAskAssistant(field)}
            >
              <RefreshCw size={12} />
              {hasContent ? text('重新生成', 'Regenerate') : emptyGenerateLabel(field, text)}
            </button>
          )}
          <button
            type="button"
            className="novel-settings-action"
            onClick={() => editing ? setEditingField(null) : startEditing(field)}
          >
            <PenLine size={12} />
            {editing ? text('完成', 'Done') : text('编辑', 'Edit')}
          </button>
          {hasContent && (
            <button
              type="button"
              className="novel-settings-action"
              onClick={() => onClear(field, title)}
            >
              <Trash2 size={12} />
              {text('清除内容', 'Clear content')}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
