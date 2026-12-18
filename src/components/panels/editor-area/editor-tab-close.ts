import type { EditorTab } from '../../../shared/contracts/editor-tab'
import type { I18nText } from '../../i18n/use-i18n'

/** 关闭单个 Tab 前的决定：忽略（不存在/固定）、直接关闭或弹确认。 */
export type TabCloseDecision =
  | { kind: 'ignore' }
  | { kind: 'close'; tabId: string }
  | { kind: 'confirm'; tabId: string }

export function resolveTabCloseDecision(tab: EditorTab | undefined): TabCloseDecision {
  if (!tab || tab.pinned) return { kind: 'ignore' }
  return tab.dirty ? { kind: 'confirm', tabId: tab.id } : { kind: 'close', tabId: tab.id }
}

/**
 * 批量关闭前的决定：固定 Tab 与不存在的 id 会被排除；只要可关闭列表中有一个
 * dirty Tab 就进入确认，确认框里仍一次性关闭全部可关闭 Tab。
 */
export type BatchCloseDecision =
  | { kind: 'none' }
  | { kind: 'close'; tabIds: string[] }
  | { kind: 'confirm'; tabIds: string[]; dirtyTabIds: string[] }

export function resolveBatchCloseDecision(
  tabs: readonly EditorTab[],
  tabIds: readonly string[],
): BatchCloseDecision {
  const closableIds = tabIds.filter((id) => {
    const tab = tabs.find(candidate => candidate.id === id)
    return !!tab && !tab.pinned
  })
  if (closableIds.length === 0) return { kind: 'none' }
  const dirtyTabIds = closableIds.filter(id => tabs.find(tab => tab.id === id)?.dirty)
  return dirtyTabIds.length > 0
    ? { kind: 'confirm', tabIds: closableIds, dirtyTabIds }
    : { kind: 'close', tabIds: closableIds }
}

/** 批量关闭确认弹窗的说明文案：统计待关闭总数与其中未保存的数量。 */
export function batchCloseConfirmDescription(
  tabIds: readonly string[] | null,
  tabs: readonly EditorTab[],
  text: I18nText,
): string {
  const ids = tabIds ?? []
  const dirtyCount = ids.filter(id => tabs.find(tab => tab.id === id)?.dirty).length
  const total = ids.length
  if (dirtyCount > 0) {
    return text(
      `即将关闭 ${total} 个文件，其中 ${dirtyCount} 个有未保存的修改。是否放弃修改并全部关闭？`,
      `Close ${total} files? ${dirtyCount} have unsaved changes that will be discarded.`,
    )
  }
  return text(`即将关闭 ${total} 个文件。`, `Close ${total} files.`)
}
