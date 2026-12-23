/* eslint-disable react-refresh/only-export-components */
/**
 * Vela 异步确认对话框
 *
 * 替代所有 window.confirm() 调用，返回 Promise<boolean>
 * 使用 CSS 动画（dialog-enter / dialog-exit / backdrop-enter）统一进出场效果。
 *
 * 用法：
 *   import { confirm } from '@/components/ui/Confirm'
 *   const ok = await confirm('确定要归档吗？', '归档后可在列表中恢复查看。')
 *   if (ok) { ... }
 */

import { useCallback, useRef } from 'react'
import { Button } from './Button'
import { useI18n } from '../i18n/use-i18n'
import {
  imperativeBackdropAnimation,
  imperativeDialogAnimation,
  mountImperativeModal,
  useImperativeModalChrome,
} from './ImperativeModalHost'

interface ConfirmOptions {
  title?: string
  message: string
  confirmText?: string
  cancelText?: string
  danger?: boolean
  /** 默认有全屏遮罩。字段清除等轻确认可关掉。 */
  overlay?: boolean
}

interface ConfirmDialogProps extends ConfirmOptions {
  onResolve: (value: boolean) => void
}

function ConfirmDialog({
  title,
  message,
  confirmText,
  cancelText,
  danger = false,
  overlay = true,
  onResolve}: ConfirmDialogProps) {
  const { text } = useI18n()
  const resolvedTitle = title ?? text('确认操作', 'Confirm action')
  const resolvedConfirmText = confirmText ?? text('确认', 'Confirm')
  const resolvedCancelText = cancelText ?? text('取消', 'Cancel')
  const cancelActionRef = useRef<() => void>(() => {})
  const { isExiting, beginExit, primaryButtonRef, dialogRef } = useImperativeModalChrome({
    onEscape: () => cancelActionRef.current(),
    overlay,
    onOutsidePointer: () => cancelActionRef.current(),
  })

  const handleCancel = useCallback(() => {
    beginExit(() => onResolve(false))
  }, [beginExit, onResolve])
  cancelActionRef.current = handleCancel

  const handleConfirm = () => {
    beginExit(() => onResolve(true))
  }

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 9998,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: overlay ? 'var(--color-backdrop)' : 'transparent',
        backdropFilter: overlay ? 'blur(8px)' : 'none',
        pointerEvents: overlay ? 'auto' : 'none',
        animation: imperativeBackdropAnimation(overlay, isExiting),
      }}
      onClick={overlay ? handleCancel : undefined}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal={overlay}
        style={{
          pointerEvents: 'auto',
          backgroundColor: 'var(--color-sidebar)',
          border: '1px solid var(--color-border)',
          borderRadius: 'var(--radius-2xl)',
          boxShadow: 'var(--shadow-popover)',
          padding: '20px 24px',
          minWidth: 320,
          maxWidth: 460,
          animation: imperativeDialogAnimation(isExiting, '0.25s')}}
        onClick={event => event.stopPropagation()}
      >
        <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--color-text)', marginBottom: 10 }}>
          {resolvedTitle}
        </div>

        <div
          style={{
            fontSize: 12,
            color: 'var(--color-text-secondary)',
            lineHeight: 1.65,
            whiteSpace: 'pre-wrap',
            marginBottom: 20}}
        >
          {message}
        </div>

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <Button variant="ghost" size="sm" onClick={handleCancel}>
            {resolvedCancelText}
          </Button>
          <Button
            ref={primaryButtonRef}
            variant={danger ? 'destructive' : 'default'}
            size="sm"
            onClick={handleConfirm}
          >
            {resolvedConfirmText}
          </Button>
        </div>
      </div>
    </div>
  )
}

/**
 * 显示确认对话框，返回 Promise<boolean>
 *
 * @example
 * const ok = await confirm('确定要删除此草稿吗？', { danger: true })
 */
export function confirm(
  message: string,
  options?: Partial<Omit<ConfirmOptions, 'message'>>,
): Promise<boolean> {
  return mountImperativeModal<boolean>(finish => (
    <ConfirmDialog
      message={message}
      title={options?.title}
      confirmText={options?.confirmText}
      cancelText={options?.cancelText}
      danger={options?.danger}
      overlay={options?.overlay}
      onResolve={finish}
    />
  ))
}
