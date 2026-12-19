import type { EditorTab } from '../../../shared/contracts/editor-tab'
import type { DraftStatus } from '../../../shared/draft-status'
import { DraftEditorActions } from './DraftEditorActions'
import { DraftEditorReadonlyControls } from './DraftEditorReadonlyControls'
import { DraftEditorVersionControl } from './DraftEditorVersionControl'
import type { DraftEditorMeta, DraftHistoryView, DraftVersionOption } from './draft-editor-model'

export interface DraftEditorToolbarProps {
  meta: DraftEditorMeta | null
  status: DraftStatus
  isReadonly: boolean
  viewingHistory: boolean
  historyView: DraftHistoryView | null
  draftVersions: readonly DraftVersionOption[]
  displayVersion: number | undefined
  displayCharCount: number
  versionLoading: boolean
  charCount: number
  isDirty: boolean
  saving: boolean
  finalizationPending: boolean
  finalizationConflict: EditorTab['finalizationConflict']
  pendingRevisionCount: number
  aiDiffCount: number
  reviewCount: number
  annotationCount: number
  isChapterBusy: boolean
  hasProcessFailure: boolean
  onSelectVersion: (versionId: number) => void
  onBackToLatest: () => void
  onSave: () => void
  onRetryManuscript: () => void
  onOpenPendingRevision: () => void
  onScrollToDiff: () => void
  onOpenLatestReview: () => void
  onToggleAnnotations: () => void
  onOpenReview: () => void
  onFinalize: () => void
  onContinueFinalize: () => void
}

/**
 * 草稿编辑器顶部工具栏：左侧章节/版本，右侧按可编辑、只读或历史版本视图切换操作区。
 */
export function DraftEditorToolbar(props: DraftEditorToolbarProps) {
  const {
    meta,
    status,
    isReadonly,
    viewingHistory,
    historyView,
    draftVersions,
    displayVersion,
    displayCharCount,
    versionLoading,
    charCount,
    isDirty,
    saving,
    finalizationPending,
    finalizationConflict,
    pendingRevisionCount,
    aiDiffCount,
    reviewCount,
    annotationCount,
    isChapterBusy,
    hasProcessFailure,
    onSelectVersion,
    onBackToLatest,
    onSave,
    onRetryManuscript,
    onOpenPendingRevision,
    onScrollToDiff,
    onOpenLatestReview,
    onToggleAnnotations,
    onOpenReview,
    onFinalize,
    onContinueFinalize,
  } = props

  return (
    <div
      className="flex items-center justify-between gap-2 px-3 h-9 flex-shrink-0"
      style={{
        borderBottom: '1px solid var(--color-border)',
        backgroundColor: 'var(--color-editor-bg)'}}
    >
      <DraftEditorVersionControl
        meta={meta}
        draftVersions={draftVersions}
        historyView={historyView}
        viewingHistory={viewingHistory}
        displayVersion={displayVersion}
        displayCharCount={displayCharCount}
        versionLoading={versionLoading}
        onSelectVersion={onSelectVersion}
        onBackToLatest={onBackToLatest}
      />

      {!isReadonly && !viewingHistory && (
        <DraftEditorActions
          status={status}
          charCount={charCount}
          isDirty={isDirty}
          saving={saving}
          finalizationPending={finalizationPending}
          finalizationConflict={finalizationConflict}
          pendingRevisionCount={pendingRevisionCount}
          aiDiffCount={aiDiffCount}
          reviewCount={reviewCount}
          annotationCount={annotationCount}
          isChapterBusy={isChapterBusy}
          onSave={onSave}
          onRetryManuscript={onRetryManuscript}
          onOpenPendingRevision={onOpenPendingRevision}
          onScrollToDiff={onScrollToDiff}
          onOpenLatestReview={onOpenLatestReview}
          onToggleAnnotations={onToggleAnnotations}
          onOpenReview={onOpenReview}
          onFinalize={onFinalize}
        />
      )}

      {isReadonly && !viewingHistory && (
        <DraftEditorReadonlyControls
          status={status}
          charCount={charCount}
          finalizationPending={finalizationPending}
          isChapterBusy={isChapterBusy}
          hasProcessFailure={hasProcessFailure}
          meta={meta}
          onRetryManuscript={onRetryManuscript}
          onContinueFinalize={onContinueFinalize}
        />
      )}
    </div>
  )
}
