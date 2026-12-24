/**
 * 跟随指针的悬停说明
 *
 * 现有 Tooltip 按触发元素定位，无法把气泡放到鼠标指针上方。
 * 本组件在指针上方留出空隙显示说明；上方空间不足时改放到指针左侧或右侧，不放到指针下方，避免挡住鼠标。
 * 外观使用与菜单相同的面板表面、正文色、描边和弹出层阴影。
 */

import * as React from 'react'
import { createPortal } from 'react-dom'
import { cn } from '../../lib/utils'

const TIP_GAP_PX = 12
const VIEWPORT_PAD_PX = 8

interface HoverTipPlacement {
  left: number
  top: number
}

function placeHoverTipAboveCursor(
  cursorX: number,
  cursorY: number,
  tipWidth: number,
  tipHeight: number,
  viewportWidth = window.innerWidth,
  viewportHeight = window.innerHeight,
  gap = TIP_GAP_PX,
): HoverTipPlacement {
  const maxLeft = Math.max(VIEWPORT_PAD_PX, viewportWidth - tipWidth - VIEWPORT_PAD_PX)
  const maxTop = Math.max(VIEWPORT_PAD_PX, viewportHeight - tipHeight - VIEWPORT_PAD_PX)
  const clampLeft = (value: number) => Math.min(Math.max(value, VIEWPORT_PAD_PX), maxLeft)
  const clampTop = (value: number) => Math.min(Math.max(value, VIEWPORT_PAD_PX), maxTop)

  const centeredLeft = clampLeft(cursorX - tipWidth / 2)
  const aboveTop = cursorY - gap - tipHeight
  if (aboveTop >= VIEWPORT_PAD_PX) {
    return { left: centeredLeft, top: aboveTop }
  }

  const sideTop = clampTop(cursorY - tipHeight / 2)
  const rightLeft = cursorX + gap
  const leftSide = cursorX - gap - tipWidth
  const rightFits = rightLeft + tipWidth <= viewportWidth - VIEWPORT_PAD_PX
  const leftFits = leftSide >= VIEWPORT_PAD_PX
  if (rightFits && (!leftFits || (viewportWidth - cursorX) >= cursorX)) {
    return { left: rightLeft, top: sideTop }
  }
  if (leftFits) {
    return { left: leftSide, top: sideTop }
  }

  const roomRight = viewportWidth - cursorX
  if (roomRight >= cursorX) {
    return { left: clampLeft(rightLeft), top: sideTop }
  }
  return { left: clampLeft(leftSide), top: sideTop }
}

const HOVER_TIP_CLASS = cn(
  'max-w-[240px] overflow-hidden px-3 py-2',
  'text-xs font-medium leading-relaxed whitespace-normal',
  'rounded-xl border border-[var(--color-border)]',
  'bg-[var(--color-sidebar)] text-[var(--color-text)]',
)

function applyHoverTipChrome(tip: HTMLElement): void {
  tip.setAttribute('role', 'tooltip')
  tip.className = HOVER_TIP_CLASS
  tip.style.position = 'fixed'
  tip.style.zIndex = '9999'
  tip.style.pointerEvents = 'none'
  tip.style.width = 'max-content'
  tip.style.maxWidth = '240px'
  tip.style.boxShadow = 'var(--shadow-popover)'
}

function placeTipElement(tip: HTMLElement, cursorX: number, cursorY: number): void {
  const rect = tip.getBoundingClientRect()
  const placement = placeHoverTipAboveCursor(cursorX, cursorY, rect.width, rect.height)
  tip.style.left = `${placement.left}px`
  tip.style.top = `${placement.top}px`
  tip.style.visibility = 'visible'
}

interface HoverTipProps {
  content: string
  children: React.ReactElement
}

export function HoverTip({ content, children }: HoverTipProps) {
  const tipRef = React.useRef<HTMLDivElement>(null)
  const [cursor, setCursor] = React.useState<{ x: number; y: number } | null>(null)
  const [placement, setPlacement] = React.useState<HoverTipPlacement | null>(null)
  const visible = cursor !== null && content.length > 0

  const updateCursor = (event: React.PointerEvent<HTMLElement>) => {
    const nested = (event.target as HTMLElement | null)?.closest('[data-hover-tip-trigger]')
    if (nested && nested !== event.currentTarget) {
      setCursor(null)
      return
    }
    setCursor({ x: event.clientX, y: event.clientY })
  }

  React.useLayoutEffect(() => {
    if (!visible || !cursor || !tipRef.current) {
      setPlacement(null)
      return
    }
    const rect = tipRef.current.getBoundingClientRect()
    setPlacement(placeHoverTipAboveCursor(cursor.x, cursor.y, rect.width, rect.height))
  }, [visible, cursor, content])

  const child = React.Children.only(children) as React.ReactElement<{
    onPointerEnter?: React.PointerEventHandler<HTMLElement>
    onPointerMove?: React.PointerEventHandler<HTMLElement>
    onPointerLeave?: React.PointerEventHandler<HTMLElement>
  }>
  const trigger = React.cloneElement(child, {
    'data-hover-tip-trigger': '',
    onPointerEnter: (event: React.PointerEvent<HTMLElement>) => {
      child.props.onPointerEnter?.(event)
      updateCursor(event)
    },
    onPointerMove: (event: React.PointerEvent<HTMLElement>) => {
      child.props.onPointerMove?.(event)
      updateCursor(event)
    },
    onPointerLeave: (event: React.PointerEvent<HTMLElement>) => {
      child.props.onPointerLeave?.(event)
      setCursor(null)
    },
  } as Partial<typeof child.props> & { 'data-hover-tip-trigger': string })

  return (
    <>
      {trigger}
      {visible && createPortal(
        <div
          ref={tipRef}
          role="tooltip"
          className={HOVER_TIP_CLASS}
          style={{
            position: 'fixed',
            zIndex: 9999,
            pointerEvents: 'none',
            width: 'max-content',
            maxWidth: 240,
            left: placement?.left ?? VIEWPORT_PAD_PX,
            top: placement?.top ?? VIEWPORT_PAD_PX,
            visibility: placement ? 'visible' : 'hidden',
            boxShadow: 'var(--shadow-popover)',
          }}
        >
          {content}
        </div>,
        document.body,
      )}
    </>
  )
}

/** 有说明文字时用 HoverTip 包裹触发元素，否则原样返回。 */
export function withHoverTip(
  content: string | undefined | null | false,
  child: React.ReactElement,
): React.ReactElement {
  if (typeof content !== 'string' || content.length === 0) return child
  return <HoverTip content={content}>{child}</HoverTip>
}

/**
 * 给非 React 宿主（例如 CodeMirror Widget）绑定同一套指针跟随说明。
 * 返回解绑函数，宿主销毁时必须调用。
 */
export function bindHoverTip(element: HTMLElement, content: string): () => void {
  let tip: HTMLDivElement | null = null

  const hide = () => {
    tip?.remove()
    tip = null
  }

  const show = (event: PointerEvent) => {
    if (!content) return
    if (!tip) {
      tip = document.createElement('div')
      applyHoverTipChrome(tip)
      tip.textContent = content
      tip.style.left = `${VIEWPORT_PAD_PX}px`
      tip.style.top = `${VIEWPORT_PAD_PX}px`
      tip.style.visibility = 'hidden'
      document.body.appendChild(tip)
    }
    placeTipElement(tip, event.clientX, event.clientY)
  }

  element.addEventListener('pointerenter', show)
  element.addEventListener('pointermove', show)
  element.addEventListener('pointerleave', hide)

  return () => {
    hide()
    element.removeEventListener('pointerenter', show)
    element.removeEventListener('pointermove', show)
    element.removeEventListener('pointerleave', hide)
  }
}
