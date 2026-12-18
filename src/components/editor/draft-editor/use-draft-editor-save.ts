import { useCallback, useEffect, useRef, useState } from 'react'

import type { ProjectData, ProjectSessionContext } from '../../../shared/ipc-channels'
import type { DraftStatus } from '../../../shared/draft-status'
import { countDraftUnits } from '../../../shared/draft-units'
import { fsWriteFileWithSession } from '../../../services/clients/file-client'
import { requireIpcSuccess } from '../../../services/ipc-result'
import { registerEditorExitSaveHandler, useEditorStore } from '../../../stores/editor-store'
import type { I18nText } from '../../i18n/use-i18n'
import { captureProjectSession, isProjectSessionCurrent, isProjectSessionPath } from '../../project-session-gate'
import {
  buildDraftSaveSnapshot,
  canSaveDraftTab,
  resolveDraftSaveTarget,
} from './draft-editor-model'

/** 绑定冻结会话的草稿正文写入；DraftEditor 注入数据库通道，其余介质在 hook 内路由。 */
export type DraftContentWriter = (
  projectSession: ProjectSessionContext,
  draftId: number,
  content: string,
  wordCount: number,
) => Promise<{ success: boolean; error?: string }>

/** 编辑器最近一次可见正文；退出保存与 AI 冻结只在 Tab 缺正文时回退到它。 */
export interface DraftBodyRef {
  current: string
}

export interface UseDraftEditorSaveInput {
  tabId: string
  filePath: string
  projectKey: string
  currentProject: ProjectData | null
  projectMatches: boolean
  status: DraftStatus
  viewingHistory: boolean
  currentBodyRef: DraftBodyRef
  text: I18nText
  writeDraftContent: DraftContentWriter
}

export interface DraftEditorSave {
  saving: boolean
  doSave: (draftContent: string) => Promise<void>
}

/**
 * 保存（vela://draft/ 走 DB，其他走 FS）与退出保存处理器登记。
 * 每个已挂载 Tab 保留自己的落盘闭包，切换活动 Tab 后退出保存仍按各自目标结算。
 */
export function useDraftEditorSave(input: UseDraftEditorSaveInput): DraftEditorSave {
  const {
    currentBodyRef,
    currentProject,
    filePath,
    projectKey,
    projectMatches,
    status,
    tabId,
    text,
    viewingHistory,
    writeDraftContent,
  } = input
  const [saving, setSaving] = useState(false)

  const doSave = useCallback(async (draftContent: string) => {
    if (viewingHistory) return
    const projectSession = captureProjectSession(currentProject)
    if (!projectMatches || !projectSession || !isProjectSessionPath(projectSession, projectKey)) return
    const targetTab = useEditorStore.getState().tabs.find(
      tab => tab.id === tabId && tab.projectKey === projectKey,
    )
    if (!canSaveDraftTab(targetTab, status)) return
    const saveSnapshot = buildDraftSaveSnapshot(targetTab, draftContent)
    setSaving(true)
    try {
      const target = resolveDraftSaveTarget(filePath)
      if (target.transport === 'database') {
        const result = await writeDraftContent(
          projectSession,
          target.draftId,
          saveSnapshot.content,
          countDraftUnits(saveSnapshot.content),
        )
        if (!result.success) throw new Error(result.error || text('草稿保存失败', 'Could not save the draft'))
      } else {
        requireIpcSuccess(
          await fsWriteFileWithSession(projectSession, filePath, saveSnapshot.content, projectSession.projectPath),
          '保存草稿文件',
        )
      }
      if (!isProjectSessionCurrent(projectSession)) return
      const currentTab = useEditorStore.getState().tabs.find(
        tab => tab.id === tabId && tab.projectKey === projectKey,
      )
      if (currentTab) {
        useEditorStore.getState().settleTabSave(currentTab.id, saveSnapshot)
      }
    } finally {
      if (isProjectSessionCurrent(projectSession)) setSaving(false)
    }
  }, [currentProject, filePath, projectKey, projectMatches, status, tabId, text, viewingHistory, writeDraftContent])

  const exitSaveRef = useRef(doSave)
  useEffect(() => {
    exitSaveRef.current = doSave
  })
  useEffect(() => {
    // 处理器刻意不在卸载时注销：editor-store 的 Tab 生命周期负责移除，切换 Tab 后旧处理器仍可退出保存。
    registerEditorExitSaveHandler({
      tabId,
      type: 'chapter',
      projectKey,
      save: () => exitSaveRef.current(currentBodyRef.current),
    })
  }, [currentBodyRef, projectKey, tabId])

  return { saving, doSave }
}
