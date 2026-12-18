import { useI18n } from '../../i18n/use-i18n'
import { Button } from '../../ui/Button'
import {
  formatDraftStatusLabel,
  type DraftEditorMeta,
  type DraftHistoryView,
  type DraftVersionOption,
} from './draft-editor-model'

export interface DraftEditorVersionControlProps {
  meta: DraftEditorMeta | null
  draftVersions: readonly DraftVersionOption[]
  historyView: DraftHistoryView | null
  viewingHistory: boolean
  displayVersion: number | undefined
  displayCharCount: number
  versionLoading: boolean
  onSelectVersion: (versionId: number) => void
  onBackToLatest: () => void
}

/** 工具栏左区：章节标题、版本号、历史版本切换与只读返回（切换版本时位置固定）。 */
export function DraftEditorVersionControl({
  meta,
  draftVersions,
  historyView,
  viewingHistory,
  displayVersion,
  displayCharCount,
  versionLoading,
  onSelectVersion,
  onBackToLatest,
}: DraftEditorVersionControlProps) {
  const { text, locale } = useI18n()

  return (
    <div className="flex items-center gap-1.5 min-w-0">
      <span className="text-xs font-medium truncate min-w-0" style={{ color: 'var(--color-text-secondary)' }}>
        {meta
          ? text(`第 ${meta.chapterNumber} 章 — ${meta.chapterTitle || '未知标题'}`, `Chapter ${meta.chapterNumber} — ${meta.chapterTitle || 'Untitled'}`)
          : text('草稿', 'Draft')}
      </span>
      {displayVersion !== undefined && (
        <span className="text-[0.7rem] flex-shrink-0" style={{ color: 'var(--color-text-muted)' }}>
          v{displayVersion}
        </span>
      )}
      {meta && draftVersions.length > 1 && (
        <div className="flex items-center gap-1.5 flex-shrink-0 ml-1">
          <select
            value={historyView?.id ?? meta.id}
            onChange={event => { onSelectVersion(Number(event.target.value)) }}
            disabled={versionLoading}
            aria-label={text('切换草稿版本', 'Switch draft version')}
            className="w-[132px] text-[0.7rem] rounded-md px-1.5 py-0.5 outline-none disabled:opacity-50"
            style={{
              backgroundColor: 'var(--color-hover)',
              color: 'var(--color-text-secondary)',
              border: '1px solid var(--color-border)'}}
          >
            {draftVersions.map(version => (
              <option key={version.id} value={version.id}>
                {`v${version.version} · ${formatDraftStatusLabel(version.status, text)}`}
              </option>
            ))}
          </select>
          {viewingHistory && (
            <span className="text-[0.7rem] tabular-nums flex-shrink-0" style={{ color: 'var(--color-text-muted)' }}>
              {text(`${displayCharCount.toLocaleString(locale)} 字 · 只读`, `${displayCharCount.toLocaleString(locale)} words · read-only`)}
            </span>
          )}
          {viewingHistory && (
            <Button variant="outline" size="sm" onClick={onBackToLatest}>
              {text('返回最新', 'Back to latest')}
            </Button>
          )}
        </div>
      )}
    </div>
  )
}
