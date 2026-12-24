import { useI18n } from '../i18n/use-i18n'


export interface UiAnnotationOverlayItem {
  id: string
  note: string
  targetRect: { top: number; left: number; width: number; height: number }
  noteRect: { top: number; left: number }
}

export interface UiAnnotationOverlayProps {
  items: readonly UiAnnotationOverlayItem[]
  onDismiss: (id: string) => void
  onDismissAll: () => void
}

const RING_PAD = 4

/**
 * 纯展示标注层：在目标旁边画圈并放置短注，不读取状态仓库。
 */
export function UiAnnotationOverlay({ items, onDismiss, onDismissAll }: UiAnnotationOverlayProps) {
  const { text } = useI18n()
  if (items.length === 0) return null

  return (
    <div
      className="pointer-events-none fixed inset-0 z-[80]"
      data-ui-annotation-overlay=""
    >
      {items.map((item) => {
        const ringTop = item.targetRect.top - RING_PAD
        const ringLeft = item.targetRect.left - RING_PAD
        const ringWidth = item.targetRect.width + RING_PAD * 2
        const ringHeight = item.targetRect.height + RING_PAD * 2
        return (
          <div key={item.id} data-ui-annotation-id={item.id}>
            <div
              data-ui-annotation-ring=""
              className="absolute rounded-md"
              style={{
                top: ringTop,
                left: ringLeft,
                width: ringWidth,
                height: ringHeight,
                border: '2px solid var(--color-accent)',
                boxShadow: '0 0 0 3px rgba(var(--color-accent-rgb), 0.18)',
              }}
            />
            <div
              data-ui-annotation-note=""
              className="pointer-events-auto absolute max-w-[240px] rounded-md px-2.5 py-2 text-xs"
              style={{
                top: item.noteRect.top,
                left: item.noteRect.left,
                backgroundColor: 'var(--color-raised)',
                color: 'var(--color-text)',
                border: '1px solid var(--color-border)',
                boxShadow: 'var(--shadow-popover)',
              }}
            >
              {item.note ? <p className="m-0 leading-5">{item.note}</p> : null}
              <button
                type="button"
                className="mt-1 text-[11px]"
                style={{ color: 'var(--color-text-muted)' }}
                onClick={() => onDismiss(item.id)}
              >
                {text('关闭', 'Dismiss')}
              </button>
            </div>
          </div>
        )
      })}
      {items.length > 1 && (
        <button
          type="button"
          className="pointer-events-auto absolute right-3 top-12 rounded-md px-2 py-1 text-xs"
          style={{
            backgroundColor: 'var(--color-raised)',
            color: 'var(--color-text)',
            border: '1px solid var(--color-border)',
          }}
          onClick={onDismissAll}
        >
          {text('全部关闭', 'Dismiss all')}
        </button>
      )}
    </div>
  )
}
