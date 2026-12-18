import type { EditorTab } from '../../../shared/contracts/editor-tab'
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '../../ui/Dialog'
import { Button } from '../../ui/Button'
import { useI18n } from '../../i18n/use-i18n'
import { batchCloseConfirmDescription } from './editor-tab-close'

interface EditorCloseConfirmDialogsProps {
  tabs: readonly EditorTab[]
  closeConfirm: string | null
  batchCloseConfirm: readonly string[] | null
  onDismissCloseConfirm: () => void
  onDismissBatchClose: () => void
  onConfirmDiscardClose: () => void
  onConfirmDiscardBatch: () => void
}

/** 关闭未保存 Tab 的单个/批量确认弹窗；放弃动作由调用方按冻结项目会话执行。 */
export function EditorCloseConfirmDialogs({
  tabs,
  closeConfirm,
  batchCloseConfirm,
  onDismissCloseConfirm,
  onDismissBatchClose,
  onConfirmDiscardClose,
  onConfirmDiscardBatch,
}: EditorCloseConfirmDialogsProps) {
  const { text } = useI18n()

  return (
    <>
      {/* 关闭未保存 Tab 确认弹窗 */}
      <Dialog
        open={closeConfirm !== null}
        onOpenChange={v => { if (!v) onDismissCloseConfirm() }}
      >
        <DialogContent className="max-w-[380px]">
          <DialogHeader>
            <DialogTitle>{text('关闭未保存的文件', 'Close unsaved file')}</DialogTitle>
            <DialogDescription>
              {text(`「${tabs.find(tab => tab.id === closeConfirm)?.name ?? '该文件'}」有未保存的修改。是否放弃修改并关闭？`, `“${tabs.find(tab => tab.id === closeConfirm)?.name ?? 'This file'}” has unsaved changes. Discard them and close?`)}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2">
            <Button variant="ghost" onClick={onDismissCloseConfirm}>
              {text('取消', 'Cancel')}
            </Button>
            <Button
              variant="destructive"
              onClick={onConfirmDiscardClose}
            >
              {text('放弃修改', 'Discard changes')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 批量关闭未保存 Tab 确认弹窗 */}
      <Dialog
        open={batchCloseConfirm !== null}
        onOpenChange={v => { if (!v) onDismissBatchClose() }}
      >
        <DialogContent className="max-w-[400px]">
          <DialogHeader>
            <DialogTitle>{text('关闭多个文件', 'Close multiple files')}</DialogTitle>
            <DialogDescription>
              {batchCloseConfirmDescription(batchCloseConfirm, tabs, text)}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2">
            <Button variant="ghost" onClick={onDismissBatchClose}>
              {text('取消', 'Cancel')}
            </Button>
            <Button
              variant="destructive"
              onClick={onConfirmDiscardBatch}
            >
              {text('放弃修改并关闭', 'Discard and close')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
