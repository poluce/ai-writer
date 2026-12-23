import { MergeDialogShell } from '../../editor/MergeDialogShell'
import { useI18n } from '../../i18n/use-i18n'
import type { RevisionMergeView } from './editor-area-routes'

interface RevisionMergeDialogProps {
  view: RevisionMergeView | null
  onComplete: (mergedText: string) => Promise<void>
  onDismiss: () => void
  onCancel: () => void
}

/**
 * diff 合并视图 — 统一使用弹出式 Dialog（与 DraftEditor 一致）。
 * 仅当 view 非空时打开并挂载 ThreeWayMerge；关闭时交给 onDismiss 决定是否关闭 diff Tab。
 */
export function RevisionMergeDialog({
  view,
  onComplete,
  onDismiss,
  onCancel,
}: RevisionMergeDialogProps) {
  const { text } = useI18n()

  return (
    <MergeDialogShell
      open={view !== null}
      title={text(`修稿合并 — ${view?.name ?? '对比视图'}`, `Revision merge — ${view?.name ?? 'Comparison'}`)}
      originalContent={view?.originalContent ?? ''}
      modifiedContent={view?.content ?? ''}
      onComplete={onComplete}
      onCancel={onCancel}
      onDismiss={onDismiss}
    />
  )
}
