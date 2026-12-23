/**
 * 弹出式三栏合并视图弹窗 — 处理修稿与当前草稿的差异合并。
 * 从 DraftEditor 拆出的展示与合并协调组件。
 */

import { MergeDialogShell } from './MergeDialogShell'
import { useI18n } from '../i18n/use-i18n'
import type { DraftMeta } from '../../application/workflows/chapter-workflow'

export interface DraftMergeData {
  originalContent: string
  modifiedContent: string
  staleReason?: string | null
}

export interface DraftMergeDialogProps {
  open: boolean
  meta: DraftMeta | null
  mergeData: DraftMergeData | null
  onComplete: (resolvedContent: string) => void
  onClose: () => void
}

export function DraftMergeDialog({
  open,
  meta,
  mergeData,
  onComplete,
  onClose,
}: DraftMergeDialogProps) {
  const { text } = useI18n()

  if (!open || !mergeData) return null

  return (
    <MergeDialogShell
      open={open}
      title={text(
        `修稿合并 — 第${meta?.chapterNumber ?? ''}章 ${meta?.chapterTitle || '未知标题'}`,
        `Revision merge — Chapter ${meta?.chapterNumber ?? ''} ${meta?.chapterTitle || 'Untitled'}`,
      )}
      originalContent={mergeData.originalContent}
      modifiedContent={mergeData.modifiedContent}
      banner={mergeData.staleReason ? (
        <div role="alert" className="border-b border-[var(--color-border)] px-4 py-2 text-sm text-[var(--color-warning-text)]">
          {mergeData.staleReason}
        </div>
      ) : null}
      onComplete={onComplete}
      onCancel={onClose}
      onDismiss={onClose}
    />
  )
}
