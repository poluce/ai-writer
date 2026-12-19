import { useCallback, useRef, useState } from 'react'

import { parseDraftMeta } from '../../application/workflows/chapter-workflow'
import { dbDraftUpdateContentWithSession } from '../../services/clients/draft-client'
import { retryFinalizationPublication } from '../../services/clients/finalization-client'
import { getChapterFinalizeScope } from '../../services/workflows/workflow-utils'
import type { ProjectSessionContext } from '../../shared/ipc-channels'
import { useEditorStore } from '../../stores/editor-store'
import { readDraftBody } from '../../stores/draft-store'
import { useProjectStore } from '../../stores/project-store'
import { useI18n } from '../i18n/use-i18n'
import {
  captureProjectSession,
  isProjectSessionCurrent,
  isProjectSessionPath} from '../project-session-gate'
import { DraftMergeDialog } from './DraftMergeDialog'
import { PostProcessStatusContainer } from './PostProcessStatusContainer'
import { DraftEditorReviewDialog } from './draft-editor/DraftEditorReviewDialog'
import { DraftEditorSurface } from './draft-editor/DraftEditorSurface'
import { DraftEditorToolbar } from './draft-editor/DraftEditorToolbar'
import {
  isReadonlyDraftStatus,
  isViewingHistory,
  resolveDraftEditorViewState,
  resolveDraftStatus} from './draft-editor/draft-editor-model'
import { useDraftEditorAiActions } from './draft-editor/use-draft-editor-ai-actions'
import { useDraftEditorAnnotations } from './draft-editor/use-draft-editor-annotations'
import { useDraftEditorChapterBusy } from './draft-editor/use-draft-editor-chapter-busy'
import { useDraftEditorData } from './draft-editor/use-draft-editor-data'
import { useDraftEditorEditing } from './draft-editor/use-draft-editor-editing'
import {
  useDraftEditorRecoveryActions,
  type ManuscriptPublicationRetrier} from './draft-editor/use-draft-editor-recovery-actions'
import { useDraftEditorRevisionActions } from './draft-editor/use-draft-editor-revision-actions'
import {
  useDraftEditorSave,
  type DraftContentWriter} from './draft-editor/use-draft-editor-save'

interface Props {
  tabId: string
  filePath: string
  content: string
  projectKey: string
}

/**
 * 草稿编辑器
 * — 顶部工具栏：草稿状态 + 待合并修稿 + AI 审稿 / 定稿
 * — 正文：CodeMirrorEditor（prose 模式）
 *
 * 本文件只负责会话级重挂载与依赖装配：加载、保存、批注、审稿/定稿、修订合并与只读读取
 * 由 draft-editor/ 下的生命周期 hook 承担，工具栏、正文区和弹窗由聚焦子组件渲染。
 */
export default function DraftEditor(props: Props) {
  const currentProject = useProjectStore(s => s.currentProject)
  const projectSession = captureProjectSession(currentProject)
  const sessionKey = projectSession && isProjectSessionCurrent(projectSession) && isProjectSessionPath(projectSession, props.projectKey)
    ? `${projectSession.projectId}:${projectSession.projectPath}`
    : `inactive:${props.projectKey}`

  // 换书后用会话键重挂载，避免旧项目的本地 UI 状态短暂显示。
  return <DraftEditorSession key={sessionKey} {...props} />
}

function DraftEditorSession({ tabId, filePath, content, projectKey }: Props) {
  // 从系统读取草稿元数据与章节标题
  const currentProject = useProjectStore(s => s.currentProject)
  const editorTab = useEditorStore(
    state => state.tabs.find(tab => tab.id === tabId && tab.projectKey === projectKey),
  )
  const { text, locale } = useI18n()
  const projectMatches = currentProject?.path === projectKey
  const currentBodyRef = useRef(content)

  // 当前文件绑定的冻结会话操作：由协调器注入各 hook，hook 不再重读当前项目或猜路径。
  const loadDraftMeta = useCallback(
    (projectSession: ProjectSessionContext) => parseDraftMeta(filePath, projectKey, projectSession),
    [filePath, projectKey],
  )
  const readSavedDraft = useCallback(
    (projectSession: ProjectSessionContext) => readDraftBody(filePath, projectKey, projectSession),
    [filePath, projectKey],
  )
  const writeDraftContent = useCallback<DraftContentWriter>(
    (projectSession, draftId, draftContent, wordCount) =>
      dbDraftUpdateContentWithSession(projectSession, draftId, draftContent, wordCount, projectSession.projectPath),
    [],
  )
  const retryManuscriptPublication = useCallback<ManuscriptPublicationRetrier>(
    (finalizationId, projectSession) => retryFinalizationPublication(finalizationId, projectSession),
    [],
  )

  // 草稿元数据、版本清单、待合并修稿与审稿数量
  const {
    meta,
    setMeta,
    draftVersions,
    pendingRevisions,
    setPendingRevisions,
    reviewCount,
  } = useDraftEditorData({ currentProject, filePath, projectKey, loadMeta: loadDraftMeta })

  const status = resolveDraftStatus(editorTab?.draftStatus, meta?.status)
  const isReadonly = isReadonlyDraftStatus(status)
  const isChapterBusy = useDraftEditorChapterBusy(projectKey, meta?.chapterNumber)

  // 只读读取：历史版本预览、待合并修订与最新审稿报告
  const {
    mergeData,
    setMergeData,
    historyView,
    setHistoryView,
    versionLoading,
    openPendingRevision,
    handleMergeComplete,
    handleSelectVersion,
    openLatestReview,
  } = useDraftEditorRevisionActions({
    currentProject,
    projectKey,
    filePath,
    meta,
    setMeta,
    tabId,
    content,
    setPendingRevisions,
    readSavedDraft,
    text,
  })
  const viewingHistory = isViewingHistory(historyView, filePath)

  // 选区标注：按草稿隔离加载，300ms 防抖持久化
  const { annotations, setAnnotations } = useDraftEditorAnnotations({
    currentProject,
    projectKey,
    draftId: meta?.id,
    isReadonly,
  })

  // 保存与退出保存：每个挂载的 Tab 保留自己的落盘闭包
  const { saving, doSave } = useDraftEditorSave({
    tabId,
    filePath,
    projectKey,
    currentProject,
    projectMatches,
    status,
    viewingHistory,
    currentBodyRef,
    text,
    writeDraftContent,
  })

  // 编辑面事件：正文输入、字数、AI 差异定位与添加到助手
  const {
    charCount,
    aiDiffProposals,
    scrollToDiffRequest,
    requestScrollToDiff,
    handleChange,
    handleSave,
    handleCharCountChange,
    handleAddToAssistant,
  } = useDraftEditorEditing({ tabId, viewingHistory, meta, currentBodyRef, doSave, text })

  // AI 审稿与定稿请求
  const { doReview, doFinalize } = useDraftEditorAiActions({
    currentProject,
    projectMatches,
    projectKey,
    meta,
    tabId,
    filePath,
    isChapterBusy,
    currentBodyRef,
    doSave,
    text,
  })

  // 定稿后的实体稿发布重试与失败后处理修复
  const { doRetryManuscriptPublication, doContinueFinalize } = useDraftEditorRecoveryActions({
    currentProject,
    projectMatches,
    projectKey,
    meta,
    tabId,
    isChapterBusy,
    locale,
    text,
    retryManuscriptPublication,
  })

  // 局部 UI 开关与后处理失败状态（用于控制是否展示修复按钮）
  const [annotationListOpen, setAnnotationListOpen] = useState(false)
  const [reviewDialogOpen, setReviewDialogOpen] = useState(false)
  const [hasProcessFailure, setHasProcessFailure] = useState(false)

  const view = resolveDraftEditorViewState({
    meta,
    historyView,
    filePath,
    charCount,
    isReadonly,
    isChapterBusy,
  })
  const isDirty = editorTab?.dirty ?? false
  const finalizationPending = editorTab?.finalizationPublication === 'pending'
  const finalizationConflict = editorTab?.finalizationConflict
  const displayedContent = viewingHistory && historyView
    ? historyView.content
    : (editorTab?.content ?? content)

  return (
    <div className="h-full flex flex-col overflow-hidden">
      <DraftEditorToolbar
        meta={meta}
        status={status}
        isReadonly={isReadonly}
        viewingHistory={viewingHistory}
        historyView={historyView}
        draftVersions={draftVersions}
        displayVersion={view.displayVersion}
        displayCharCount={view.displayCharCount}
        versionLoading={versionLoading}
        charCount={charCount}
        isDirty={isDirty}
        saving={saving}
        finalizationPending={finalizationPending}
        finalizationConflict={finalizationConflict}
        pendingRevisionCount={pendingRevisions.length}
        aiDiffCount={aiDiffProposals.length}
        reviewCount={reviewCount}
        annotationCount={annotations.length}
        isChapterBusy={isChapterBusy}
        hasProcessFailure={hasProcessFailure}
        onSelectVersion={(versionId) => { void handleSelectVersion(versionId) }}
        onBackToLatest={() => setHistoryView(null)}
        onSave={() => { void doSave(currentBodyRef.current) }}
        onRetryManuscript={doRetryManuscriptPublication}
        onOpenPendingRevision={() => {
          const firstPending = pendingRevisions[0]
          if (firstPending) void openPendingRevision(firstPending)
        }}
        onScrollToDiff={requestScrollToDiff}
        onOpenLatestReview={() => { void openLatestReview() }}
        onToggleAnnotations={() => setAnnotationListOpen(open => !open)}
        onOpenReview={() => setReviewDialogOpen(true)}
        onFinalize={() => { void doFinalize() }}
        onContinueFinalize={() => { void doContinueFinalize() }}
      />

      {/* 后处理状态面板（仅定稿草稿显示） */}
      {status === 'finalized' && meta && (
        <div className="px-3 py-1.5" style={{ borderBottom: '1px solid var(--color-border)' }}>
          <PostProcessStatusContainer
            scope={getChapterFinalizeScope(meta.chapterNumber)}
            onRetry={doContinueFinalize}
            onStatusLoad={setHasProcessFailure}
          />
        </div>
      )}

      <DraftEditorSurface
        content={displayedContent}
        viewingHistory={viewingHistory}
        annotations={annotations}
        annotationsOpen={annotationListOpen}
        aiDiffProposals={aiDiffProposals}
        scrollToDiffRequestId={scrollToDiffRequest}
        meta={meta}
        filePath={filePath}
        editable={view.canEditCurrent}
        draftId={historyView?.id ?? meta?.id}
        draftVersion={historyView?.version ?? meta?.version}
        onAnnotationsChange={setAnnotations}
        onRemoveAnnotation={(id) => setAnnotations(current => current.filter(entry => entry.id !== id))}
        onAddToAssistant={handleAddToAssistant}
        onCharCountChange={handleCharCountChange}
        onChange={handleChange}
        onSave={handleSave}
      />

      {/* AI 审稿确认弹窗 */}
      <DraftEditorReviewDialog
        open={reviewDialogOpen}
        meta={meta}
        onClose={() => setReviewDialogOpen(false)}
        onConfirm={(selectedDimensions) => {
          setReviewDialogOpen(false)
          void doReview(selectedDimensions)
        }}
      />

      {/* 弹出式三栏合并视图 —— 使用统一 Dialog 组件 */}
      <DraftMergeDialog
        open={mergeData !== null}
        meta={meta}
        mergeData={mergeData}
        onComplete={handleMergeComplete}
        onClose={() => setMergeData(null)}
      />
    </div>
  )
}
