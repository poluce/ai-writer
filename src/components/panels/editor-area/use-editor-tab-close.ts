import { useCallback, useEffect, useState } from 'react'

import type { EditorTab } from '../../../shared/contracts/editor-tab'
import type { ProjectData } from '../../../shared/ipc-channels'
import { discardAndCloseEditorTab } from '../../../application/editor/editor-discard'
import { useEditorStore } from '../../../stores/editor-store'
import { captureProjectSession, isProjectSessionCurrent } from '../../project-session-gate'
import { resolveBatchCloseDecision, resolveTabCloseDecision } from './editor-tab-close'

interface UseEditorTabCloseOptions {
  tabs: readonly EditorTab[]
  currentProject: ProjectData | null
}

/**
 * 关闭/放弃 Tab 的交互状态与决定：
 * - ⌘W 关闭当前非固定 Tab（dirty 时弹确认）；
 * - 单个与批量关闭先按关闭决定直接关闭或进入确认；
 * - 确认“放弃修改”时冻结当前项目会话并调用 editor-discard，随后关闭确认框。
 */
export function useEditorTabClose({ tabs, currentProject }: UseEditorTabCloseOptions) {
  const [closeConfirm, setCloseConfirm] = useState<string | null>(null)
  const [batchCloseConfirm, setBatchCloseConfirm] = useState<string[] | null>(null)

  // 绑定 ⌘W 快捷键：关闭当前 Tab（带 dirty 检查）。
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (!((e.metaKey || e.ctrlKey) && (e.key === 'w' || e.key === 'W'))) return
      e.preventDefault()
      const { activeTabId, tabs: currentTabs } = useEditorStore.getState()
      if (!activeTabId) return
      const tab = currentTabs.find(candidate => candidate.id === activeTabId)
      const decision = resolveTabCloseDecision(tab)
      if (decision.kind === 'confirm') {
        setCloseConfirm(decision.tabId)
      } else if (decision.kind === 'close') {
        useEditorStore.getState().closeTab(decision.tabId)
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [])

  /** 尝试关闭 Tab：如果有未保存修改则弹确认对话框。 */
  const tryCloseTab = useCallback((tabId: string) => {
    const decision = resolveTabCloseDecision(tabs.find(tab => tab.id === tabId))
    if (decision.kind === 'confirm') {
      setCloseConfirm(decision.tabId)
    } else if (decision.kind === 'close') {
      useEditorStore.getState().closeTab(decision.tabId)
    }
  }, [tabs])

  /** 尝试批量关闭 Tab：若其中有 dirty Tab 则弹确认弹窗，否则直接全部关闭。 */
  const tryBatchClose = useCallback((tabIds: string[]) => {
    const decision = resolveBatchCloseDecision(tabs, tabIds)
    if (decision.kind === 'confirm') {
      setBatchCloseConfirm(decision.tabIds)
    } else if (decision.kind === 'close') {
      decision.tabIds.forEach(id => useEditorStore.getState().closeTab(id))
    }
  }, [tabs])

  const dismissCloseConfirm = useCallback(() => setCloseConfirm(null), [])
  const dismissBatchClose = useCallback(() => setBatchCloseConfirm(null), [])

  /** 确认放弃单个未保存 Tab：冻结会话仍有效时丢弃修改并关闭。 */
  const confirmDiscardClose = useCallback(() => {
    const projectSession = captureProjectSession(currentProject)
    if (closeConfirm && projectSession && isProjectSessionCurrent(projectSession)) {
      discardAndCloseEditorTab(closeConfirm, projectSession)
    }
    setCloseConfirm(null)
  }, [closeConfirm, currentProject])

  /** 确认放弃批量未保存 Tab：冻结会话仍有效时逐个丢弃修改并关闭。 */
  const confirmDiscardBatch = useCallback(() => {
    const projectSession = captureProjectSession(currentProject)
    if (batchCloseConfirm && projectSession && isProjectSessionCurrent(projectSession)) {
      batchCloseConfirm.forEach(id => discardAndCloseEditorTab(id, projectSession))
    }
    setBatchCloseConfirm(null)
  }, [batchCloseConfirm, currentProject])

  return {
    closeConfirm,
    batchCloseConfirm,
    tryCloseTab,
    tryBatchClose,
    dismissCloseConfirm,
    dismissBatchClose,
    confirmDiscardClose,
    confirmDiscardBatch,
  }
}
