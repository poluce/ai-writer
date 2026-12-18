import type { EditorTab, EditorTabSaveSnapshot } from './contracts/editor-tab'

/**
 * 草稿 Tab 合并/保存的纯快照逻辑。
 *
 * 冻结必须发生在第一次 await 之前：这里只从调用方传入的 Tab 列表取值，
 * 不读取任何 store；store 绑定由 draft-store 显式完成。
 */
export interface FrozenOpenDraftTab {
  tabId: string
  snapshot: EditorTabSaveSnapshot
}

/** 合并/保存前冻结已打开草稿 Tab，避免 await 期间的新输入被当成提交基准。 */
export function freezeOpenDraftTabFromTabs(
  tabs: readonly EditorTab[],
  projectKey: string | undefined,
  filePath: string,
  fallbackContent: string,
): FrozenOpenDraftTab | undefined {
  const tab = tabs.find(candidate => (
    candidate.projectKey === projectKey && candidate.filePath === filePath
  ))
  if (!tab) return undefined
  return {
    tabId: tab.id,
    snapshot: {
      content: tab.content ?? fallbackContent,
      contentRevision: tab.contentRevision ?? 0,
    },
  }
}
