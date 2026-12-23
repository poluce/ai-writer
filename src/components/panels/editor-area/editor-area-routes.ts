import type { EditorTab } from '../../../shared/contracts/editor-tab'
import type { ProjectData } from '../../../shared/ipc-channels'
import type { LeftRailItem, SidebarView } from '../../../stores/layout-store'

/** 章节 Tab 的伪协议前缀；只有精确前缀匹配才进入对应编辑器。 */
export const DRAFT_URI_PREFIX = 'vela://draft/'
export const MANUSCRIPT_URI_PREFIX = 'vela://manuscript/'
export const RECOVERY_URI_PREFIX = 'vela://recovery/'

/** 无项目时，各内容工作区的空态标题（项目工作区走启动页，不在表里）。 */
export const EMPTY_WORKSPACE_TITLES: Partial<Record<LeftRailItem, readonly [string, string]>> = {
  blueprint: ['章节细纲', 'Chapter briefs'],
  characters: ['角色', 'Cast'],
  world: ['故事架构', 'Story architecture'],
  'plot-tree': ['剧情总览', 'Plot overview'],
  knowledge: ['知识库', 'Knowledge base'],
}

/** 主编辑区外壳当前应渲染的视图。 */
export type EditorAreaShellView =
  | { kind: 'open-project'; mode: 'launcher' }
  | { kind: 'open-project'; mode: 'workspace'; title: readonly [string, string] }
  | { kind: 'characters'; projectKey: string }
  | { kind: 'knowledge' }
  | { kind: 'empty-tabs' }
  | { kind: 'tabs' }

export interface EditorAreaShellInput {
  project: Pick<ProjectData, 'path'> | null | undefined
  sidebarView: SidebarView
  activeRailItem: LeftRailItem
  tabCount: number
}

/**
 * 决定主编辑区当前渲染的外壳：未开项目 → 启动页/工作区空态；角色和知识库侧栏 →
 * 固定页面；有项目但无 Tab → 引导空态；否则进入 Tab 工作区。
 */
export function resolveEditorAreaShellView(input: EditorAreaShellInput): EditorAreaShellView {
  const { project, sidebarView, activeRailItem, tabCount } = input
  if (!project) {
    const workspace = EMPTY_WORKSPACE_TITLES[activeRailItem]
    return workspace
      ? { kind: 'open-project', mode: 'workspace', title: workspace }
      : { kind: 'open-project', mode: 'launcher' }
  }
  if (sidebarView === 'characters') return { kind: 'characters', projectKey: project.path }
  if (sidebarView === 'knowledge') return { kind: 'knowledge' }
  if (tabCount === 0) return { kind: 'empty-tabs' }
  return { kind: 'tabs' }
}

/** 编辑区主体当前应渲染的编辑器；diff 视图由独立的修订合并 Dialog 承载。 */
export type EditorTabContentRoute =
  | { kind: 'none' }
  | { kind: 'draft-chapter'; tabId: string; filePath: string; content: string; projectKey: string }
  | { kind: 'recovery-chapter'; tab: EditorTab; projectKey: string }
  | { kind: 'physical-chapter'; tab: EditorTab; projectKey: string }
  | { kind: 'config'; tabId: string; projectKey: string }
  | { kind: 'world-map'; tabId: string; projectKey: string }
  | { kind: 'outline'; content: string }
  | { kind: 'character'; tabId: string; projectKey: string }
  | { kind: 'chapter-card'; tabId: string; projectKey: string; initialChapterNumber?: number }
  | { kind: 'world-building'; tabId: string; projectKey: string }
  | { kind: 'synopsis'; tabId: string; projectKey: string }
  | {
      kind: 'narrative-thread'
      tabId: string
      projectKey: string
      initialView: 'plot-tree' | 'plans'
      viewRequest?: number
    }
  | {
      kind: 'arch-file'
      tabId: string
      filePath: string
      projectKey: string
      content: string
      savedContent: string
    }
  | {
      kind: 'project-file'
      tabId: string
      filePath: string
      projectKey: string
      content: string
      savedContent: string
    }
  | { kind: 'version-history'; projectKey: string }
  | {
      kind: 'review-report'
      reportText: string
      draftPath?: string
      chapterNumber?: number
      chapterDir?: string
      reviewId?: number
      projectKey: string
    }
  | { kind: 'diff' }

function resolveChapterRoute(tab: EditorTab, projectPath: string): EditorTabContentRoute {
  if (tab.projectKey !== projectPath) return { kind: 'none' }
  const projectKey = tab.projectKey
  const filePath = tab.filePath
  if (
    filePath
    && (filePath.startsWith(DRAFT_URI_PREFIX) || filePath.startsWith(MANUSCRIPT_URI_PREFIX))
  ) {
    return {
      kind: 'draft-chapter',
      tabId: tab.id,
      filePath,
      content: tab.content ?? '',
      projectKey,
    }
  }
  if (filePath?.startsWith(RECOVERY_URI_PREFIX)) {
    return { kind: 'recovery-chapter', tab, projectKey }
  }
  return { kind: 'physical-chapter', tab, projectKey }
}

/**
 * 按 Tab 类型与项目归属选择主体编辑器。
 *
 * 章节 Tab 只在所属项目就是当前项目时渲染，并按伪协议前缀分成草稿（含终稿）、
 * 恢复候选和物理章节；其他类型沿用原有项目归属要求（部分仅要求存在 projectKey）。
 */
export function resolveEditorTabContentRoute(
  tab: EditorTab | undefined,
  projectPath: string,
): EditorTabContentRoute {
  if (!tab) return { kind: 'none' }
  const projectKey = tab.projectKey
  switch (tab.type) {
    case 'chapter':
      return resolveChapterRoute(tab, projectPath)
    case 'config':
      return projectKey ? { kind: 'config', tabId: tab.id, projectKey } : { kind: 'none' }
    case 'world-map':
      return projectKey === projectPath
        ? { kind: 'world-map', tabId: tab.id, projectKey }
        : { kind: 'none' }
    case 'outline':
      return { kind: 'outline', content: tab.content ?? '' }
    case 'character':
      return projectKey ? { kind: 'character', tabId: tab.id, projectKey } : { kind: 'none' }
    case 'chapter-card':
      return projectKey
        ? {
            kind: 'chapter-card',
            tabId: tab.id,
            projectKey,
            initialChapterNumber: tab.chapterNumber,
          }
        : { kind: 'none' }
    case 'world-building':
      return projectKey
        ? { kind: 'world-building', tabId: tab.id, projectKey }
        : { kind: 'none' }
    case 'synopsis':
      return projectKey ? { kind: 'synopsis', tabId: tab.id, projectKey } : { kind: 'none' }
    case 'narrative-thread':
      return projectKey === projectPath
        ? {
            kind: 'narrative-thread',
            tabId: tab.id,
            projectKey,
            initialView: tab.narrativeThreadView ?? 'plans',
            viewRequest: tab.narrativeThreadViewRequest,
          }
        : { kind: 'none' }
    case 'arch-file':
      if (!tab.filePath || !projectKey) return { kind: 'none' }
      return {
        kind: 'arch-file',
        tabId: tab.id,
        filePath: tab.filePath,
        projectKey,
        content: tab.content ?? '',
        savedContent: tab.savedContent ?? tab.content ?? '',
      }
    case 'project-file':
      if (!tab.filePath || projectKey !== projectPath) return { kind: 'none' }
      return {
        kind: 'project-file',
        tabId: tab.id,
        filePath: tab.filePath,
        projectKey,
        content: tab.content ?? '',
        savedContent: tab.savedContent ?? tab.content ?? '',
      }
    case 'version-history':
      return projectKey === projectPath
        ? { kind: 'version-history', projectKey }
        : { kind: 'none' }
    case 'review-report': {
      const reportText = tab.content
      if (projectKey !== projectPath || !reportText) return { kind: 'none' }
      return {
        kind: 'review-report',
        reportText,
        draftPath: tab.filePath,
        chapterNumber: tab.chapterNumber,
        chapterDir: tab.chapterDir,
        reviewId: tab.reviewId,
        projectKey,
      }
    }
    case 'diff':
      return { kind: 'diff' }
  }
}

/** 修订合并 Dialog 的已打开视图：仅当活跃 diff Tab 属于当前项目且原文、修订稿都存在。 */
export interface RevisionMergeView {
  tab: EditorTab
  tabId: string
  name: string
  projectKey: string
  originalContent: string
  content: string
}

export function resolveRevisionMergeView(
  tab: EditorTab | undefined,
  projectPath: string,
): RevisionMergeView | null {
  if (!tab || tab.type !== 'diff') return null
  const { projectKey, originalContent, content } = tab
  if (projectKey !== projectPath || !originalContent || !content) return null
  return {
    tab,
    tabId: tab.id,
    name: tab.name,
    projectKey,
    originalContent,
    content,
  }
}
