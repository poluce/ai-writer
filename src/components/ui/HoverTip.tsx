/**
 * 跟随指针的悬停说明
 *
 * 现有 Tooltip 按触发元素定位，无法把气泡放到鼠标指针上方。
 * 本组件在指针上方留出空隙显示说明；上方空间不足时改放到指针下方或侧面，尽量不遮挡指针。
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

  const belowTop = cursorY + gap
  if (belowTop + tipHeight <= viewportHeight - VIEWPORT_PAD_PX) {
    return { left: centeredLeft, top: belowTop }
  }

  const sideTop = clampTop(cursorY - tipHeight / 2)
  const rightLeft = cursorX + gap
  if (rightLeft + tipWidth <= viewportWidth - VIEWPORT_PAD_PX) {
    return { left: rightLeft, top: sideTop }
  }
  const leftSide = cursorX - gap - tipWidth
  if (leftSide >= VIEWPORT_PAD_PX) {
    return { left: leftSide, top: sideTop }
  }

  return { left: centeredLeft, top: clampTop(aboveTop) }
}

interface HoverTipProps {
  content: string
  children: React.ReactElement<{
    onPointerEnter?: React.PointerEventHandler<HTMLElement>
    onPointerMove?: React.PointerEventHandler<HTMLElement>
    onPointerLeave?: React.PointerEventHandler<HTMLElement>
  }>
}

export function HoverTip({ content, children }: HoverTipProps) {
  const tipRef = React.useRef<HTMLDivElement>(null)
  const [cursor, setCursor] = React.useState<{ x: number; y: number } | null>(null)
  const [placement, setPlacement] = React.useState<HoverTipPlacement | null>(null)
  const visible = cursor !== null && content.length > 0

  const updateCursor = (event: React.PointerEvent<HTMLElement>) => {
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

  const child = React.Children.only(children)
  const trigger = React.cloneElement(child, {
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
  })

  return (
    <>
      {trigger}
      {visible && createPortal(
        <div
          ref={tipRef}
          role="tooltip"
          className={cn(
            'max-w-[240px] overflow-hidden px-3 py-2',
            'text-xs font-medium leading-relaxed whitespace-normal',
            'rounded-xl border border-[var(--color-border)]',
            'bg-[var(--color-sidebar)] text-[var(--color-text)]',
          )}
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
