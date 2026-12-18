import { useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Info } from 'lucide-react'

export interface NovelConfigCoordinatesFieldProps {
  label: string
  htmlFor?: string
  tipItems?: string[]
  children: ReactNode
}

/** 坐标表单字段：标签 + 可选悬浮提示（挂载到 body，避免被滚动容器裁切）。 */
export function NovelConfigCoordinatesField({
  label,
  htmlFor,
  tipItems,
  children,
}: NovelConfigCoordinatesFieldProps) {
  const [showTip, setShowTip] = useState(false)
  const iconRef = useRef<HTMLSpanElement>(null)
  const [tipPos, setTipPos] = useState({ top: 0, left: 0 })

  const openTip = () => {
    const rect = iconRef.current?.getBoundingClientRect()
    if (!rect) return
    const width = 260
    const left = Math.max(8, Math.min(rect.left + rect.width / 2 - width / 2, window.innerWidth - width - 8))
    setTipPos({ top: rect.top, left })
    setShowTip(true)
  }

  return (
    <div>
      <label htmlFor={htmlFor} className="mb-1 flex items-center gap-1 font-medium text-[var(--color-text-muted)]" style={{ fontSize: 11 }}>
        {label}
        {tipItems && tipItems.length > 0 && (
          <span
            ref={iconRef}
            style={{ display: 'inline-flex' }}
            onMouseEnter={openTip}
            onMouseLeave={() => setShowTip(false)}
          >
            <Info size={11} style={{ opacity: 0.5 }} />
            {showTip && createPortal(
              <div
                style={{
                  position: 'fixed',
                  top: tipPos.top,
                  left: tipPos.left,
                  transform: 'translateY(-100%) translateY(-6px)',
                  padding: '8px 12px',
                  borderRadius: 8,
                  fontSize: 11,
                  lineHeight: 1.6,
                  whiteSpace: 'pre-line',
                  color: 'var(--color-text)',
                  background: 'var(--color-bg-elevated, var(--color-sidebar))',
                  border: '1px solid var(--color-border)',
                  boxShadow: '0 4px 16px rgba(0,0,0,0.25)',
                  zIndex: 10000,
                  width: 260,
                  pointerEvents: 'none',
                }}
              >
                {tipItems.map((item, i) => (
                  <div key={i}>
                    <span style={{ color: 'var(--color-accent)', fontWeight: 600 }}>{item.split(/：|: /)[0]}</span>
                    {item.includes('：') ? '：' + item.split('：').slice(1).join('：') : ': ' + item.split(': ').slice(1).join(': ')}
                  </div>
                ))}
              </div>,
              document.body,
            )}
          </span>
        )}
      </label>
      {children}
    </div>
  )
}
