import { useCallback } from 'react'

import { guardFinalizePostProcessRetry } from '../../../application/workflows/workflow-guards'
import type { Locale } from '../../../i18n/types'
import type { FinalizationResult } from '../../../shared/contracts/finalization'
import type { ProjectData, ProjectSessionContext } from '../../../shared/ipc-channels'
import { useEditorStore } from '../../../stores/editor-store'
import type { I18nText } from '../../i18n/use-i18n'
import { toast } from '../../ui/Toast'
import { captureProjectSession, isProjectSessionCurrent, isProjectSessionPath } from '../../project-session-gate'
import { applyManuscriptPublishedTabs, type DraftEditorMeta } from './draft-editor-model'

export type ManuscriptPublicationRetrier = (
  finalizationId: string,
  projectSession: ProjectSessionContext,
) => Promise<FinalizationResult>

export interface UseDraftEditorRecoveryActionsInput {
  currentProject: ProjectData | null
  projectMatches: boolean
  projectKey: string
  meta: DraftEditorMeta | null
  tabId: string
  isChapterBusy: boolean
  locale: Locale
  text: I18nText
  retryManuscriptPublication: ManuscriptPublicationRetrier
}

export interface DraftEditorRecoveryActions {
  doRetryManuscriptPublication: () => Promise<void>
  doContinueFinalize: (stepKey?: string) => Promise<void>
}

/**
 * 定稿后的恢复请求生命周期：
 * - 实体稿发布失败后只按已提交的 finalizationId 重试，不再交回正文或路径。
 * - 定稿后处理失败后继续同一次定稿，只重跑失败的步骤，先经过工作流守卫再启动。
 */
export function useDraftEditorRecoveryActions(input: UseDraftEditorRecoveryActionsInput): DraftEditorRecoveryActions {
  const {
    currentProject,
    isChapterBusy,
    locale,
    meta,
    projectKey,
    projectMatches,
    retryManuscriptPublication,
    tabId,
    text,
  } = input

  /** 实体稿失败后只按已提交的 finalizationId 重试；不再交回正文或路径。 */
  const doRetryManuscriptPublication = useCallback(async () => {
    const projectSession = captureProjectSession(currentProject)
    if (!projectSession || !isProjectSessionPath(projectSession, projectKey)) return
    const finalizationId = useEditorStore.getState().tabs.find(
      tab => tab.id === tabId && tab.projectKey === projectKey,
    )?.finalizationId
    if (!finalizationId) return
    try {
      const result = await retryManuscriptPublication(finalizationId, projectSession)
      if (!isProjectSessionCurrent(projectSession)) return
      if (!result.success) {
        throw new Error(result.error || text('实体稿发布仍未完成', 'Manuscript publication is not complete.'))
      }
      useEditorStore.setState(state => ({
        tabs: applyManuscriptPublishedTabs(state.tabs, { tabId, projectKey, finalizationId }),
      }))
      toast.success(text('实体稿已发布', 'Manuscript published'))
    } catch (error) {
      if (!isProjectSessionCurrent(projectSession)) return
      toast.error(text(`实体稿发布失败：${error}`, 'Could not publish the manuscript.'))
    }
  }, [currentProject, projectKey, retryManuscriptPublication, tabId, text])

  /** 继续未完成的定稿 — 只重跑失败的后处理步骤 */
  const doContinueFinalize = useCallback(async (stepKey?: string) => {
    const projectSession = captureProjectSession(currentProject)
    if (!projectMatches || !currentProject || !meta || isChapterBusy || !projectSession || !isProjectSessionPath(projectSession, projectKey)) return
    try {
      const guard = await guardFinalizePostProcessRetry(meta.chapterNumber, projectKey, projectSession)
      if (!isProjectSessionCurrent(projectSession)) return
      if (!guard.ok) {
        toast.error(locale === 'zh-CN'
          ? (guard.message || text('无法继续定稿', 'Could not continue finalization.'))
          : text('无法继续定稿', 'Could not continue finalization.'))
        return
      }
      const { useWorkflowStore } = await import('../../../stores/workflow-store')
      const { createFinalizeWorkflow } = await import('../../../application/workflows/chapter-workflow')
      if (!isProjectSessionCurrent(projectSession)) return
      useWorkflowStore.getState().startWorkflow(
        createFinalizeWorkflow({
          projectPath: projectSession.projectPath,
          chapterNumber: meta.chapterNumber,
          chapterTitle: meta.chapterTitle ?? '',
          retryPostProcess: { stepKey },
        }, projectSession),
        false,
      )
    } catch (e) {
      if (!isProjectSessionCurrent(projectSession)) return
      toast.error(text(`继续定稿失败：${e}`, 'Could not continue finalization.'))
    }
  }, [currentProject, isChapterBusy, locale, meta, projectKey, projectMatches, text])

  return { doRetryManuscriptPublication, doContinueFinalize }
}
