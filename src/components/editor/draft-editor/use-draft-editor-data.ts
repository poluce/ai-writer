import { useEffect, useState, type Dispatch, type SetStateAction } from 'react'

import type { DraftMeta } from '../../../application/workflows/chapter-workflow'
import type { ProjectData, ProjectSessionContext } from '../../../shared/ipc-channels'
import { dbBlueprintGetAllWithSession } from '../../../services/clients/blueprint-client'
import { dbDraftListWithSession } from '../../../services/clients/draft-client'
import { getPendingRevisions, getReviewsForVersion, type RevisionEntry } from '../../../services/draft-index'
import { captureProjectSession, isProjectSessionCurrent, isProjectSessionPath } from '../../project-session-gate'
import {
  buildDraftEditorMeta,
  draftChapterDir,
  resolveChapterTitleFromBlueprints,
  toDraftVersionOptions,
  type DraftEditorMeta,
  type DraftVersionOption,
} from './draft-editor-model'

/** 冻结会话绑定后的元数据读取器；由 DraftEditor 绑定当前文件路径。 */
export type DraftMetaLoader = (projectSession: ProjectSessionContext) => Promise<DraftMeta | null>

export interface UseDraftEditorDataInput {
  currentProject: ProjectData | null
  filePath: string
  projectKey: string
  loadMeta: DraftMetaLoader
}

export interface DraftEditorData {
  meta: DraftEditorMeta | null
  setMeta: Dispatch<SetStateAction<DraftEditorMeta | null>>
  draftVersions: DraftVersionOption[]
  pendingRevisions: RevisionEntry[]
  setPendingRevisions: Dispatch<SetStateAction<RevisionEntry[]>>
  reviewCount: number
}

/**
 * 加载当前草稿的元数据、版本清单、待合并修稿与审稿数量。
 * 异步回执逐段核对取消标记与冻结会话，任何旧会话结果都不落地。
 */
export function useDraftEditorData(input: UseDraftEditorDataInput): DraftEditorData {
  const { currentProject, filePath, loadMeta, projectKey } = input
  const [meta, setMeta] = useState<DraftEditorMeta | null>(null)
  const [pendingRevisions, setPendingRevisions] = useState<RevisionEntry[]>([])
  const [reviewCount, setReviewCount] = useState(0)
  const [draftVersions, setDraftVersions] = useState<DraftVersionOption[]>([])

  useEffect(() => {
    let cancelled = false
    const load = async () => {
      const projectSession = captureProjectSession(currentProject)
      if (!projectSession || !isProjectSessionPath(projectSession, projectKey)) return
      const m = await loadMeta(projectSession)
      if (cancelled || !isProjectSessionCurrent(projectSession) || !m) return
      const blueprints = await dbBlueprintGetAllWithSession(projectSession, projectSession.projectPath)
      if (cancelled || !isProjectSessionCurrent(projectSession)) return
      setMeta(buildDraftEditorMeta(m, {
        filePath,
        chapterTitle: resolveChapterTitleFromBlueprints(blueprints, m.chapterNumber),
      }))
      // 章节版本清单：供工具栏切换查看历史版本。
      const versionList = await dbDraftListWithSession(projectSession, m.chapterNumber, projectKey)
      if (!cancelled && isProjectSessionCurrent(projectSession) && Array.isArray(versionList)) {
        setDraftVersions(toDraftVersionOptions(versionList))
      }
      // 使用 DB 化的虚拟 chapterDir（用于 draft-index 兼容层解析章节号）
      const chapterDir = draftChapterDir(m.chapterNumber)
      // 检查待合并修稿
      const pending = await getPendingRevisions(chapterDir, m.version, projectKey)
      if (!cancelled && isProjectSessionCurrent(projectSession)) setPendingRevisions(pending)
      // 检查审稿报告
      const reviews = await getReviewsForVersion(chapterDir, m.version, projectKey)
      if (!cancelled && isProjectSessionCurrent(projectSession)) setReviewCount(reviews.length)
    }
    void load()

    // 数据刷新由 ProjectService 统一处理（FINALIZE_COMPLETE 事件驱动 Store 更新后组件自动重渲染）
    return () => {
      cancelled = true
    }
  }, [currentProject, filePath, loadMeta, projectKey])

  return { meta, setMeta, draftVersions, pendingRevisions, setPendingRevisions, reviewCount }
}
