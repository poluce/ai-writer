import { useCallback } from 'react'

import type { EditorTab } from '../../../shared/contracts/editor-tab'
import type { ProjectData } from '../../../shared/ipc-channels'
import { useEditorStore } from '../../../stores/editor-store'
import { useI18n } from '../../i18n/use-i18n'
import {
  commitMergedRevision,
  savePhysicalChapterTab,
  saveRecoveryCandidateChapter,
} from './editor-area-save-flows'

export interface EditorSaveFlows {
  saveRecoveryCandidate: (content: string) => Promise<void>
  savePhysicalChapter: (content: string) => Promise<void>
  commitMergedRevision: (mergedText: string) => Promise<void>
  dismissRevisionMerge: () => void
  cancelRevisionMerge: () => void
}

/**
 * 把当前渲染的项目与活跃 Tab 绑定成编辑器保存/合并回调。
 *
 * 回调与原始内联处理器一样在每次渲染时基于当前 project/tab 闭包创建，
 * 真正的异步会话冻结与校验在 editor-area-save-flows 内完成。
 */
export function useEditorSaveFlows(
  project: ProjectData | null,
  activeTab: EditorTab | undefined,
): EditorSaveFlows {
  const { text } = useI18n()

  const saveRecoveryCandidate = useCallback(async (content: string) => {
    if (!activeTab) return
    await saveRecoveryCandidateChapter({ tab: activeTab, content, project })
  }, [activeTab, project])

  const savePhysicalChapter = useCallback(async (content: string) => {
    if (!activeTab) return
    await savePhysicalChapterTab({ tab: activeTab, content, project })
  }, [activeTab, project])

  const commitMerge = useCallback(async (mergedText: string) => {
    if (!activeTab) return
    await commitMergedRevision({ tab: activeTab, mergedText, project, text })
  }, [activeTab, project, text])

  // dialog 关闭时仅当活跃 Tab 仍是 diff 才关闭它；与原始 onOpenChange 保持一致。
  const dismissRevisionMerge = useCallback(() => {
    if (activeTab?.type === 'diff') useEditorStore.getState().closeTab(activeTab.id)
  }, [activeTab])

  const cancelRevisionMerge = useCallback(() => {
    if (activeTab) useEditorStore.getState().closeTab(activeTab.id)
  }, [activeTab])

  return {
    saveRecoveryCandidate,
    savePhysicalChapter,
    commitMergedRevision: commitMerge,
    dismissRevisionMerge,
    cancelRevisionMerge,
  }
}
