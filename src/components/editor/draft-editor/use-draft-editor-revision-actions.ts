import { useState, type Dispatch, type SetStateAction } from 'react'

import type { ProjectData, ProjectSessionContext } from '../../../shared/ipc-channels'
import type { RevisionEntry } from '../../../services/draft-index'
import { dbDraftGetFullWithSession, dbRevisionGetFullWithSession } from '../../../services/clients/draft-client'
import { useEditorStore } from '../../../stores/editor-store'
import { readDraftBody } from '../../../stores/draft-store'
import type { I18nText } from '../../i18n/use-i18n'
import { toast } from '../../ui/Toast'
import { captureProjectSession, isProjectSessionCurrent, isProjectSessionPath } from '../../project-session-gate'
import {
  buildDraftSaveSnapshot,
  buildHistoryView,
  draftChapterDir,
  withDraftStatus,
  type DraftEditorMergeData,
  type DraftEditorMeta,
  type DraftHistoryView,
} from './draft-editor-model'
import {
  classifyRevisionStaleReason,
  formatRevisionStaleReason,
  matchesCleanDraftSnapshot,
} from './draft-editor-source'

/** 读取当前编辑器文件已保存正文的会话绑定函数；由 DraftEditor 注入。 */
export type SavedDraftBodyReader = (projectSession: ProjectSessionContext) => Promise<string>

export interface UseDraftEditorRevisionActionsInput {
  currentProject: ProjectData | null
  projectKey: string
  filePath: string
  meta: DraftEditorMeta | null
  setMeta: Dispatch<SetStateAction<DraftEditorMeta | null>>
  tabId: string
  content: string
  setPendingRevisions: Dispatch<SetStateAction<RevisionEntry[]>>
  readSavedDraft: SavedDraftBodyReader
  text: I18nText
}

export interface DraftEditorRevisionActions {
  mergeData: DraftEditorMergeData | null
  setMergeData: Dispatch<SetStateAction<DraftEditorMergeData | null>>
  historyView: DraftHistoryView | null
  setHistoryView: Dispatch<SetStateAction<DraftHistoryView | null>>
  versionLoading: boolean
  openPendingRevision: (revision: RevisionEntry) => Promise<void>
  handleMergeComplete: (mergedText: string) => Promise<void>
  handleSelectVersion: (versionId: number) => Promise<void>
  openLatestReview: () => Promise<void>
}

/**
 * 只读读取与修订合并请求的生命周期：历史版本预览、待合并修订弹窗、最新审稿报告。
 * 每个异步回执都核对冻结会话与目标快照，旧结果不会写进当前编辑目标。
 */
export function useDraftEditorRevisionActions(
  input: UseDraftEditorRevisionActionsInput,
): DraftEditorRevisionActions {
  const {
    content,
    currentProject,
    filePath,
    meta,
    projectKey,
    readSavedDraft,
    setMeta,
    setPendingRevisions,
    tabId,
    text,
  } = input
  // 合并视图弹窗数据（不再占用 Tab）
  const [mergeData, setMergeData] = useState<DraftEditorMergeData | null>(null)
  // 版本查看：null = 当前最新草稿可编辑；非 null = 正在只读查看的历史版本。
  const [historyView, setHistoryView] = useState<DraftHistoryView | null>(null)
  const [versionLoading, setVersionLoading] = useState(false)

  /** 打开待合并修稿 —— 弹出式合并视图，不占用原草稿 Tab */
  const openPendingRevision = async (rev: RevisionEntry) => {
    const projectSession = captureProjectSession(currentProject)
    if (!meta || !projectSession || !isProjectSessionPath(projectSession, projectKey)) return
    const targetTab = useEditorStore.getState().tabs.find(
      tab => tab.id === tabId && tab.projectKey === projectKey,
    )
    if (!targetTab || targetTab.dirty) {
      toast.warning(text(
        '当前正文有未保存修改，请先保存并重新打开修订对比',
        'The draft has unsaved changes. Save it and reopen the revision comparison.',
      ))
      return
    }
    const targetSnapshot = buildDraftSaveSnapshot(targetTab, content)
    // 使用 vela://revision/{id} 协议路径读取修稿内容
    const revPath = `vela://revision/${rev.id}`

    // 读取原稿和修稿
    const [currentSavedContent, revision] = await Promise.all([
      readSavedDraft(projectSession),
      dbRevisionGetFullWithSession(projectSession, rev.id, projectKey),
    ])
    if (!isProjectSessionCurrent(projectSession)) return
    if (!revision) return
    const currentTarget = useEditorStore.getState().tabs.find(
      tab => tab.id === tabId && tab.projectKey === projectKey,
    )
    if (!matchesCleanDraftSnapshot(currentTarget, targetSnapshot)) {
      toast.warning(text(
        '读取修订期间正文已变化，请保存后重新打开修订对比',
        'The draft changed while the revision was loading. Save it and reopen the comparison.',
      ))
      return
    }

    const source = revision.sourceDraft
    const staleReason = formatRevisionStaleReason(classifyRevisionStaleReason({
      source,
      expected: {
        id: meta.id,
        chapterNumber: meta.chapterNumber,
        version: meta.version,
        status: currentTarget.draftStatus ?? meta.status,
      },
      currentSavedContent,
    }), text)

    // 始终展示修订与其真实冻结源；旧行或 stale 源只读，不用当前正文重基。
    setMergeData({
      originalContent: source?.content ?? '',
      modifiedContent: revision.content,
      revisionPath: revPath,
      targetSnapshot,
      staleReason,
    })
  }

  /** 合并完成回调 —— 就地覆写原草稿（不新建版本，仅蓝图写稿时才产生新版本） */
  const handleMergeComplete = async (mergedText: string) => {
    const projectSession = captureProjectSession(currentProject)
    if (!meta || !mergeData || !projectSession || !isProjectSessionPath(projectSession, projectKey)) return
    if (mergeData.staleReason) {
      toast.warning(mergeData.staleReason)
      return
    }
    const chapterDir = draftChapterDir(meta.chapterNumber)
    const currentTarget = useEditorStore.getState().tabs.find(
      tab => tab.id === tabId && tab.projectKey === projectKey,
    )
    if (!matchesCleanDraftSnapshot(currentTarget, mergeData.targetSnapshot)) {
      toast.warning(text(
        '打开对比后正文已变化，未提交修订；请保存后重新打开',
        'The draft changed after the comparison opened. The revision was not committed; save and reopen it.',
      ))
      return
    }

    try {
      const { useDraftStore } = await import('../../../stores/draft-store')
      const result = await useDraftStore.getState().applyMergedRevision(
        chapterDir,
        meta.chapterNumber,
        filePath,
        mergeData.revisionPath,
        mergedText,
        mergeData.originalContent,
        projectKey,
        projectSession,
      )

      if (!isProjectSessionCurrent(projectSession)) return
      if (result.success) {
        // 关闭弹窗 + 刷新待合并列表 + 更新本地元数据
        setMergeData(null)
        setMeta(prev => withDraftStatus(prev, 'revised'))
        toast.success(text('合并完成，草稿已更新', 'Merge complete. The draft is updated.'))
        const { getPendingRevisions } = await import('../../../services/draft-index')
        const pending = await getPendingRevisions(chapterDir, meta.version, projectKey)
        if (isProjectSessionCurrent(projectSession)) setPendingRevisions(pending)
      } else {
        toast.error(text(`合并失败：${result.error}`, 'Could not merge the revision.'))
      }
    } catch (e) {
      if (!isProjectSessionCurrent(projectSession)) return
      toast.error(text(`合并出错：${e}`, 'An error occurred while merging the revision.'))
    }
  }

  /** 切换查看某个草稿版本；选择当前最新版本时回到可编辑状态。 */
  const handleSelectVersion = async (versionId: number) => {
    if (!meta) return
    if (versionId === meta.id) {
      setHistoryView(null)
      return
    }
    const projectSession = captureProjectSession(currentProject)
    if (!projectSession || !isProjectSessionPath(projectSession, projectKey)) return
    setVersionLoading(true)
    try {
      const full = await dbDraftGetFullWithSession(projectSession, versionId, projectKey)
      if (!isProjectSessionCurrent(projectSession) || !full) return
      setHistoryView(buildHistoryView(filePath, full))
    } catch (error) {
      toast.error(text('读取历史版本失败', 'Could not read the historical version'))
      void error
    } finally {
      if (isProjectSessionCurrent(projectSession)) setVersionLoading(false)
    }
  }

  /** 打开最新的审稿报告 */
  const openLatestReview = async () => {
    const projectSession = captureProjectSession(currentProject)
    if (!meta || !projectSession || !isProjectSessionPath(projectSession, projectKey)) return
    const chapterDir = draftChapterDir(meta.chapterNumber)
    const { getLatestReview } = await import('../../../services/draft-index')
    if (!isProjectSessionCurrent(projectSession)) return
    const latest = await getLatestReview(chapterDir, meta.version, projectKey)
    if (!isProjectSessionCurrent(projectSession)) return
    if (!latest) return

    // 使用 review 的数据库 ID 读取审稿报告内容
    const reportContent = await readDraftBody(`vela://review/${latest.id}`, projectKey, projectSession)
    if (!isProjectSessionCurrent(projectSession)) return
    if (!reportContent) return

    useEditorStore.getState().openFile({
      id: `review-report-${meta.chapterNumber}-${latest.id}`,
      name: text(`审稿报告 v${meta.version}`, `Review report v${meta.version}`),
      type: 'review-report',
      content: reportContent,
      filePath,
      reviewReport: reportContent,
      chapterNumber: meta.chapterNumber,
      chapterDir,
      draftId: meta.id,
      reviewId: latest.id,
      projectKey,
    })
  }

  return {
    mergeData,
    setMergeData,
    historyView,
    setHistoryView,
    versionLoading,
    openPendingRevision,
    handleMergeComplete,
    handleSelectVersion,
    openLatestReview,
  }
}
