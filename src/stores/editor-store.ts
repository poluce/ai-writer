import { create } from 'zustand'

import { sameProjectPathKey } from '../shared/project-session-context'
import { useEditorDraftLedgerStore } from './editor-draft-ledger-store'
import { countUnsavedEditorItems } from '../shared/editor-unsaved'
import type { DraftTabWriter } from '../shared/project-editor-draft-ledger'
import type { EditorTab, EditorTabSaveSnapshot } from '../shared/contracts/editor-tab'
export type { EditorTab, EditorTabSaveSnapshot } from '../shared/contracts/editor-tab'

interface EditorState {
  /** 打开的 Tab 列表 */
  tabs: EditorTab[]
  /** 当前活跃的 Tab ID */
  activeTabId: string | null

  // ===== Actions =====
  /** 打开文件（如果已打开则激活） */
  openFile: (tab: EditorTab) => void
  /** 同步某项目可见内置编辑器的未保存状态。 */
  setProjectEditorDirty: (
    type: Extract<EditorTab['type'], 'character' | 'config' | 'chapter-card'>,
    projectKey: string,
    dirty: boolean,
  ) => void
  /** 关闭 Tab */
  closeTab: (tabId: string) => void
  /** 激活 Tab */
  setActiveTab: (tabId: string) => void
  /**
   * 更新 Tab 内容（标记 dirty）
   * 仅在「用户修改」时调用，会亮起未保存指示灯。
   */
  updateTabContent: (tabId: string, content: string) => void
  /**
   * 静默同步 Tab 内容（不标记 dirty，也不清除 dirty）
   * 用于「AI 生成完成后刷新」、「打开文件刷新」等非用户编辑场景。
   */
  syncTabContent: (tabId: string, content: string) => void
  /**
   * 标记 Tab 已保存（清除 dirty 标记）
   * 在保存成功后调用，使警示灯、Tab 圆点消失。
   */
  markTabSaved: (tabId: string, savedContent?: string) => void
  /** 按保存开始时的快照结算；期间有新输入时只更新已保存基准。 */
  settleTabSave: (tabId: string, snapshot: EditorTabSaveSnapshot) => void
  /** 结算修订合并；期间有新输入时保留当前正文与未保存状态。 */
  settleMergedRevision: (
    tabId: string,
    snapshot: EditorTabSaveSnapshot,
    mergedContent: string,
  ) => void
  /** 清空所有 Tab */
  clearTabs: () => void
  /** 只清理指定项目的 Tab 与后台草稿，保留其他项目的未保存内容。 */
  clearProjectTabs: (projectKey: string) => void
}

const BACKGROUND_LEDGER_BY_EDITOR_TYPE: Partial<Record<EditorTab['type'], string>> = {
  character: 'character-editor-drafts',
  config: 'config',
  'chapter-card': 'chapter-card-editor',
}
const PROJECT_SCOPED_BUILTIN_TYPES = new Set<EditorTab['type']>([
  'character',
  'config',
  'chapter-card',
  'world-building',
  'world-map',
  'chapter',
  'review-report',
  'version-history',
  'diff',
  'narrative-thread',
])

export interface EditorExitSaveHandler {
  tabId?: string
  type: EditorTab['type']
  projectKey?: string
  save: () => Promise<void>
}

const exitSaveHandlers = new Map<string, EditorExitSaveHandler>()

function exitSaveTypeKey(type: EditorTab['type'], projectKey: string): string {
  return `type:${type}:${projectKey}`
}

export function registerEditorExitSaveHandler(handler: EditorExitSaveHandler): () => void {
  const keys: string[] = []
  if (handler.tabId) keys.push(`tab:${handler.tabId}`)
  if (handler.projectKey && BACKGROUND_LEDGER_BY_EDITOR_TYPE[handler.type]) {
    keys.push(exitSaveTypeKey(handler.type, handler.projectKey))
  }
  for (const key of keys) exitSaveHandlers.set(key, handler)
  return () => {
    for (const key of keys) {
      if (exitSaveHandlers.get(key) === handler) exitSaveHandlers.delete(key)
    }
  }
}

// Editor components keep their registrations across active-tab unmounts.
// These store-owned removal paths are the handler lifetime boundary.
function removeEditorExitSaveHandlers(tab: EditorTab): void {
  exitSaveHandlers.delete(`tab:${tab.id}`)
  if (tab.projectKey && BACKGROUND_LEDGER_BY_EDITOR_TYPE[tab.type]) {
    exitSaveHandlers.delete(exitSaveTypeKey(tab.type, tab.projectKey))
  }
}

export function createProjectScopedEditorTabId(
  baseId: string,
  type: EditorTab['type'],
  projectKey?: string,
): string {
  if (!projectKey || !PROJECT_SCOPED_BUILTIN_TYPES.has(type)) return baseId
  return `${baseId}:${encodeURIComponent(projectKey)}`
}

function mapTab(
  tabs: EditorTab[],
  tabId: string,
  update: (tab: EditorTab) => EditorTab,
): EditorTab[] {
  return tabs.map(tab => tab.id === tabId ? update(tab) : tab)
}

function nextContentRevision(tab: EditorTab, contentChanged: boolean): number {
  const current = tab.contentRevision ?? 0
  if (contentChanged) return current + 1
  return current
}

function snapshotMatchesTab(tab: EditorTab, snapshot: EditorTabSaveSnapshot): boolean {
  return (tab.contentRevision ?? 0) === snapshot.contentRevision && tab.content === snapshot.content
}

function nextActiveTabId(
  tabs: EditorTab[],
  closingId: string,
  currentId: string | null,
): string | null {
  if (currentId !== closingId) return currentId
  return tabs.at(-1)?.id ?? null
}

function hasBackgroundProjectDraft(
  draftLedgers: Record<string, string>,
  tab: EditorTab,
): boolean {
  const ledgerKey = BACKGROUND_LEDGER_BY_EDITOR_TYPE[tab.type]
  if (!ledgerKey || !tab.projectKey) return false
  const content = draftLedgers[ledgerKey]
  if (!content) return false
  try {
    const parsed = JSON.parse(content) as { projects?: Array<{ projectKey?: unknown }> }
    return Array.isArray(parsed.projects)
      && parsed.projects.some(project => project.projectKey === tab.projectKey)
  } catch {
    return false
  }
}

export function resetEditorSessionStores(): void {
  useEditorStore.setState({ tabs: [], activeTabId: null })
  useEditorDraftLedgerStore.setState({ draftLedgers: {} })
}

export const useEditorStore = create<EditorState>()((set, get) => ({
  tabs: [],
  activeTabId: null,

  openFile: (tab) => {
    const projectScopedTab = {
      ...tab,
      id: createProjectScopedEditorTabId(tab.id, tab.type, tab.projectKey),
    }
    const tabWithDraftState = hasBackgroundProjectDraft(
      useEditorDraftLedgerStore.getState().draftLedgers,
      projectScopedTab,
    )
      ? { ...projectScopedTab, dirty: true }
      : projectScopedTab
    // diff 类型每次内容不同，只按 id 精确匹配（不走 filePath 去重）
    // 其他类型（含 review-report）按 filePath + type 去重
    const idOnly = tab.type === 'diff'
    const existing = get().tabs.find((t) =>
      t.id === tabWithDraftState.id ||
      (!idOnly
        && tabWithDraftState.filePath !== undefined
        && t.filePath === tabWithDraftState.filePath
        && t.type === tabWithDraftState.type
        && t.projectKey === tabWithDraftState.projectKey)
    )
    if (existing) {
      // diff / review-report 每次内容不同，强制更新内容后激活
      if (tabWithDraftState.type === 'diff' || tabWithDraftState.type === 'review-report') {
        set((s) => ({
          tabs: s.tabs.map((t) => t.id === existing.id ? { ...t, ...tabWithDraftState, id: tabWithDraftState.id } : t),
          activeTabId: tabWithDraftState.id,
        }))
      } else {
        set((s) => ({
          tabs: mapTab(s.tabs, existing.id, current => {
            const next: EditorTab = {
              ...current,
              name: tabWithDraftState.name,
            }
            if (tabWithDraftState.draftId !== undefined) next.draftId = tabWithDraftState.draftId
            if (tabWithDraftState.chapterNumber !== undefined) {
              next.chapterNumber = tabWithDraftState.chapterNumber
            }
            if (tabWithDraftState.draftStatus !== undefined) {
              next.draftStatus = tabWithDraftState.draftStatus
            }
            if (tabWithDraftState.narrativeThreadView !== undefined) {
              next.narrativeThreadView = tabWithDraftState.narrativeThreadView
              next.narrativeThreadViewRequest = (current.narrativeThreadViewRequest ?? 0) + 1
            }
            return next
          }),
          activeTabId: existing.id,
        }))
      }
    } else {
      let opened = tabWithDraftState
      if (
        tabWithDraftState.type === 'narrative-thread'
        && tabWithDraftState.narrativeThreadView !== undefined
      ) {
        opened = { ...tabWithDraftState, narrativeThreadViewRequest: 1 }
      }
      set((s) => ({
        tabs: [...s.tabs, opened],
        activeTabId: tabWithDraftState.id,
      }))
    }
  },

  setProjectEditorDirty: (type, projectKey, dirty) => {
    set((state) => ({
      tabs: state.tabs.map(tab => (
        tab.type === type && tab.projectKey === projectKey
          ? { ...tab, dirty }
          : tab
      )),
    }))
  },

  closeTab: (tabId) => {
    const { tabs, activeTabId } = get()
    // pinned Tab 不可关闭
    const target = tabs.find((t) => t.id === tabId)
    if (target?.pinned) return
    if (target) removeEditorExitSaveHandlers(target)
    const newTabs = tabs.filter((t) => t.id !== tabId)
    set({
      tabs: newTabs,
      activeTabId: nextActiveTabId(newTabs, tabId, activeTabId),
    })
  },

  setActiveTab: (tabId) => {
    set({ activeTabId: tabId })
  },

  updateTabContent: (tabId, content) => {
    set((s) => ({
      tabs: mapTab(s.tabs, tabId, tab => ({
        ...tab,
        content,
        contentRevision: (tab.contentRevision ?? 0) + 1,
        dirty: true,
      })),
    }))
  },

  // 静默刷新内容（不改变 dirty 标记，用于 AI 生成后刷新、打开文件同步等场景）
  syncTabContent: (tabId, content) => {
    set((s) => ({
      tabs: mapTab(s.tabs, tabId, tab => {
        const sameContent = content === tab.content
        return {
          ...tab,
          content,
          contentRevision: nextContentRevision(tab, !sameContent),
        }
      }),
    }))
  },

  // 标记 Tab 已保存 —— 清除 dirty 标记，使标题栏警示灯和 Tab 圆点消失
  markTabSaved: (tabId, savedContent) => {
    set((s) => ({
      tabs: mapTab(s.tabs, tabId, tab => {
        const next = { ...tab, dirty: false }
        if (savedContent !== undefined) next.savedContent = savedContent
        return next
      }),
    }))
  },

  settleTabSave: (tabId, snapshot) => {
    set((state) => ({
      tabs: mapTab(state.tabs, tabId, tab => ({
        ...tab,
        savedContent: snapshot.content,
        dirty: !snapshotMatchesTab(tab, snapshot),
      })),
    }))
  },

  settleMergedRevision: (tabId, snapshot, mergedContent) => {
    set((state) => ({
      tabs: mapTab(state.tabs, tabId, tab => {
        if (!snapshotMatchesTab(tab, snapshot)) {
          return {
            ...tab,
            savedContent: mergedContent,
            dirty: true,
          }
        }
        return {
          ...tab,
          content: mergedContent,
          savedContent: mergedContent,
          contentRevision: nextContentRevision(tab, tab.content !== mergedContent),
          dirty: false,
        }
      }),
    }))
  },

  clearTabs: () => {
    exitSaveHandlers.clear()
    set({ tabs: [], activeTabId: null })
  },

  clearProjectTabs: (projectKey) => {
    for (const tab of get().tabs) {
      if (tab.projectKey === projectKey) removeEditorExitSaveHandlers(tab)
    }
    useEditorDraftLedgerStore.getState().clearProjectLedgers(projectKey)
    set((state) => {
      const tabs = state.tabs.filter(tab => tab.projectKey !== projectKey)
      const activeTabId = state.activeTabId && tabs.some(tab => tab.id === state.activeTabId)
        ? state.activeTabId
        : (tabs.at(-1)?.id ?? null)
      return { tabs, activeTabId }
    })
  },
}))

/**
 * 拼出账本写入器：Tab 视图在 editor-store，账本在独立 ledger store。
 *
 * editor-store 已经拥有 Tab 生命周期与账本清理的协调职责，因此由它集中
 * 暴露跨两仓的组合；领域 store（角色、项目、放弃编辑）通过这里读写后台
 * 草稿，不再各自静态依赖 ledger store 或账本 helper。
 */
export function composeEditorDraftTabWriter(): DraftTabWriter {
  const editor = useEditorStore.getState()
  const ledgers = useEditorDraftLedgerStore.getState()
  return {
    tabs: editor.tabs,
    draftLedgers: ledgers.draftLedgers,
    setDraftLedger: ledgers.setDraftLedger,
    setProjectEditorDirty: editor.setProjectEditorDirty,
  }
}

/** 读取某个后台草稿账本的原始内容快照；不触发订阅，调用方自行解析。 */
export function readEditorDraftLedger(tabId: string): string | undefined {
  return useEditorDraftLedgerStore.getState().draftLedgers[tabId]
}

export async function saveDirtyEditorChangesForExit(currentProjectKey: string | undefined): Promise<void> {
  const initial = useEditorStore.getState()
  const initialLedgers = useEditorDraftLedgerStore.getState().draftLedgers
  if (countUnsavedEditorItems(initial.tabs, initialLedgers) === 0) return

  const handlers = new Set<EditorExitSaveHandler>()
  for (const tab of initial.tabs) {
    if (!tab.dirty) continue
    if (!tab.projectKey || !currentProjectKey || !sameProjectPathKey(tab.projectKey, currentProjectKey)) {
      throw new Error('另一个项目仍有未保存内容，请切回该项目后再保存或取消退出')
    }
    const handler = exitSaveHandlers.get(`tab:${tab.id}`)
      ?? exitSaveHandlers.get(exitSaveTypeKey(tab.type, tab.projectKey))
    if (!handler) throw new Error(`“${tab.name}”当前无法安全保存，请取消退出并在编辑器中保存`)
    handlers.add(handler)
  }

  for (const [ledgerKey, content] of Object.entries(initialLedgers)) {
    const type = Object.entries(BACKGROUND_LEDGER_BY_EDITOR_TYPE)
      .find(([, key]) => key === ledgerKey)?.[0] as EditorTab['type'] | undefined
    if (!type || !content) continue
    let projects: Array<{ projectKey?: unknown }>
    try {
      const parsed = JSON.parse(content) as { projects?: unknown }
      if (!Array.isArray(parsed.projects)) throw new Error('invalid ledger')
      projects = parsed.projects
    } catch {
      throw new Error('存在无法识别的未保存编辑内容，请取消退出并恢复该编辑器')
    }
    for (const project of projects) {
      if (typeof project.projectKey !== 'string') continue
      if (!currentProjectKey || !sameProjectPathKey(project.projectKey, currentProjectKey)) {
        throw new Error('另一个项目仍有未保存内容，请切回该项目后再保存或取消退出')
      }
      const handler = exitSaveHandlers.get(exitSaveTypeKey(type, project.projectKey))
      if (!handler) throw new Error('当前编辑内容无法安全保存，请取消退出并在对应编辑器中保存')
      handlers.add(handler)
    }
  }

  for (const handler of handlers) await handler.save()

  const settled = useEditorStore.getState()
  if (countUnsavedEditorItems(settled.tabs, useEditorDraftLedgerStore.getState().draftLedgers) !== 0) {
    throw new Error('保存期间仍有未保存修改，已取消退出')
  }
}
