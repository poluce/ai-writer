/* eslint-disable react-refresh/only-export-components */
/**
 * 命令式弹窗宿主：在 document.body 上挂载一次性 React root，
 * 统一进退场动画、Escape 关闭与主按钮聚焦。AlertDialog 与 Confirm 共用。
 */

import { createRoot } from 'react-dom/client'
import { useCallback, useEffect, useRef, useState, type ReactNode, type RefObject } from 'react'

export const IMPERATIVE_MODAL_EXIT_MS = 200

export function mountImperativeModal<T>(
  render: (finish: (value: T) => void) => ReactNode,
): Promise<T> {
  return new Promise(resolve => {
    const container = document.createElement('div')
    document.body.appendChild(container)

    const root = createRoot(container)
    const finish = (value: T) => {
      root.unmount()
      document.body.removeChild(container)
      resolve(value)
    }

    root.render(render(finish))
  })
}

export function useImperativeModalChrome(options: {
  onEscape: () => void
  overlay?: boolean
  onOutsidePointer?: () => void
}): {
  isExiting: boolean
  beginExit: (afterExit: () => void) => void
  primaryButtonRef: RefObject<HTMLButtonElement | null>
  dialogRef: RefObject<HTMLDivElement | null>
} {
  const { onEscape, overlay = true, onOutsidePointer } = options
  const [isExiting, setIsExiting] = useState(false)
  const primaryButtonRef = useRef<HTMLButtonElement>(null)
  const dialogRef = useRef<HTMLDivElement>(null)
  const onEscapeRef = useRef(onEscape)
  const onOutsidePointerRef = useRef(onOutsidePointer)
  onEscapeRef.current = onEscape
  onOutsidePointerRef.current = onOutsidePointer

  const beginExit = useCallback((afterExit: () => void) => {
    setIsExiting(true)
    setTimeout(afterExit, IMPERATIVE_MODAL_EXIT_MS)
  }, [])

  useEffect(() => {
    primaryButtonRef.current?.focus()
  }, [])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onEscapeRef.current()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  useEffect(() => {
    if (overlay) return
    const onPointer = (event: MouseEvent) => {
      if (dialogRef.current && !dialogRef.current.contains(event.target as Node)) {
        onOutsidePointerRef.current?.()
      }
    }
    document.addEventListener('mousedown', onPointer)
    return () => document.removeEventListener('mousedown', onPointer)
  }, [overlay])

  return { isExiting, beginExit, primaryButtonRef, dialogRef }
}

export function imperativeBackdropAnimation(overlay: boolean, isExiting: boolean): string | undefined {
  if (!overlay) return undefined
  if (isExiting) return 'backdrop-exit 0.15s ease-out both'
  return 'backdrop-enter 0.25s ease-out both'
}

export function imperativeDialogAnimation(isExiting: boolean, enterDuration: string): string {
  if (isExiting) return 'dialog-exit 0.15s ease-out both'
  return `dialog-enter ${enterDuration} var(--transition-spring) both`
}
