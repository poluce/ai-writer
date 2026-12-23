/**
 * 自适应高度文本域 — 随内容增减及容器宽度变化自适应撑开高度。
 * 高度计算由 fitAutoGrowTextareaHeight / useAutoGrowTextareaHeight 统一提供。
 */

import {
  useEffect,
  useRef,
  type CSSProperties,
  type FocusEventHandler,
  type RefObject,
} from 'react'

export function fitAutoGrowTextareaHeight(
  element: HTMLTextAreaElement,
  minHeight: number,
): void {
  if (element.clientWidth <= 0 && element.offsetWidth <= 0) return
  element.style.height = 'auto'
  element.style.height = `${Math.max(element.scrollHeight, minHeight)}px`
}

export function useAutoGrowTextareaHeight(
  ref: RefObject<HTMLTextAreaElement | null>,
  value: string,
  minHeight: number,
  options?: { listenWindowResize?: boolean },
): void {
  const listenWindowResize = options?.listenWindowResize ?? false

  useEffect(() => {
    const element = ref.current
    if (!element) return

    const resize = () => {
      fitAutoGrowTextareaHeight(element, minHeight)
    }
    resize()

    let previousWidth = element.clientWidth || element.offsetWidth
    const observer = typeof ResizeObserver === 'undefined'
      ? null
      : new ResizeObserver(() => {
        const nextWidth = element.clientWidth || element.offsetWidth
        if (nextWidth === previousWidth) return
        previousWidth = nextWidth
        requestAnimationFrame(resize)
      })
    observer?.observe(element)

    if (listenWindowResize) {
      window.addEventListener('resize', resize)
    }
    return () => {
      observer?.disconnect()
      if (listenWindowResize) {
        window.removeEventListener('resize', resize)
      }
    }
  }, [listenWindowResize, minHeight, ref, value])
}

export interface AutoGrowTextareaProps {
  value: string
  onChange: (value: string) => void
  ariaLabel?: string
  placeholder?: string
  minHeight?: number
  className?: string
  style?: CSSProperties
  rows?: number
  readOnly?: boolean
  autoFocus?: boolean
  listenWindowResize?: boolean
  onFocus?: FocusEventHandler<HTMLTextAreaElement>
  onBlur?: FocusEventHandler<HTMLTextAreaElement>
}

const SYNOPSIS_TEXTAREA_CLASS =
  'w-full resize-none bg-transparent outline-none rounded-sm px-1 py-0.5 text-xs leading-relaxed font-mono overflow-hidden'

export function AutoGrowTextarea({
  value,
  onChange,
  ariaLabel,
  placeholder,
  minHeight = 24,
  className = SYNOPSIS_TEXTAREA_CLASS,
  style,
  rows = 1,
  readOnly = false,
  autoFocus = false,
  listenWindowResize = false,
  onFocus,
  onBlur,
}: AutoGrowTextareaProps) {
  const ref = useRef<HTMLTextAreaElement | null>(null)
  useAutoGrowTextareaHeight(ref, value, minHeight, { listenWindowResize })

  useEffect(() => {
    if (autoFocus) ref.current?.focus()
  }, [autoFocus])

  return (
    <textarea
      ref={ref}
      value={value}
      rows={rows}
      readOnly={readOnly}
      onChange={event => onChange(event.target.value)}
      aria-label={ariaLabel}
      placeholder={placeholder}
      className={className}
      style={{
        minHeight,
        overflow: 'hidden',
        overflowY: 'hidden',
        overflowX: 'hidden',
        ...style,
      }}
      onFocus={onFocus}
      onBlur={onBlur}
    />
  )
}
