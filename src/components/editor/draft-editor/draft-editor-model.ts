/**
 * DraftEditor 的纯模型与状态归约：只做数据变换，不访问 React、store 或 IPC。
 */
import type { DraftMeta } from '../../../application/workflows/chapter-workflow'
import type { DraftAnnotation } from '../../../shared/draft-annotation'
import type { EditorTab } from '../../../shared/contracts/editor-tab'
import { DRAFT_STATUS_COLOR, DRAFT_STATUS_LABEL, type DraftStatus } from '../../../shared/draft-status'
import { countDraftUnits } from '../../../shared/draft-units'
import type { I18nText } from '../../i18n/use-i18n'

/** 草稿编辑器展示的草稿元数据；filePath 指向当前编辑器文件。 */
export type DraftEditorMeta = DraftMeta & { chapterTitle?: string; filePath?: string }

/** 无批注时共用的空数组：派生值保持同一引用，下游 effect 不会每轮重跑。 */
export const EMPTY_DRAFT_ANNOTATIONS: DraftAnnotation[] = []

const DRAFT_STATUS_EN: Record<string, string> = {
  draft: 'Draft',
  revised: 'Revised',
  reviewed: 'Reviewed',
  finalized: 'Finalized',
  archived: 'Archived',
}

/** 草稿正文在某个编辑时点的保存快照：正文与修订代次成对使用。 */
export interface DraftSnapshot {
  content: string
  contentRevision: number
}

export interface DraftVersionOption {
  id: number
  version: number
  status: DraftStatus
}

export interface DraftVersionRecord {
  id: number
  version: number
  status?: string | null
}

export interface DraftHistoryView {
  filePath: string
  id: number
  version: number
  status: DraftStatus
  content: string
}

export interface DraftEditorMergeData {
  originalContent: string
  modifiedContent: string
  revisionPath: string
  targetSnapshot: DraftSnapshot
  staleReason: string | null
}

/** 从蓝图列表里取当前章标题；旧桩的非数组值按无标题处理。 */
export function resolveChapterTitleFromBlueprints(
  blueprints: unknown,
  chapterNumber: number,
): string | undefined {
  if (!Array.isArray(blueprints)) return undefined
  const blueprint = blueprints.find(
    (entry: unknown) => (entry as { chapterNumber?: number }).chapterNumber === chapterNumber,
  )
  return blueprint ? (blueprint as { title?: string }).title : undefined
}

/** 将 DB 草稿元数据规整为编辑器展示模型：标题来自蓝图，版本号即文件名。 */
export function buildDraftEditorMeta(
  meta: DraftMeta,
  input: { filePath: string; chapterTitle?: string },
): DraftEditorMeta {
  return {
    ...meta,
    chapterTitle: input.chapterTitle,
    filePath: input.filePath,
    fileName: `v${meta.version}`,
    createdAt: meta.updatedAt ?? meta.createdAt,
  }
}

/** 版本清单按版本号倒序；运行期旧桩缺 status 时按草稿处理，避免标签插值拿到 undefined。 */
export function toDraftVersionOptions(versionList: readonly DraftVersionRecord[]): DraftVersionOption[] {
  return [...versionList]
    .sort((left, right) => right.version - left.version)
    .map(version => ({
      id: version.id,
      version: version.version,
      status: (version.status as DraftStatus | undefined) ?? 'draft',
    }))
}

/** Tab 上的状态是当前编辑目标的最新事实，其次才是加载到的元数据。 */
export function resolveDraftStatus(
  tabDraftStatus: DraftStatus | undefined,
  metaStatus: DraftStatus | undefined,
): DraftStatus {
  return tabDraftStatus ?? metaStatus ?? 'draft'
}

export function isReadonlyDraftStatus(status: DraftStatus): boolean {
  return status === 'finalized' || status === 'archived'
}

export function draftStatusColor(status: DraftStatus): string {
  return DRAFT_STATUS_COLOR[status] ?? 'var(--color-text-muted)'
}

/** 草稿状态标签；未知或缺失状态沿用历史兜底，不因插值出现 undefined。 */
export function formatDraftStatusLabel(status: string | null | undefined, text: I18nText): string {
  const fallback = status ?? 'draft'
  return text(
    DRAFT_STATUS_LABEL[status ?? ''] ?? fallback,
    DRAFT_STATUS_EN[status ?? ''] ?? fallback,
  )
}

/** 草稿正文保存在 DB 的 vela://draft/ 与 vela://manuscript/ 协议下，其余走文件系统。 */
export type DraftSaveTarget =
  | { transport: 'database'; draftId: number }
  | { transport: 'file' }

export function resolveDraftSaveTarget(filePath: string): DraftSaveTarget {
  if (filePath.startsWith('vela://draft/') || filePath.startsWith('vela://manuscript/')) {
    const prefix = filePath.startsWith('vela://draft/') ? 'vela://draft/' : 'vela://manuscript/'
    return { transport: 'database', draftId: parseInt(filePath.replace(prefix, '')) }
  }
  return { transport: 'file' }
}

export function buildDraftSaveSnapshot(
  tab: Pick<EditorTab, 'content' | 'contentRevision'> | null | undefined,
  fallbackContent: string,
): DraftSnapshot {
  return {
    content: tab?.content ?? fallbackContent,
    contentRevision: tab?.contentRevision ?? 0,
  }
}

/** 定稿/归档的草稿不再接受保存（Tab 与加载元数据任一已定稿都拦截）。 */
export function canSaveDraftTab(tab: EditorTab | undefined, status: DraftStatus): tab is EditorTab {
  return !!tab
    && tab.draftStatus !== 'finalized'
    && tab.draftStatus !== 'archived'
    && status !== 'finalized'
    && status !== 'archived'
}

/** 定稿快照使用编辑器可见正文；旧 Tab 缺失的数据库身份从已解析元数据补齐。 */
export function resolveFinalizationDraftTab(
  tab: EditorTab,
  meta: DraftEditorMeta,
  fallbackContent: string,
): EditorTab {
  return {
    ...tab,
    draftId: tab.draftId ?? meta.id,
    chapterNumber: tab.chapterNumber ?? meta.chapterNumber,
    content: tab.content ?? fallbackContent,
  }
}

export interface FinalizationTabIdentity {
  tabId: string
  projectPath: string
  draftId: number
  chapterNumber: number
}

/** 定稿提交前把补齐后的草稿身份写回 Tab，并清除旧的完成冲突。 */
export function applyCapturedFinalizationTabs(
  tabs: readonly EditorTab[],
  snapshot: FinalizationTabIdentity,
): EditorTab[] {
  return tabs.map(tab => tab.id === snapshot.tabId && tab.projectKey === snapshot.projectPath
    ? {
        ...tab,
        draftId: snapshot.draftId,
        chapterNumber: snapshot.chapterNumber,
        finalizationConflict: undefined,
      }
    : tab)
}

/** 实体稿发布重试成功后只标记对应的待发布 Tab。 */
export function applyManuscriptPublishedTabs(
  tabs: readonly EditorTab[],
  input: { tabId: string; projectKey: string; finalizationId: string },
): EditorTab[] {
  return tabs.map(tab => tab.id === input.tabId
    && tab.projectKey === input.projectKey
    && tab.finalizationId === input.finalizationId
    ? { ...tab, finalizationPublication: 'published' as const }
    : tab)
}

export function withDraftStatus(
  meta: DraftEditorMeta | null,
  status: DraftStatus,
): DraftEditorMeta | null {
  return meta ? { ...meta, status } : meta
}

export function draftChapterDir(chapterNumber: number): string {
  return `vela://draft/ch${chapterNumber}`
}

export function buildHistoryView(
  filePath: string,
  full: { id: number; version: number; status: string; content: string },
): DraftHistoryView {
  return {
    filePath,
    id: full.id,
    version: full.version,
    status: full.status as DraftStatus,
    content: full.content,
  }
}

export function isViewingHistory(historyView: DraftHistoryView | null, filePath: string): boolean {
  return historyView !== null && historyView.filePath === filePath
}

export interface DraftEditorViewState {
  viewingHistory: boolean
  displayVersion: number | undefined
  displayCharCount: number
  canEditCurrent: boolean
}

/** 工具栏与正文区共用的派生视图状态：历史版本只读、字数取历史正文、版本号优先历史。 */
export function resolveDraftEditorViewState(input: {
  meta: DraftEditorMeta | null
  historyView: DraftHistoryView | null
  filePath: string
  charCount: number
  isReadonly: boolean
  isChapterBusy: boolean
}): DraftEditorViewState {
  const viewingHistory = isViewingHistory(input.historyView, input.filePath)
  return {
    viewingHistory,
    displayVersion: input.historyView?.version ?? input.meta?.version,
    displayCharCount: viewingHistory && input.historyView
      ? countDraftUnits(input.historyView.content)
      : input.charCount,
    canEditCurrent: !input.isReadonly && !input.isChapterBusy && !viewingHistory,
  }
}

/** 批注按「项目 + 草稿」归属；换目标后旧批注立即失效，不等新批注读回。 */
export function buildAnnotationScopeKey(projectKey: string, draftId: number | undefined): string | null {
  return draftId ? `${projectKey}\u0000${draftId}` : null
}

export interface ActiveChapterFinalizeRun {
  projectPath: string
  type: string
  title: string
}

/** 运行中的定稿工作流按项目、类型与章节标题匹配（标题兼容带空格写法）。 */
export function hasActiveChapterFinalizeRun(
  activeRuns: readonly ActiveChapterFinalizeRun[],
  projectKey: string,
  chapterNumber: number | undefined,
): boolean {
  if (chapterNumber === undefined) return false
  return activeRuns.some(run => run.projectPath === projectKey
    && run.type === 'chapter_finalize'
    && (run.title.includes(`第${chapterNumber}章`) || run.title.includes(`第 ${chapterNumber} 章`)))
}
