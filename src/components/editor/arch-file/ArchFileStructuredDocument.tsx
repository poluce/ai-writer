import { Save, RefreshCw, Sparkles, AlertTriangle, Pencil, Check, Plus } from 'lucide-react'

import { Button } from '../../ui/Button'
import { HoverTip } from '../../ui/HoverTip'
import { SettingDocument, SettingSection, MarkdownDocumentBody } from '../SettingSections'
import { ArchSectionComposer } from '../ArchSectionComposer'
import type { ActiveSectionItem } from '../arch-structured-sections'
import type { ARCH_META, ArchStepKey } from './arch-file-meta'

export function ArchFileStructuredDocument({
  meta,
  text,
  activeCharCount,
  saving,
  isDirty,
  loading,
  projectMatches,
  architectureStepKey,
  generated,
  visibleBlockedMessage,
  isContentBlank,
  sections,
  collapsedSections,
  editingSectionIds,
  addingSection,
  onReload,
  onOpenArchitect,
  onSave,
  onToggleSection,
  onClearSection,
  onToggleEditing,
  onSectionChange,
  onStartEdit,
  onEndEdit,
  onStartAddSection,
  onAddSection,
  onCancelAddSection,
}: {
  meta: (typeof ARCH_META)[ArchStepKey] | null
  text: (zh: string, en: string) => string
  activeCharCount: number
  saving: boolean
  isDirty: boolean
  loading: boolean
  projectMatches: boolean
  architectureStepKey: ArchStepKey | null
  generated: boolean
  visibleBlockedMessage: string | null
  isContentBlank: boolean
  sections: ActiveSectionItem[]
  collapsedSections: Record<string, boolean>
  editingSectionIds: Record<string, boolean>
  addingSection: boolean
  onReload: () => void
  onOpenArchitect: () => void
  onSave: () => void
  onToggleSection: (id: string) => void
  onClearSection: (id: string) => void
  onToggleEditing: (id: string) => void
  onSectionChange: (id: string, value: string) => void
  onStartEdit: (id: string) => void
  onEndEdit: (id: string) => void
  onStartAddSection: () => void
  onAddSection: (title: string, content: string) => void
  onCancelAddSection: () => void
}) {
  return (
    <div className="h-full overflow-y-auto">
      <div className="w-full px-8 py-6">
        <div className="flex items-center justify-between mb-6">
          <div>
            <h2 className="text-lg font-bold" style={{ color: 'var(--color-text)' }}>
              {meta ? text(meta.label, meta.labelEn) : text('架构文档', 'Architecture document')}
            </h2>
            <p className="text-xs mt-1" style={{ color: 'var(--color-text-muted)' }}>
              {meta ? text(meta.desc, meta.descEn) : ''}
            </p>
          </div>
          <div className="flex items-center gap-2">
            {activeCharCount > 0 && (
              <span className="text-xs tabular-nums mr-1" style={{ color: 'var(--color-text-muted)' }}>
                {activeCharCount.toLocaleString()} {text('字', 'characters')}
              </span>
            )}
            {saving && (
              <span className="text-xs mr-1" style={{ color: 'var(--color-accent)' }}>{text('保存中...', 'Saving...')}</span>
            )}
            {isDirty && !saving && (
              <HoverTip content={text('有未保存的修改', 'Unsaved changes')}>
              <span className="w-1.5 h-1.5 rounded-full flex-shrink-0 mr-1" style={{ backgroundColor: 'var(--color-warning)' }} aria-label={text('有未保存的修改', 'Unsaved changes')} />
              </HoverTip>
            )}
            <Button
              variant="ghost"
              size="icon"
              onClick={onReload}
              title={text('从磁盘重新加载（AI 生成完成后可点击刷新）', 'Reload from disk (refresh after AI generation completes)')}
              disabled={loading || !projectMatches}
            >
              <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
            </Button>
            {architectureStepKey && (
              <Button
                variant="ai"
                size="sm"
                onClick={onOpenArchitect}
                disabled={!projectMatches}
                title={generated
                  ? text(`交给架构助手完善「${meta?.label}」`, `Refine “${meta?.labelEn}” with architect`)
                  : text(`交给架构助手构思「${meta?.label}」`, `Plan “${meta?.labelEn}” with architect`)}
              >
                <Sparkles size={12} />
                {generated ? text('AI 完善', 'AI refine') : text('AI 构思', 'AI plan')}
              </Button>
            )}
            <Button
              variant="outline"
              size="sm"
              onClick={onSave}
              disabled={saving || !projectMatches}
              title={text('保存（Cmd+S）', 'Save (Cmd+S)')}
            >
              <Save size={13} />
              {saving ? text('保存中...', 'Saving...') : text('保存', 'Save')}
            </Button>
          </div>
        </div>

        {visibleBlockedMessage && (
          <div
            role="status"
            className="flex items-center gap-2 p-3 mb-4 rounded-lg text-xs"
            style={{
              color: 'var(--color-warning-text)',
              backgroundColor: 'var(--color-editor-bg)',
              border: '1px solid var(--color-border)'}}
          >
            <AlertTriangle size={13} className="flex-shrink-0" />
            <span>{visibleBlockedMessage}</span>
          </div>
        )}

        {isContentBlank && (
          <div className="p-3 mb-4 rounded-lg text-xs" style={{ backgroundColor: 'var(--color-editor-bg)', color: 'var(--color-text-muted)', border: '1px solid var(--color-border)' }}>
            {text(
              '尚未填写内容，点击右上角「AI 构思」或直接在此编辑...',
              'No content yet. Click “AI plan” in the top-right or start editing here...',
            )}
          </div>
        )}

        <SettingDocument>
          {sections.map(section => {
            const isEditing = Boolean(editingSectionIds[section.id])
            return (
              <SettingSection
                key={section.id}
                title={section.title}
                collapsed={Boolean(collapsedSections[section.id])}
                onToggle={() => onToggleSection(section.id)}
                clearDisabled={!section.content.trim()}
                onClear={() => onClearSection(section.id)}
                extraActions={
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => onToggleEditing(section.id)}
                    title={isEditing ? text('完成编辑并渲染', 'Done and render') : text('编辑小节内容', 'Edit section')}
                    className="gap-1 text-xs"
                  >
                    {isEditing ? <Check size={11} /> : <Pencil size={11} />}
                    {isEditing ? text('完成', 'Done') : text('编辑', 'Edit')}
                  </Button>
                }
              >
                <MarkdownDocumentBody
                  value={section.content}
                  onChange={(val) => onSectionChange(section.id, val)}
                  placeholder={section.placeholder}
                  isEditing={isEditing}
                  onStartEdit={() => onStartEdit(section.id)}
                  onEndEdit={() => onEndEdit(section.id)}
                />
              </SettingSection>
            )
          })}
          {!addingSection ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="mt-2 h-auto w-full gap-1.5 border border-dashed border-[var(--color-border)] py-2"
              title={text('在文档末尾手动新增一个小节', 'Add a section manually at the end of the document')}
              onClick={onStartAddSection}
            >
              <Plus size={13} />
              {text('新增小节', 'Add section')}
            </Button>
          ) : (
            <ArchSectionComposer
              text={text}
              onAdd={onAddSection}
              onCancel={onCancelAddSection}
            />
          )}
        </SettingDocument>
      </div>
    </div>
  )
}
