import type { EditorTab } from '../../../shared/contracts/editor-tab'

/** 左右箭头切换 Tab 的方向。 */
export type TabSwitchDirection = 'left' | 'right'

/** 当前活跃 Tab；id 为空或找不到时返回 undefined。 */
export function findActiveTab(
  tabs: readonly EditorTab[],
  activeTabId: string | null,
): EditorTab | undefined {
  return tabs.find(tab => tab.id === activeTabId)
}

/**
 * tabs 非空但 activeTabId 无效时，返回第一个 Tab 的 id 供调用方补激活；
 * 当前活跃 Tab 有效或没有 Tab 时返回 null。
 */
export function resolveFallbackActiveTabId(
  tabs: readonly EditorTab[],
  activeTabId: string | null,
): string | null {
  if (tabs.length === 0) return null
  if (tabs.some(tab => tab.id === activeTabId)) return null
  return tabs[0].id
}

/**
 * 计算左右箭头切换后的目标 Tab id（循环切换）。
 * 没有 Tab 时返回 null；当前 id 找不到时，向左回到最后一个，向右落到第一个。
 */
export function resolveAdjacentTabId(
  tabs: readonly EditorTab[],
  activeTabId: string | null,
  direction: TabSwitchDirection,
): string | null {
  if (tabs.length === 0) return null
  const currentIndex = tabs.findIndex(tab => tab.id === activeTabId)
  const nextIndex = direction === 'left'
    ? (currentIndex <= 0 ? tabs.length - 1 : currentIndex - 1)
    : (currentIndex >= tabs.length - 1 ? 0 : currentIndex + 1)
  return tabs[nextIndex].id
}
