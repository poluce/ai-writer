import ThreeWayMerge from '../../editor/ThreeWayMerge'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '../../ui/Dialog'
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
    <Dialog
      open={view !== null}
      onOpenChange={(v) => {
        if (!v) onDismiss()
      }}
    >
      <DialogContent
        className="p-0"
        style={{
          width: '90vw',
          maxWidth: '90vw',
          height: '85vh',
          maxHeight: '85vh',
          overflow: 'hidden',
        }}
        onPointerDownOutside={(e) => e.preventDefault()}
        onEscapeKeyDown={(e) => e.preventDefault()}
      >
        <DialogHeader className="px-4 py-0" style={{ height: 38, display: 'flex', alignItems: 'center' }}>
          <DialogTitle className="flex items-center gap-2 text-[0.8rem]">
            {text(`修稿合并 — ${view?.name ?? '对比视图'}`, `Revision merge — ${view?.name ?? 'Comparison'}`)}
          </DialogTitle>
        </DialogHeader>
        <div className="flex-1 overflow-hidden" style={{ height: 'calc(85vh - 38px - 1px)' }}>
          {view && (
            <ThreeWayMerge
              originalContent={view.originalContent}
              modifiedContent={view.content}
              onComplete={onComplete}
              onCancel={onCancel}
            />
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}
