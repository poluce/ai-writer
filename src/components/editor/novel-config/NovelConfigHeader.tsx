import type { ReactNode } from 'react'
import { Check } from 'lucide-react'
import { Button } from '../../ui/Button'
import { useI18n } from '../../i18n/use-i18n'
import type { AutoSaveState } from './use-novel-config-autosave'
import type { NovelConfigProgress } from './novel-config-model'

const SAVE_LABELS: Record<AutoSaveState, readonly [string, string]> = {
  idle: ['自动保存', 'Auto-save'],
  saved: ['已自动保存', 'Saved automatically'],
  pending: ['待保存', 'Unsaved'],
  saving: ['保存中…', 'Saving…'],
  error: ['保存失败', 'Save failed'],
}

export interface NovelConfigHeaderProps {
  taggedContext: readonly string[]
  progress: NovelConfigProgress
  autoSaveState: AutoSaveState
  generating: boolean
  coordinatesOpen: boolean
  onToggleCoordinates: () => void
  onGenerateNext: () => void
  children?: ReactNode
}

/** 作品设定文档头部：标题、坐标摘要、补齐设定入口、完成度与自动保存状态。 */
export function NovelConfigHeader({
  taggedContext,
  progress,
  autoSaveState,
  generating,
  coordinatesOpen,
  onToggleCoordinates,
  onGenerateNext,
  children,
}: NovelConfigHeaderProps) {
  const { text } = useI18n()
  const [saveZh, saveEn] = SAVE_LABELS[autoSaveState]

  return (
    <div className="novel-settings-head">
      <div className="novel-settings-title-row">
        <div>
          <h1 className="novel-settings-title">{text('作品设定', 'Story settings')}</h1>
          {taggedContext.length > 0 && (
            <p className="novel-settings-sub">
              {taggedContext.map((part, index) => (
                <span key={`${part}-${index}`}>
                  {index > 0 && <span className="novel-settings-sep">·</span>}
                  {part}
                </span>
              ))}
            </p>
          )}
        </div>
        <div className="novel-settings-head-actions">
          <Button
            className="h-[33px] px-3.5 rounded-lg text-[12.5px]"
            onClick={onGenerateNext}
            disabled={generating}
          >
            {text('补齐设定', 'Fill gaps')}
          </Button>
          <Button
            variant="ghost"
            size="sm"
            aria-expanded={coordinatesOpen}
            onClick={onToggleCoordinates}
          >
            {coordinatesOpen ? text('收起作品坐标', 'Hide coordinates') : text('编辑作品坐标', 'Edit coordinates')}
          </Button>
        </div>
      </div>

      <div className="novel-settings-completion">
        <span>{text('设定完成', 'Settings')}</span>
        <span className="novel-settings-completion-bar" aria-hidden="true">
          <span style={{ width: `${progress.completionPercent}%` }} />
        </span>
        <span>{progress.filledCount} / {progress.trackedFields.length}</span>
        {progress.missingFields.length > 0 ? (
          <span className="novel-settings-next">
            {text('待补：', 'Missing: ')}
            {progress.missingFields.map(field => text(field.label[0], field.label[1])).join('、')}
          </span>
        ) : (
          <span className="novel-settings-next">{text('全部设定已填写', 'All settings filled')}</span>
        )}
        <span
          className={`novel-settings-save${autoSaveState === 'error' ? ' error' : ''}`}
          aria-live="polite"
        >
          {autoSaveState === 'saved' ? <Check size={11} /> : null}
          {text(saveZh, saveEn)}
        </span>
      </div>

      {children}
    </div>
  )
}
