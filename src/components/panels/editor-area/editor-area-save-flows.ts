import type { EditorTab } from '../../../shared/contracts/editor-tab'
import type { ProjectData } from '../../../shared/ipc-channels'
import { dbRecoveryCandidateUpdateWithSession } from '../../../services/clients/recovery-client'
import { requireIpcSuccess } from '../../../services/ipc-result'
import { useEditorStore } from '../../../stores/editor-store'
import type { I18nText } from '../../i18n/use-i18n'
import { toast } from '../../ui/Toast'
import { captureProjectSession, isProjectSessionCurrent, isProjectSessionPath } from '../../project-session-gate'
import { savePhysicalChapterForSession } from '../editor-area-physical-save'
import { RECOVERY_URI_PREFIX } from './editor-area-routes'

export interface RecoveryChapterSaveRequest {
  tab: EditorTab
  content: string
  project: ProjectData | null
}

/**
 * 保存项目恢复候选（不写入正式草稿）。
 *
 * 只接受属于当前冻结项目会话、且仍留在 Tab 列表中的恢复候选；保存成功后按
 * 保存开始时的内容代次结算 Tab，失败时抛出 IPC 业务错误。
 */
export async function saveRecoveryCandidateChapter({
  tab,
  content,
  project,
}: RecoveryChapterSaveRequest): Promise<boolean> {
  const projectSession = captureProjectSession(project)
  const candidateId = tab.filePath?.slice(RECOVERY_URI_PREFIX.length)
  if (
    !projectSession
    || !candidateId
    || !isProjectSessionPath(projectSession, tab.projectKey)
  ) return false

  const currentTab = useEditorStore.getState().tabs.find(candidate => candidate.id === tab.id)
  if (!currentTab) return false
  const snapshot = { content, contentRevision: currentTab.contentRevision ?? 0 }
  const result = await dbRecoveryCandidateUpdateWithSession(
    projectSession,
    candidateId,
    content,
    projectSession.projectPath,
  )
  requireIpcSuccess(result, '保存恢复候选')
  if (!isProjectSessionCurrent(projectSession)) return false
  useEditorStore.getState().settleTabSave(currentTab.id, snapshot)
  return true
}

export interface PhysicalChapterSaveRequest {
  tab: EditorTab
  content: string
  project: ProjectData | null
}

/**
 * 保存物理章节文件（终稿/物理稿件）。
 *
 * 没有物理路径或冻结会话与 Tab 所属项目不匹配时不做任何写入；实际写入与
 * 代次结算复用 editor-area-physical-save 的会话流程。
 */
export async function savePhysicalChapterTab({
  tab,
  content,
  project,
}: PhysicalChapterSaveRequest): Promise<boolean> {
  if (!tab.filePath) return false
  const projectSession = captureProjectSession(project)
  if (
    !projectSession
    || !isProjectSessionPath(projectSession, tab.projectKey)
  ) return false
  return savePhysicalChapterForSession({
    tabId: tab.id,
    filePath: tab.filePath,
    content,
    projectSession,
  })
}

export interface RevisionMergeCommitRequest {
  tab: EditorTab
  mergedText: string
  project: ProjectData | null
  text: I18nText
}

/**
 * 提交三栏修订合并结果。
 *
 * 打开对比后正文若已变化则拒绝提交并提示先保存；否则冻结当前项目会话调用
 * draft-store 的 applyMergedRevision，只有成功且会话仍有效时才关闭 diff Tab。
 */
export async function commitMergedRevision({
  tab: mergeTab,
  mergedText,
  project,
  text,
}: RevisionMergeCommitRequest): Promise<void> {
  const projectSession = captureProjectSession(project)
  if (!projectSession || !isProjectSessionPath(projectSession, mergeTab.projectKey)) {
    toast.error(text(
      '项目会话已失效，未合并修订内容',
      'The project session is no longer active; the revision was not merged.',
    ))
    return
  }

  let mergeCommitted = false
  try {
    const chapterDir = mergeTab.chapterDir
    const filePath = mergeTab.filePath
    const revPath = mergeTab.revisionPath
    const chapterNum = mergeTab.chapterNumber
    const expectedDraftContent = mergeTab.originalContent

    if (chapterDir && filePath && revPath && expectedDraftContent !== undefined) {
      const targetTab = useEditorStore.getState().tabs.find(tab => (
        tab.type === 'chapter'
        && tab.projectKey === mergeTab.projectKey
        && tab.filePath === filePath
      ))
      if (targetTab && (
        targetTab.dirty
        || targetTab.content !== expectedDraftContent
      )) {
        toast.warning(text(
          '打开对比后正文已变化，未提交修订；请保存后重新打开',
          'The draft changed after the comparison opened. The revision was not committed; save and reopen it.',
        ))
        return
      }
      const { useDraftStore } = await import('../../../stores/draft-store')
      if (!isProjectSessionCurrent(projectSession)) return

      const result = await useDraftStore.getState().applyMergedRevision(
        chapterDir,
        chapterNum,
        filePath,
        revPath,
        mergedText,
        expectedDraftContent,
        projectSession.projectPath,
        projectSession,
      )
      if (!isProjectSessionCurrent(projectSession)) return

      if (result.success) {
        mergeCommitted = true
        toast.success(text('合并完成，草稿已更新', 'Merge complete; draft updated'))
      } else {
        toast.error(text(`合并失败：${result.error}`, `Merge failed: ${result.error}`))
      }
    }
  } catch (e) {
    if (!isProjectSessionCurrent(projectSession)) return
    toast.error(text(`合并出错：${e}`, `Merge error: ${e}`))
  } finally {
    if (mergeCommitted && isProjectSessionCurrent(projectSession)) {
      useEditorStore.getState().closeTab(mergeTab.id)
    }
  }
}
