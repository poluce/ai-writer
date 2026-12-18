import { Check } from 'lucide-react'

import type { EditorTab } from '../../../shared/contracts/editor-tab'
import { ContextMenu, type ContextMenuEntry } from '../../ui/ContextMenu'
import { useI18n } from '../../i18n/use-i18n'
import {
  buildMoreMenuModel,
  buildTabContextMenuModel,
  type EditorMenuEntry,
  type EditorMenuIntent,
  type EditorMenuPosition,
  type EditorTabMenuState,
} from './editor-tab-menus'

interface EditorMenusProps {
  tabs: readonly EditorTab[]
  activeTabId: string | null
  tabMenu: EditorTabMenuState | null
  moreMenuOpen: boolean
  moreMenuPosition: EditorMenuPosition | null
  onCloseTabMenu: () => void
  onCloseMoreMenu: () => void
  onIntent: (intent: EditorMenuIntent) => void
}

/** 把纯菜单模型转成 ContextMenu 条目；激活 Tab 的勾选标记使用共享 lucide 图标。 */
function toContextMenuEntries(
  model: EditorMenuEntry[],
  onIntent: (intent: EditorMenuIntent) => void,
): ContextMenuEntry[] {
  return model.map((entry): ContextMenuEntry => {
    if (entry.type === 'divider') return { key: entry.key, type: 'divider' }
    if (entry.type === 'tab') {
      return {
        key: entry.key,
        label: entry.label,
        icon: entry.active
          ? <Check size={14} strokeWidth={2} aria-hidden="true" style={{ color: 'var(--color-accent)' }} />
          : undefined,
        onClick: () => onIntent({ kind: 'activate-tab', tabId: entry.tabId }),
      }
    }
    return {
      key: entry.key,
      label: entry.label,
      shortcut: entry.shortcut,
      disabled: entry.disabled,
      danger: entry.danger,
      onClick: () => onIntent(entry.intent),
    }
  })
}

/** Tab 右键菜单与“三个点”（已打开编辑器列表 + Tab 操作）菜单。 */
export function EditorMenus({
  tabs,
  activeTabId,
  tabMenu,
  moreMenuOpen,
  moreMenuPosition,
  onCloseTabMenu,
  onCloseMoreMenu,
  onIntent,
}: EditorMenusProps) {
  const { text } = useI18n()

  return (
    <>
      {/* Tab 右键菜单 */}
      {tabMenu && (
        <ContextMenu
          items={toContextMenuEntries(buildTabContextMenuModel(tabs, tabMenu.tabId, text), onIntent)}
          position={tabMenu.position}
          onClose={onCloseTabMenu}
        />
      )}

      {/* 三个点菜单（已打开的编辑器列表 + Tab 操作） */}
      {moreMenuOpen && moreMenuPosition && (
        <ContextMenu
          items={toContextMenuEntries(buildMoreMenuModel(tabs, activeTabId, text), onIntent)}
          position={moreMenuPosition}
          onClose={onCloseMoreMenu}
        />
      )}
    </>
  )
}
