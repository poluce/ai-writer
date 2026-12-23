/* eslint-disable react-refresh/only-export-components */
/**
 * Vela 弹窗报错组件 — JetBrains / VSCode 风格
 *
 * 用于需要用户明确知晓的关键错误（如项目加载失败、文件读写错误等）。
 * 完全使用项目 CSS 变量，自动适配深色 / 浅色主题。
 *
 * 使用 CSS 动画（dialog-enter / dialog-exit / backdrop-enter）统一进出场效果。
 *
 * 用法：
 *   import { alertError } from '@/components/ui/AlertDialog'
 *   alertError('不是有效的 Vela 项目目录', { title: '打开项目失败' })
 */

import { useCallback, useRef } from 'react'
import { AlertCircle } from 'lucide-react'
import { Button } from './Button'
import { useI18n } from '../i18n/use-i18n'
import {
  imperativeBackdropAnimation,
  imperativeDialogAnimation,
  mountImperativeModal,
  useImperativeModalChrome,
} from './ImperativeModalHost'

interface AlertOptions {
  /** 弹窗标题，默认「发生错误」 */
  title?: string
  /** 确认按钮文字，默认「确定」 */
  confirmText?: string
}

interface AlertDialogProps extends AlertOptions {
  message: string
  onClose: () => void
}

function AlertDialog({
  title,
  message,
  confirmText,
  onClose,
}: AlertDialogProps) {
  const { text } = useI18n()
  const resolvedTitle = title ?? text('发生错误', 'Error')
  const resolvedConfirmText = confirmText ?? text('确定', 'OK')
  const closeActionRef = useRef<() => void>(() => {})
  const { isExiting, beginExit, primaryButtonRef } = useImperativeModalChrome({
    onEscape: () => closeActionRef.current(),
  })

  const handleClose = useCallback(() => {
    beginExit(onClose)
  }, [beginExit, onClose])
  closeActionRef.current = handleClose

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 10000,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: 'var(--color-backdrop)',
        backdropFilter: 'blur(8px)',
        pointerEvents: 'auto',
        animation: imperativeBackdropAnimation(true, isExiting),
      }}
      onClick={handleClose}
    >
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="alert-title"
        aria-describedby="alert-message"
        style={{
          backgroundColor: 'var(--color-bg)',
          border: '1px solid var(--color-border)',
          borderRadius: 'var(--radius-2xl)',
          boxShadow: 'var(--shadow-popover)',
          minWidth: 360,
          maxWidth: 460,
          width: '90vw',
          animation: imperativeDialogAnimation(isExiting, '0.3s'),
        }}
        onClick={event => event.stopPropagation()}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            padding: '12px 16px 10px',
            borderBottom: '1px solid var(--color-border)',
          }}
        >
          <AlertCircle
            size={15}
            style={{ color: 'var(--color-error)', flexShrink: 0 }}
          />
          <span
            id="alert-title"
            style={{
              fontSize: 13,
              fontWeight: 600,
              color: 'var(--color-text)',
              lineHeight: 1.3,
              flex: 1,
            }}
          >
          {resolvedTitle}
          </span>
        </div>

        <div
          id="alert-message"
          style={{
            padding: '14px 16px 16px',
            fontSize: 12,
            lineHeight: 1.7,
            color: 'var(--color-text-secondary)',
            whiteSpace: 'pre-wrap',
            wordBreak: 'break-word',
          }}
        >
          {message}
        </div>

        <div
          style={{
            display: 'flex',
            justifyContent: 'flex-end',
            padding: '0 16px 14px',
          }}
        >
          <Button
            ref={primaryButtonRef}
            variant="default"
            size="sm"
            onClick={handleClose}
          >
            {resolvedConfirmText}
          </Button>
        </div>
      </div>
    </div>
  )
}

/**
 * 显示弹窗报错，返回 Promise（用户确认后 resolve）。
 * 也可以不 await，fire-and-forget。
 *
 * @example
 * await alertError('不是有效的 Vela 项目目录', { title: '打开项目失败' })
 * alertError('写入失败，请检查磁盘权限。')
 */
export function alertError(
  message: string,
  options?: AlertOptions,
): Promise<void> {
  return mountImperativeModal<void>(finish => (
    <AlertDialog
      message={message}
      title={options?.title}
      confirmText={options?.confirmText}
      onClose={() => finish()}
    />
  ))
}
