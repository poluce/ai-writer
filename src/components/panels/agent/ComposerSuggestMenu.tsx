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
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([])
  const pointerRef = useRef<{ x: number; y: number } | null>(null)
  const [prevQuery, setPrevQuery] = useState(query)

  if (query !== prevQuery) {
    setSelectedIndex(0)
    setPrevQuery(query)
  }

  const resultCount = results.length
  // 搜索结果可能在异步加载后缩短；始终以当前列表内的高亮项为准。
  const activeIndex = resultCount > 0 ? Math.min(selectedIndex, resultCount - 1) : -1

  // 菜单高度有限，键盘把高亮移到可视区外时，把当前项滚回菜单可视范围，
  // 否则用户按下方向键后看不到选中的是哪一条。
  useEffect(() => {
    if (activeIndex < 0) return
    itemRefs.current[activeIndex]?.scrollIntoView({ block: 'nearest' })
  }, [activeIndex, resultCount])

  const handleKeyDown = useCallback((event: KeyboardEvent) => {
    // 输入法组合期间的按键属于输入法本身（翻候选、确认候选），不能当作菜单选择。
    if (event.isComposing || event.keyCode === 229) return
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      setSelectedIndex(index => Math.min(index + 1, resultCount - 1))
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      setSelectedIndex(index => Math.max(index - 1, 0))
    } else if (event.key === 'Enter') {
      event.preventDefault()
      if (results[activeIndex]) {
        onSelect(results[activeIndex])
      }
    } else if (event.key === 'Escape') {
      event.preventDefault()
      onClose()
    }
  }, [results, resultCount, activeIndex, onSelect, onClose])

  useEffect(() => {
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [handleKeyDown])

  if (resultCount === 0) return null

  return (
    <div
      ref={menuRef}
      role="listbox"
      aria-label={typeof header === 'string' ? header : undefined}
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
          ref={element => { itemRefs.current[index] = element }}
          type="button"
          role="option"
          aria-selected={index === activeIndex}
          onClick={() => onSelect(item)}
          className="w-full flex items-center gap-2 px-3 py-1.5 text-xs text-left transition-colors"
          style={{
            backgroundColor: index === activeIndex ? 'var(--color-hover)' : 'transparent',
            color: 'var(--color-text)',
          }}
          onMouseMove={event => {
            // 只有指针位置真的变了才把悬停项设为高亮；列表滚动时指针虽停在原处，
            // 却会有新的选项滑到指针下面，不能因此夺走键盘选中的项。
            const last = pointerRef.current
            if (last && last.x === event.clientX && last.y === event.clientY) return
            pointerRef.current = { x: event.clientX, y: event.clientY }
            setSelectedIndex(index)
          }}
        >
          {renderItem(item, index === activeIndex)}
        </button>
      ))}
    </div>
  )
}
