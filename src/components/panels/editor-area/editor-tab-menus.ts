import type { EditorTab } from '../../../shared/contracts/editor-tab'
import type { I18nText } from '../../i18n/use-i18n'

export interface EditorMenuPosition {
  x: number
  y: number
}

/** Tab 右键菜单状态：目标 Tab 与鼠标视口坐标。 */
export interface EditorTabMenuState {
  tabId: string
  position: EditorMenuPosition
}

/** 菜单项点击后要执行的纯数据意图，由菜单 hook/协调器转成具体动作。 */
export type EditorMenuIntent =
  | { kind: 'close-tab'; tabId: string | null }
  | { kind: 'batch-close'; tabIds: string[] }
  | { kind: 'activate-tab'; tabId: string }

export interface EditorMenuActionItem {
  type: 'action'
  key: string
  label: string
  intent: EditorMenuIntent
  shortcut?: string
  disabled?: boolean
  danger?: boolean
}

export interface EditorMenuDividerItem {
  type: 'divider'
  key: string
}

export interface EditorMenuTabItem {
  type: 'tab'
  key: string
  label: string
  tabId: string
  active: boolean
}

export type EditorMenuEntry = EditorMenuActionItem | EditorMenuDividerItem | EditorMenuTabItem

/**
 * Tab 右键菜单模型。
 * 关闭其他/右侧/全部只针对非固定 Tab；关闭当前项对固定 Tab 禁用。
 */
export function buildTabContextMenuModel(
  tabs: readonly EditorTab[],
  tabId: string,
  text: I18nText,
): EditorMenuEntry[] {
  const tab = tabs.find(candidate => candidate.id === tabId)
  const tabIndex = tabs.findIndex(candidate => candidate.id === tabId)
  const hasOthers = tabs.length > 1
  const hasRight = tabIndex < tabs.length - 1
  const pinned = Boolean(tab?.pinned)

  return [
    {
      type: 'action',
      key: 'close',
      label: text('关闭', 'Close'),
      shortcut: '⌘W',
      disabled: pinned,
      intent: { kind: 'close-tab', tabId },
    },
    {
      type: 'action',
      key: 'close-others',
      label: text('关闭其他', 'Close others'),
      disabled: !hasOthers || pinned,
      intent: {
        kind: 'batch-close',
        tabIds: tabs.filter(t => t.id !== tabId && !t.pinned).map(t => t.id),
      },
    },
    {
      type: 'action',
      key: 'close-right',
      label: text('关闭右侧所有', 'Close all to the right'),
      disabled: !hasRight,
      intent: {
        kind: 'batch-close',
        tabIds: tabs.slice(tabIndex + 1).filter(t => !t.pinned).map(t => t.id),
      },
    },
    { type: 'divider', key: 'div1' },
    {
      type: 'action',
      key: 'close-all',
      label: text('关闭所有', 'Close all'),
      danger: true,
      intent: {
        kind: 'batch-close',
        tabIds: tabs.filter(t => !t.pinned).map(t => t.id),
      },
    },
  ]
}

/**
 * 三个点菜单模型：当前 Tab 的关闭操作 + 已打开 Tab 列表。
 * 已打开列表中的激活项通过 active 标记，由菜单组件渲染共享 Check 图标。
 */
export function buildMoreMenuModel(
  tabs: readonly EditorTab[],
  activeTabId: string | null,
  text: I18nText,
): EditorMenuEntry[] {
  const hasActive = !!activeTabId
  const activeTab = tabs.find(tab => tab.id === activeTabId)
  const activeIndex = tabs.findIndex(tab => tab.id === activeTabId)
  const hasOthers = tabs.length > 1
  const hasRight = activeIndex < tabs.length - 1

  const actionEntries: EditorMenuEntry[] = [
    {
      type: 'action',
      key: 'close-current',
      label: text('关闭', 'Close'),
      shortcut: '⌘W',
      disabled: !hasActive || Boolean(activeTab?.pinned),
      intent: { kind: 'close-tab', tabId: activeTabId },
    },
    {
      type: 'action',
      key: 'close-others',
      label: text('关闭其他', 'Close others'),
      disabled: !hasActive || !hasOthers,
      intent: {
        kind: 'batch-close',
        tabIds: tabs.filter(tab => tab.id !== activeTabId && !tab.pinned).map(tab => tab.id),
      },
    },
    {
      type: 'action',
      key: 'close-right',
      label: text('关闭右侧所有', 'Close all to the right'),
      disabled: !hasActive || !hasRight,
      intent: {
        kind: 'batch-close',
        tabIds: tabs.slice(activeIndex + 1).filter(tab => !tab.pinned).map(tab => tab.id),
      },
    },
    { type: 'divider', key: 'div-close' },
    {
      type: 'action',
      key: 'close-all',
      label: text('关闭所有', 'Close all'),
      danger: true,
      intent: {
        kind: 'batch-close',
        tabIds: tabs.filter(tab => !tab.pinned).map(tab => tab.id),
      },
    },
  ]

  if (tabs.length === 0) return actionEntries

  const openTabEntries: EditorMenuEntry[] = [
    { type: 'divider', key: 'div-list' },
    ...tabs.map((tab): EditorMenuTabItem => ({
      type: 'tab',
      key: `goto-${tab.id}`,
      label: tab.name,
      tabId: tab.id,
      active: tab.id === activeTabId,
    })),
  ]
  return [...actionEntries, ...openTabEntries]
}
