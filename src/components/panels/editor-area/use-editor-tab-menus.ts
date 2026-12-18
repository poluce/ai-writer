import { useCallback, useRef, useState } from 'react'

import type {
  EditorMenuIntent,
  EditorMenuPosition,
  EditorTabMenuState,
} from './editor-tab-menus'

interface UseEditorTabMenusOptions {
  setActiveTab: (tabId: string) => void
  tryCloseTab: (tabId: string) => void
  tryBatchClose: (tabIds: string[]) => void
}

/**
 * Tab 右键菜单与“三个点”菜单的交互状态：
 * - 右键 Tab 先激活它再打开菜单；
 * - 三个点菜单按按钮矩形定位（右侧对齐，向下偏移 4px）；
 * - 菜单意图转成关闭/批量关闭/激活动作。
 */
export function useEditorTabMenus({
  setActiveTab,
  tryCloseTab,
  tryBatchClose,
}: UseEditorTabMenusOptions) {
  // ===== 三个点菜单状态 =====
  const [moreMenuOpen, setMoreMenuOpen] = useState(false)
  const [moreMenuPosition, setMoreMenuPosition] = useState<EditorMenuPosition | null>(null)
  const moreButtonRef = useRef<HTMLButtonElement>(null)

  // ===== Tab 右键菜单状态 =====
  const [tabMenu, setTabMenu] = useState<EditorTabMenuState | null>(null)

  const closeMoreMenu = useCallback(() => {
    setMoreMenuOpen(false)
    setMoreMenuPosition(null)
  }, [])

  const toggleMoreMenu = useCallback(() => {
    if (moreMenuOpen) {
      closeMoreMenu()
      return
    }

    const rect = moreButtonRef.current?.getBoundingClientRect()
    if (!rect) return

    setMoreMenuPosition({ x: rect.right - 200, y: rect.bottom + 4 })
    setMoreMenuOpen(true)
  }, [closeMoreMenu, moreMenuOpen])

  /** 打开 Tab 右键菜单：先激活目标 Tab，再记录鼠标位置。 */
  const openTabMenu = useCallback((tabId: string, position: EditorMenuPosition) => {
    setActiveTab(tabId)
    setTabMenu({ tabId, position })
  }, [setActiveTab])

  const closeTabMenu = useCallback(() => setTabMenu(null), [])

  const handleMenuIntent = useCallback((intent: EditorMenuIntent) => {
    if (intent.kind === 'close-tab') {
      if (intent.tabId) tryCloseTab(intent.tabId)
    } else if (intent.kind === 'batch-close') {
      tryBatchClose(intent.tabIds)
    } else {
      setActiveTab(intent.tabId)
    }
  }, [setActiveTab, tryCloseTab, tryBatchClose])

  return {
    tabMenu,
    moreMenuOpen,
    moreMenuPosition,
    moreButtonRef,
    openTabMenu,
    closeTabMenu,
    toggleMoreMenu,
    closeMoreMenu,
    handleMenuIntent,
  }
}
