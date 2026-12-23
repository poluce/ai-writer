import type { ReactNode } from 'react'
import { Check, Pencil } from 'lucide-react'
import { Button } from '../../ui/Button'
import { useI18n } from '../../i18n/use-i18n'
import type { AutoSaveState } from './use-novel-config-autosave'
import type { NovelConfigCoordinateGroup, NovelConfigProgress } from './novel-config-model'

const SAVE_LABELS: Record<Exclude<AutoSaveState, 'idle'>, readonly [string, string]> = {
  saved: ['已自动保存', 'Saved automatically'],
  pending: ['待保存', 'Unsaved'],
  saving: ['保存中…', 'Saving…'],
  error: ['保存失败', 'Save failed'],
}

export interface NovelConfigHeaderProps {
  coordinateGroups: readonly NovelConfigCoordinateGroup[]
  progress: NovelConfigProgress
  autoSaveState: AutoSaveState
  coordinatesOpen: boolean
  onToggleCoordinates: () => void
  onGenerateNext: () => void
  children?: ReactNode
}

/** 作品设定文档头部：标题、坐标摘要、补齐设定入口、完成度与自动保存状态。 */
export function NovelConfigHeader({
  coordinateGroups,
  progress,
  autoSaveState,
  coordinatesOpen,
  onToggleCoordinates,
  onGenerateNext,
  children,
}: NovelConfigHeaderProps) {
  const { text } = useI18n()
  const incomplete = progress.missingFields.length > 0
  const saveLabel = autoSaveState === 'idle' ? null : SAVE_LABELS[autoSaveState]

  return (
    <div className="novel-settings-head">
      <div className="novel-settings-title-row">
        <h1 className="novel-settings-title">{text('作品设定', 'Story settings')}</h1>
        <div className="novel-settings-head-actions">
          <div className="novel-settings-status">
            <span>{progress.filledCount} / {progress.trackedFields.length}</span>
            {incomplete && (
              <span className="novel-settings-next">
                {text('待补：', 'Missing: ')}
                {progress.missingFields.map(field => text(field.label[0], field.label[1])).join('、')}
              </span>
            )}
            {saveLabel && (
              <span
                className={`novel-settings-save${autoSaveState === 'error' ? ' error' : ''}`}
                aria-live="polite"
              >
                {autoSaveState === 'saved' ? <Check size={11} /> : null}
                {text(saveLabel[0], saveLabel[1])}
              </span>
            )}
          </div>
          {incomplete && (
            <Button size="sm" onClick={onGenerateNext}>
              {text('补齐设定', 'Fill gaps')}
            </Button>
          )}
          <Button
            variant={coordinatesOpen ? 'outline' : 'default'}
            aria-expanded={coordinatesOpen}
            onClick={onToggleCoordinates}
          >
            {coordinatesOpen ? null : <Pencil size={13} />}
            {coordinatesOpen ? text('收起', 'Hide') : text('编辑', 'Edit')}
          </Button>
        </div>
      </div>

      {coordinateGroups.length > 0 && (
        <div className="novel-settings-coords">
          {coordinateGroups.map(group => (
            <div key={group.key} className="novel-settings-coord-group">
              <span className="novel-settings-coord-label">{text(group.label[0], group.label[1])}</span>
              <span className="novel-settings-coord-value">{group.text}</span>
            </div>
          ))}
        </div>
      )}

      {children}
    </div>
  )
}
