import type { ReactNode } from 'react'

import ArchFileViewer from '../../editor/ArchFileViewer'
import ProjectFileViewer from '../../editor/ProjectFileViewer'
import ChapterCardEditor from '../../editor/ChapterCardEditor'
import CharacterEditor from '../../editor/CharacterEditor'
import DraftEditor from '../../editor/DraftEditor'
import NarrativeThreadEditor from '../../editor/NarrativeThreadEditor'
import NovelConfigEditor from '../../editor/NovelConfigEditor'
import ReviewReport from '../../editor/ReviewReport'
import SynopsisEditor from '../../editor/SynopsisEditor'
import VersionHistory from '../../editor/VersionHistory'
import WorldBuildingEditor from '../../editor/WorldBuildingEditor'
import WorldMapEditor from '../../editor/WorldMapEditor'
import { useI18n } from '../../i18n/use-i18n'
import { ProseEditorWrapper } from './ProseEditorWrapper'
import { RevisionMergeDialog } from './RevisionMergeDialog'
import type { EditorTabContentRoute, RevisionMergeView } from './editor-area-routes'

interface EditorTabContentProps {
  route: EditorTabContentRoute
  mergeView: RevisionMergeView | null
  onSaveRecovery: (content: string) => Promise<void>
  onSavePhysical: (content: string) => Promise<void>
  onCommitMerge: (mergedText: string) => Promise<void>
  onDismissMerge: () => void
  onCancelMerge: () => void
}

/**
 * 编辑区主体：按路由渲染对应编辑器，并常驻修订合并 Dialog（关闭时不挂载内容）。
 *
 * 草稿/终稿走 DraftEditor，恢复候选与物理章节共用 ProseEditorWrapper（各自保留
 * 独立的挂载身份与保存流程），其余编辑器沿用原来的 key、项目归属与 props。
 */
export function EditorTabContent({
  route,
  mergeView,
  onSaveRecovery,
  onSavePhysical,
  onCommitMerge,
  onDismissMerge,
  onCancelMerge,
}: EditorTabContentProps) {
  const { text } = useI18n()
  let content: ReactNode = null

  switch (route.kind) {
    case 'draft-chapter':
      // 草稿文件：使用 DraftEditor（工具栏含修稿/审稿/定稿按钮）
      content = (
        <DraftEditor
          key={route.tabId}
          tabId={route.tabId}
          filePath={route.filePath}
          content={route.content}
          projectKey={route.projectKey}
        />
      )
      break
    case 'recovery-chapter':
      content = (
        <ProseEditorWrapper
          key={`recovery:${route.tab.id}`}
          tab={route.tab}
          onSave={onSaveRecovery}
          unsavedOnly
        />
      )
      break
    case 'physical-chapter':
      // 【DB 迁移备注】：终稿目前作为物理文件保存在 manuscript/ 目录是合理的（用于外部阅读器或最终打包编译导出）
      // 终稿文件（manuscript/）：用 ProseEditorWrapper（含字数信息栏）
      content = (
        <ProseEditorWrapper
          key={`physical:${route.tab.id}`}
          tab={route.tab}
          onSave={onSavePhysical}
        />
      )
      break
    case 'config':
      content = <NovelConfigEditor key={route.tabId} projectKey={route.projectKey} />
      break
    case 'world-map':
      content = (
        <WorldMapEditor key={`${route.tabId}-${route.projectKey}`} projectKey={route.projectKey} />
      )
      break
    case 'outline':
      content = (
        <div className="h-full overflow-y-auto p-6">
          <pre
            className="text-sm whitespace-pre-wrap font-mono leading-6"
            style={{ color: 'var(--color-text)' }}
          >
            {route.content || text('加载中...', 'Loading...')}
          </pre>
        </div>
      )
      break
    case 'character':
      content = <CharacterEditor key={route.tabId} projectKey={route.projectKey} />
      break
    case 'chapter-card':
      content = (
        <ChapterCardEditor
          key={route.tabId}
          projectKey={route.projectKey}
          initialChapterNumber={route.initialChapterNumber}
        />
      )
      break
    case 'world-building':
      content = <WorldBuildingEditor key={route.tabId} projectKey={route.projectKey} />
      break
    case 'synopsis':
      content = <SynopsisEditor key={route.tabId} projectKey={route.projectKey} />
      break
    case 'narrative-thread':
      content = (
        <NarrativeThreadEditor
          key={route.tabId}
          projectKey={route.projectKey}
          initialView={route.initialView}
          viewRequest={route.viewRequest}
        />
      )
      break
    case 'arch-file':
      content = (
        <ArchFileViewer
          key={route.tabId}
          tabId={route.tabId}
          filePath={route.filePath}
          projectKey={route.projectKey}
          content={route.content}
          savedContent={route.savedContent}
        />
      )
      break
    case 'project-file':
      content = (
        <ProjectFileViewer
          key={route.tabId}
          tabId={route.tabId}
          filePath={route.filePath}
          projectKey={route.projectKey}
          content={route.content}
          savedContent={route.savedContent}
        />
      )
      break
    case 'version-history':
      content = <VersionHistory projectKey={route.projectKey} />
      break
    case 'review-report':
      content = (
        <ReviewReport
          reportText={route.reportText}
          draftPath={route.draftPath}
          chapterNumber={route.chapterNumber}
          chapterDir={route.chapterDir}
          reviewId={route.reviewId}
          projectKey={route.projectKey}
        />
      )
      break
    case 'diff':
    case 'none':
      break
  }

  return (
    <>
      {content}
      <RevisionMergeDialog
        view={mergeView}
        onComplete={onCommitMerge}
        onDismiss={onDismissMerge}
        onCancel={onCancelMerge}
      />
    </>
  )
}
