/**
 * 助手输入框上方的建议菜单：键盘选择、悬停高亮与弹出层外观。
 * MentionMenu 与 SlashCommandMenu 注入各自的搜索结果和行内容。
 */
import { useState, useEffect, useRef, useCallback, type ReactNode } from 'react'

export interface ComposerSuggestMenuProps<T> {
  query: string
  results: readonly T[]
  getKey: (item: T) => string
  header: ReactNode
  width: number
  maxHeight: number
  onSelect: (item: T) => void
  onClose: () => void
  position?: { bottom: number; left: number }
  renderItem: (item: T, selected: boolean) => ReactNode
}

export default function ComposerSuggestMenu<T>({
  query,
  results,
  getKey,
  header,
  width,
  maxHeight,
  onSelect,
  onClose,
  position,
  renderItem,
}: ComposerSuggestMenuProps<T>) {
  const [selectedIndex, setSelectedIndex] = useState(0)
  const menuRef = useRef<HTMLDivElement>(null)
  const [prevQuery, setPrevQuery] = useState(query)

  if (query !== prevQuery) {
    setSelectedIndex(0)
    setPrevQuery(query)
  }

  const handleKeyDown = useCallback((event: KeyboardEvent) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      setSelectedIndex(index => Math.min(index + 1, results.length - 1))
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      setSelectedIndex(index => Math.max(index - 1, 0))
    } else if (event.key === 'Enter') {
      event.preventDefault()
      if (results[selectedIndex]) {
        onSelect(results[selectedIndex])
      }
    } else if (event.key === 'Escape') {
      event.preventDefault()
      onClose()
    }
  }, [results, selectedIndex, onSelect, onClose])

  useEffect(() => {
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [handleKeyDown])

  if (results.length === 0) return null

  return (
    <div
      ref={menuRef}
      className="absolute z-50 py-1 rounded-lg shadow-lg"
      style={{
        bottom: position?.bottom ?? 'calc(100% + 4px)',
        left: position?.left ?? 0,
        width,
        maxHeight,
        overflowY: 'auto',
        backgroundColor: 'var(--color-sidebar)',
        border: '1px solid var(--color-border)',
        boxShadow: '0 8px 24px rgba(0,0,0,0.25)',
      }}
    >
      <div className="text-[0.68rem] px-3 py-1" style={{ color: 'var(--color-text-muted)' }}>
        {header}
      </div>
      {results.map((item, index) => (
        <button
          key={getKey(item)}
          onClick={() => onSelect(item)}
          className="w-full flex items-center gap-2 px-3 py-1.5 text-xs text-left transition-colors"
          style={{
            backgroundColor: index === selectedIndex ? 'var(--color-hover)' : 'transparent',
            color: 'var(--color-text)',
          }}
          onMouseEnter={() => setSelectedIndex(index)}
        >
          {renderItem(item, index === selectedIndex)}
        </button>
      ))}
    </div>
  )
}
