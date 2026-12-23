/**
 * 三栏修稿合并弹窗壳：固定尺寸 Dialog + ThreeWayMerge。
 * DraftMergeDialog 与 RevisionMergeDialog 只负责标题、可选提示和回调。
 */

import type { ReactNode } from 'react'
import ThreeWayMerge from './ThreeWayMerge'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '../ui/Dialog'

export interface MergeDialogShellProps {
  open: boolean
  title: string
  originalContent: string
  modifiedContent: string
  banner?: ReactNode
  onComplete: (resolvedContent: string) => void | Promise<void>
  onCancel: () => void
  onDismiss: () => void
}

export function MergeDialogShell({
  open,
  title,
  originalContent,
  modifiedContent,
  banner,
  onComplete,
  onCancel,
  onDismiss,
}: MergeDialogShellProps) {
  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) onDismiss()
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
        onPointerDownOutside={(event) => event.preventDefault()}
        onEscapeKeyDown={(event) => event.preventDefault()}
      >
        <DialogHeader className="px-4 py-0" style={{ height: 38, display: 'flex', alignItems: 'center' }}>
          <DialogTitle className="flex items-center gap-2 text-[0.8rem]">
            {title}
          </DialogTitle>
        </DialogHeader>
        <div className="flex-1 overflow-hidden" style={{ height: 'calc(85vh - 38px - 1px)' }}>
          {open && (
            <div className="flex h-full flex-col">
              {banner}
              <div className="min-h-0 flex-1">
                <ThreeWayMerge
                  originalContent={originalContent}
                  modifiedContent={modifiedContent}
                  onComplete={onComplete}
                  onCancel={onCancel}
                />
              </div>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}
