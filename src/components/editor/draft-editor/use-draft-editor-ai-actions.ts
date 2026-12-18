import { useCallback } from 'react'

import type { FrozenDraftSourceIdentity } from '../../../application/workflows/chapter-workflow'
import type { ProjectData, ProjectSessionContext } from '../../../shared/ipc-channels'
import type { ReviewDimensionKey } from '../../../shared/review-dimensions'
import { captureFinalizationSnapshot } from '../../../services/finalization-snapshot'
import { useAgentStore } from '../../../stores/agent-store'
import { useEditorStore } from '../../../stores/editor-store'
import { useLayoutStore } from '../../../stores/layout-store'
import { getI18nState, type I18nText } from '../../i18n/use-i18n'
import { confirm } from '../../ui/Confirm'
import { toast } from '../../ui/Toast'
import { captureProjectSession, isProjectSessionCurrent, isProjectSessionPath } from '../../project-session-gate'
import {
  applyCapturedFinalizationTabs,
  resolveFinalizationDraftTab,
  type DraftEditorMeta,
} from './draft-editor-model'
import { buildReviewPrompt } from './draft-editor-selection'
import {
  buildFrozenDraftSource,
  isDraftTargetTab,
  matchesFrozenDraftSource,
} from './draft-editor-source'
import type { DraftBodyRef } from './use-draft-editor-save'

export interface UseDraftEditorAiActionsInput {
  currentProject: ProjectData | null
  projectMatches: boolean
  projectKey: string
  meta: DraftEditorMeta | null
  tabId: string
  filePath: string
  isChapterBusy: boolean
  currentBodyRef: DraftBodyRef
  doSave: (draftContent: string) => Promise<void>
  text: I18nText
}

export interface DraftEditorAiActions {
  doReview: (selectedDimensions: readonly ReviewDimensionKey[]) => Promise<void>
  doFinalize: () => Promise<void>
}

interface FreezeDraftSourceInput {
  meta: DraftEditorMeta
  tabId: string
  projectKey: string
  currentBodyRef: DraftBodyRef
  doSave: (draftContent: string) => Promise<void>
  text: I18nText
}

/** 落盘当前正文并冻结 AI 操作的源稿身份；身份失效时提示并拒绝启动。 */
async function freezeDraftSourceForAI(
  projectSession: ProjectSessionContext,
  input: FreezeDraftSourceInput,
): Promise<{ body: string; sourceDraft: FrozenDraftSourceIdentity } | null> {
  const { currentBodyRef, doSave, meta, projectKey, tabId, text } = input
  const targetTab = useEditorStore.getState().tabs.find(
    tab => tab.id === tabId && tab.projectKey === projectKey,
  )
  if (!isDraftTargetTab(targetTab, meta.id)) {
    toast.warning(text(
      '当前草稿身份已变化，请重新打开后再执行 AI 操作',
      'The current draft identity changed. Reopen it before running the AI action.',
    ))
    return null
  }
  const body = targetTab.content ?? currentBodyRef.current
  const sourceDraft = buildFrozenDraftSource(meta, targetTab)
  if (targetTab.dirty) await doSave(body)
  if (!isProjectSessionCurrent(projectSession)) return null
  return Object.freeze({ body, sourceDraft })
}

/**
 * AI 审稿与定稿的请求生命周期：
 * - 审稿：先落盘并核对冻结源稿，再把提示词交给审稿助手（只读审查）。
 * - 定稿：确认后冻结编辑器可见正文与草稿身份，再启动最终化工作流。
 */
export function useDraftEditorAiActions(input: UseDraftEditorAiActionsInput): DraftEditorAiActions {
  const {
    currentBodyRef,
    currentProject,
    doSave,
    filePath,
    isChapterBusy,
    meta,
    projectKey,
    projectMatches,
    tabId,
    text,
  } = input

  /** 执行 AI 审稿 —— 审稿助手接管：先落盘当前正文，再带着章节与维度切到审稿助手。 */
  const doReview = useCallback(async (selectedDimensions: readonly ReviewDimensionKey[]) => {
    const projectSession = captureProjectSession(currentProject)
    if (!projectMatches || !currentProject || !meta || !projectSession || !isProjectSessionPath(projectSession, projectKey)) return
    try {
      const source = await freezeDraftSourceForAI(projectSession, {
        meta,
        tabId,
        projectKey,
        currentBodyRef,
        doSave,
        text,
      })
      if (!source || !isProjectSessionCurrent(projectSession)) return
      const currentTab = useEditorStore.getState().tabs.find(
        tab => tab.id === tabId && tab.projectKey === projectKey,
      )
      if (!matchesFrozenDraftSource(currentTab, source.body, source.sourceDraft)) {
        toast.warning(text(
          '确认后正文已变化，本次 AI 操作未启动',
          'The draft changed after confirmation, so the AI action was not started.',
        ))
        return
      }
      // 侧重点与项目助手委派审稿用同一套维度名，中英各自成句。
      const prompt = buildReviewPrompt({
        chapterNumber: meta.chapterNumber,
        chapterTitle: meta.chapterTitle,
        draftId: meta.id,
        selectedDimensions,
        locale: getI18nState().locale,
        text,
      })
      useLayoutStore.getState().openRightPanel('review')
      void useAgentStore.getState().sendMessage(prompt, 'review')
    } catch (e) {
      if (!isProjectSessionCurrent(projectSession)) return
      toast.error(text(`审稿启动失败：${e}`, 'Could not start AI review.'))
    }
  }, [currentBodyRef, currentProject, doSave, meta, projectKey, projectMatches, tabId, text])

  /** 定稿：确认后把补齐身份的草稿 Tab 与可见正文冻结进最终化快照。 */
  const doFinalize = useCallback(async () => {
    const projectSession = captureProjectSession(currentProject)
    if (!projectMatches || !currentProject || !meta || isChapterBusy || !projectSession || !isProjectSessionPath(projectSession, projectKey)) return
    const ok = await confirm(
      text(
        `确定要将第 ${meta.chapterNumber} 章定稿吗？\n\n定稿后章节将标记为完成，不再支持修改和重新后处理。`,
        `Finalize Chapter ${meta.chapterNumber}?\n\nIt will be marked complete and can no longer be edited or post-processed again.`,
      ),
      {
        title: text('确认定稿', 'Confirm finalization'),
        confirmText: text('确认定稿', 'Finalize'),
      },
    )
    if (!ok || !isProjectSessionCurrent(projectSession)) return
    try {
      const { useWorkflowStore } = await import('../../../stores/workflow-store')
      const { createFinalizeWorkflow } = await import('../../../application/workflows/chapter-workflow')
      if (!isProjectSessionCurrent(projectSession)) return
      const targetTab = useEditorStore.getState().tabs.find(
        tab => tab.id === tabId && tab.projectKey === projectKey,
      )
      if (!targetTab) {
        throw new Error(text('当前草稿或项目会话已失效，无法冻结定稿内容', 'The draft or project session is no longer available.'))
      }
      const snapshot = captureFinalizationSnapshot({
        tab: resolveFinalizationDraftTab(targetTab, meta, currentBodyRef.current),
        projectSession,
        chapterTitle: meta.chapterTitle ?? '未知标题',
      })
      if (!isProjectSessionCurrent(projectSession)) return
      useEditorStore.setState(state => ({
        tabs: applyCapturedFinalizationTabs(state.tabs, snapshot),
      }))
      if (!isProjectSessionCurrent(projectSession)) return
      useWorkflowStore.getState().startWorkflow(createFinalizeWorkflow({
        projectPath: projectSession.projectPath,
        chapterNumber: meta.chapterNumber,
        chapterTitle: meta.chapterTitle ?? '未知标题',
        draftPath: filePath,
        draftContent: snapshot.content,
        snapshot,
      }, projectSession), false)
    } catch (e) {
      if (!isProjectSessionCurrent(projectSession)) return
      toast.error(text(`定稿启动失败：${e}`, 'Could not start finalization.'))
    }
  }, [currentBodyRef, currentProject, filePath, isChapterBusy, meta, projectKey, projectMatches, tabId, text])

  return { doReview, doFinalize }
}
