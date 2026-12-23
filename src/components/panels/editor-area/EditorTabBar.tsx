import {
  ArrowLeftRight,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  FileText,
  Globe,
  History,
  Map,
  MoreHorizontal,
  Users,
  X,
} from 'lucide-react'
import type { RefObject } from 'react'

import type { EditorTab } from '../../../shared/contracts/editor-tab'
import { useI18n } from '../../i18n/use-i18n'
import { HoverTip } from '../../ui/HoverTip'
import type { TabSwitchDirection } from './editor-tab-selection'

interface EditorTabBarProps {
  tabs: readonly EditorTab[]
  activeTabId: string | null
  tabBarRef: RefObject<HTMLDivElement | null>
  activeTabRef: RefObject<HTMLDivElement | null>
  moreButtonRef: RefObject<HTMLButtonElement | null>
  onActivateTab: (tabId: string) => void
  onTabContextMenu: (tabId: string, position: { x: number; y: number }) => void
  onCloseRequest: (tabId: string) => void
  onSwitchTab: (direction: TabSwitchDirection) => void
  onToggleMoreMenu: () => void
}

/** Tab 图标 */
function TabIcon({ type }: { type: EditorTab['type'] }) {
  if (type === 'config') return <BookOpen size={14} />
  if (type === 'character') return <Users size={14} />
  if (type === 'diff') return <ArrowLeftRight size={14} />
  if (type === 'chapter-card') return <BookOpen size={14} />
  if (type === 'world-building') return <Globe size={14} />
  if (type === 'world-map') return <Map size={14} />
  if (type === 'synopsis') return <Map size={14} />
  if (type === 'version-history') return <History size={14} />
  if (type === 'review-report') return <ClipboardCheck size={14} />
  return <FileText size={14} />
}

/**
 * 编辑器 Tab 条：可横向滚动的 Tab 列表 + 左/右切换箭头 + 三个点菜单入口。
 * 右键 Tab 会先激活它并请求打开上下文菜单；关闭按钮只发出请求，由关闭决定处理。
 */
export function EditorTabBar({
  tabs,
  activeTabId,
  tabBarRef,
  activeTabRef,
  moreButtonRef,
  onActivateTab,
  onTabContextMenu,
  onCloseRequest,
  onSwitchTab,
  onToggleMoreMenu,
}: EditorTabBarProps) {
  const { text } = useI18n()

  return (
    <div
      className="no-select flex items-center flex-shrink-0"
      style={{
        height: 'var(--height-tab)',
        backgroundColor: 'var(--color-tab-bg)',
        borderBottom: '1px solid var(--color-border)',
      }}
    >
      {/* Tab 列表可滚动区域 */}
      <div
        ref={tabBarRef}
        className="flex items-center flex-1 h-full overflow-x-auto"
        style={{ scrollbarWidth: 'none' }}
      >
        {tabs.map((tab) => (
          <div
            key={tab.id}
            ref={tab.id === activeTabId ? activeTabRef : undefined}
            className="group relative flex flex-shrink-0 cursor-pointer items-center transition-colors"
            style={{
              height: 28,
              gap: 7,
              padding: '0 10px',
              marginTop: 1,
              fontSize: 12,
              borderRadius: '6px 6px 0 0',
              backgroundColor: activeTabId === tab.id
                ? 'var(--color-tab-active)'
                : 'transparent',
              /* 激活 Tab：底部 2px 指示线 */
              boxShadow: activeTabId === tab.id
                ? 'inset 0 -2px 0 var(--color-tab-indicator)'
                : 'none',
              /* 无竖分割线 */
              borderRight: 'none',
              color: activeTabId === tab.id
                ? 'var(--color-text)'
                : 'var(--color-text-secondary)',
            }}
            onClick={() => onActivateTab(tab.id)}
            onContextMenu={e => {
              e.preventDefault()
              onTabContextMenu(tab.id, { x: e.clientX, y: e.clientY })
            }}
            onMouseEnter={e => {
              if (tab.id !== activeTabId) {
                e.currentTarget.style.backgroundColor = 'var(--color-hover)'
                e.currentTarget.style.color = 'var(--color-text)'
              }
            }}
            onMouseLeave={e => {
              if (tab.id !== activeTabId) {
                e.currentTarget.style.backgroundColor = 'transparent'
                e.currentTarget.style.color = 'var(--color-text-secondary)'
              }
            }}
          >
            <TabIcon type={tab.type} />
            <span className="max-w-[120px] truncate">{tab.name}</span>

            {/* 关闭按钮区域：dirty 时显示实心圆点（英文黑点），鼠标悬停展示关闭按钮 */}
            {tab.dirty ? (
              <HoverTip content={text('有未保存的修改，点击关闭', 'Unsaved changes; click to close')}>
              <span
                className="relative w-3.5 h-3.5 flex items-center justify-center ml-0.5 flex-shrink-0 rounded group/close hover:bg-[var(--color-hover)] cursor-pointer transition-colors"
                onClick={e => { e.stopPropagation(); onCloseRequest(tab.id) }}
                aria-label={text('有未保存的修改，点击关闭', 'Unsaved changes; click to close')}
              >
                {/* 默认显示实心圆点，颜色与标题栏警示灯一致 */}
                <span
                  className="w-1.5 h-1.5 rounded-full group-hover/close:hidden"
                  style={{ backgroundColor: 'var(--color-warning)' }}
                />
                {/* hover 时显示 X */}
                <X size={10} className="hidden group-hover/close:block" style={{ color: 'var(--color-text-muted)' }} />
              </span>
              </HoverTip>
            ) : (
              <button
                className="opacity-0 group-hover:opacity-100 ml-0.5 p-0.5 rounded transition-opacity"
                style={{ color: 'var(--color-text-muted)' }}
                onClick={e => { e.stopPropagation(); onCloseRequest(tab.id) }}
                onMouseEnter={e => (e.currentTarget.style.backgroundColor = 'var(--color-hover)')}
                onMouseLeave={e => (e.currentTarget.style.backgroundColor = 'transparent')}
              >
                <X size={11} />
              </button>
            )}
          </div>
        ))}
      </div>

      {/* 右侧操作区：左箭头 + 右箭头 + 三个点菜单（始终显示，类似 VSCode） */}
      <div
        className="flex items-center flex-shrink-0 h-full"
        style={{ borderLeft: '1px solid var(--color-border)' }}
      >
        <HoverTip content={text('上一个编辑器', 'Previous editor')}>
        <button
          className="icon-btn flex-shrink-0"
          onClick={() => onSwitchTab('left')}
          aria-label={text('上一个编辑器', 'Previous editor')}
        >
          <ChevronLeft size={14} />
        </button>
        </HoverTip>
        <HoverTip content={text('下一个编辑器', 'Next editor')}>
        <button
          className="icon-btn flex-shrink-0"
          onClick={() => onSwitchTab('right')}
          aria-label={text('下一个编辑器', 'Next editor')}
        >
          <ChevronRight size={14} />
        </button>
        </HoverTip>
        <HoverTip content={text('已打开的编辑器', 'Open editors')}>
        <button
          ref={moreButtonRef}
          className="icon-btn flex-shrink-0"
          aria-label={text('已打开的编辑器', 'Open editors')}
          onClick={onToggleMoreMenu}
        >
          <MoreHorizontal size={14} />
        </button>
        </HoverTip>
      </div>
    </div>
  )
}
