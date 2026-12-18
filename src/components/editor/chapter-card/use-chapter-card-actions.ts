/**
 * 章节细纲用户动作 hook — 新建、删除、清空、AI 规划交接与写作区交接。
 *
 * 保持与原组件一致的冻结项目会话校验、确认弹窗、快照对账与提示文案；
 * 具体 IPC 客户端与视图 setter 由协调组件在装配处注入，便于替换和审查副作用边界。
 */

import {
  useCallback,
  type Dispatch,
  type RefObject,
  type SetStateAction,
} from 'react'
import { handoffToBlueprint, openChapterWritingWorkspace } from '../../../application/agent/assistant-handoff'
import type { ChapterBlueprint } from '../../../services/blueprint-domain'
import type { ProjectSessionContext } from '../../../shared/ipc-channels'
import {
  captureBlueprintSnapshots,
  reconcileClearedBlueprintSnapshots,
  reconcileDeletedBlueprintSnapshots,
} from '../../../shared/chapter-card-draft-ledger'
import { confirm } from '../../ui/Confirm'
import { toast } from '../../ui/Toast'
import {
  createEmptyBlueprint,
  currentProjectSessionForPath,
  emitBlueprintResourceRefresh,
  errorMessage,
  isCurrentProjectSession,
  matchingDataProjectSession,
} from '../chapter-card-shared'
import {
  FILTER_ALL,
  planChapterAddition,
  resolveActiveTocChapterAfterRemoval,
  type LedgerDensity,
  type LocalizeText,
} from './chapter-card-view-model'
import type { ChapterCardDraftController } from './use-chapter-card-draft'

export interface ChapterCardBlueprintMutationResult {
  success: boolean
  error?: string
}

/** IPC 写操作由协调组件注入，hook 不直接绑定客户端模块。 */
export interface ChapterCardMutationClient {
  deleteBlueprint: (
    projectSession: ProjectSessionContext,
    selected: ChapterBlueprint,
    projectKey: string,
  ) => Promise<ChapterCardBlueprintMutationResult>
  clearAllBlueprints: (
    projectSession: ProjectSessionContext,
    projectKey: string,
  ) => Promise<ChapterCardBlueprintMutationResult>
}

export interface ChapterCardActionUi {
  setEditingChapterNumber: Dispatch<SetStateAction<number | null>>
  setActiveTocChapter: Dispatch<SetStateAction<number | null>>
  setRoleFilter: Dispatch<SetStateAction<string>>
  setSearchQuery: Dispatch<SetStateAction<string>>
  setDensity: Dispatch<SetStateAction<LedgerDensity>>
  scrollToChapter: (chapterNumber: number) => void
}

export interface UseChapterCardActionsOptions {
  projectKey: string
  projectMatches: boolean
  text: LocalizeText
  nextWriteChapter: number | null
  authorityError: string | null
  activeTocChapter: number | null
  editingChapterNumber: number | null
  totalChapters?: number
  dataProjectSessionRef: RefObject<ProjectSessionContext | null>
  draft: ChapterCardDraftController
  ui: ChapterCardActionUi
  clients: ChapterCardMutationClient
}

export interface ChapterCardActionsController {
  handleAddChapter: () => void
  handleDeleteChapter: (selected: ChapterBlueprint) => Promise<void>
  handleClearAllBlueprints: () => Promise<void>
  handlePlanBlueprints: () => void
  handleWriteChapter: (blueprint: ChapterBlueprint) => void
}

export function useChapterCardActions({
  projectKey,
  projectMatches,
  text,
  nextWriteChapter,
  authorityError,
  activeTocChapter,
  editingChapterNumber,
  totalChapters,
  dataProjectSessionRef,
  draft,
  ui,
  clients,
}: UseChapterCardActionsOptions): ChapterCardActionsController {
  const {
    blueprints: currentBlueprintsState,
    blueprintsRef,
    markChapterDirty,
    currentWorkingState,
    persistProjectDraftState,
    clearAutoSaveTimer,
    setAutoSaveState,
  } = draft
  const {
    setEditingChapterNumber,
    setActiveTocChapter,
    setRoleFilter,
    setSearchQuery,
    setDensity,
    scrollToChapter,
  } = ui
  const { deleteBlueprint, clearAllBlueprints } = clients

  const handleAddChapter = useCallback((): void => {
    if (
      !projectMatches
      || !matchingDataProjectSession(projectKey, dataProjectSessionRef.current)
    ) return
    const currentBlueprints = blueprintsRef.current
    const addition = planChapterAddition(currentBlueprints, nextWriteChapter)
    if (!addition) {
      toast.warning(authorityError || text(
        '当前无法确定权威下一章，请先修复定稿章节。',
        'The authoritative next chapter is unavailable. Repair finalized chapters first.',
      ))
      return
    }
    const newBlueprint = createEmptyBlueprint(addition.chapterNumber)
    markChapterDirty([...currentBlueprints, newBlueprint], newBlueprint.chapterNumber)
    setRoleFilter(FILTER_ALL)
    setSearchQuery('')
    setDensity('read')
    setEditingChapterNumber(newBlueprint.chapterNumber)
    scrollToChapter(newBlueprint.chapterNumber)
    if (addition.authoritativeBlueprintExists) {
      toast.info(text(
        `第 ${addition.nextWriteChapter} 章细纲已存在，已新增第 ${addition.chapterNumber} 章；写作入口仍为第 ${addition.nextWriteChapter} 章。`,
        `The Chapter ${addition.nextWriteChapter} blueprint already exists. Added Chapter ${addition.chapterNumber}; the writing entry remains Chapter ${addition.nextWriteChapter}.`,
      ))
    }
  }, [
    authorityError,
    blueprintsRef,
    dataProjectSessionRef,
    markChapterDirty,
    nextWriteChapter,
    projectKey,
    projectMatches,
    scrollToChapter,
    setDensity,
    setEditingChapterNumber,
    setRoleFilter,
    setSearchQuery,
    text,
  ])

  const handleDeleteChapter = useCallback(async (selected: ChapterBlueprint): Promise<void> => {
    if (!projectMatches) return
    const projectSession = matchingDataProjectSession(projectKey, dataProjectSessionRef.current)
    if (!projectSession) return
    const deletedSnapshots = captureBlueprintSnapshots([selected])
    const ok = await confirm(text(
      `确认删除第 ${selected.chapterNumber} 章细纲？\n此操作不可撤销。`,
      `Delete the blueprint for Chapter ${selected.chapterNumber}?\nThis cannot be undone.`,
    ), {
      title: text('删除章节细纲', 'Delete chapter blueprint'),
      confirmText: text('删除', 'Delete'),
      danger: true,
    })
    if (!ok || !isCurrentProjectSession(projectSession)) return
    const result = await deleteBlueprint(projectSession, selected, projectKey)
    if (!isCurrentProjectSession(projectSession)) return
    if (!result.success) {
      toast.error(text(`删除失败\n\n${result.error ?? '未知错误'}`, 'Could not delete the chapter blueprint.'))
      return
    }
    const current = currentWorkingState(projectKey, projectSession)
    const next = reconcileDeletedBlueprintSnapshots(
      current.blueprints,
      current.dirtyChapterNumbers,
      deletedSnapshots,
    )
    persistProjectDraftState(projectKey, projectSession, next.blueprints, next.dirtyChapterNumbers)
    if (next.dirtyChapterNumbers.size === 0) {
      clearAutoSaveTimer()
      setAutoSaveState('idle')
    }
    if (isCurrentProjectSession(projectSession)) {
      if (editingChapterNumber === selected.chapterNumber) setEditingChapterNumber(null)
      const nextActiveTocChapter = resolveActiveTocChapterAfterRemoval(
        activeTocChapter,
        selected.chapterNumber,
        next.blueprints,
      )
      if (nextActiveTocChapter !== activeTocChapter) {
        setActiveTocChapter(nextActiveTocChapter)
      }
    }
    emitBlueprintResourceRefresh(projectKey, projectSession)
    toast.success(text(
      `已删除第 ${selected.chapterNumber} 章细纲`,
      `Deleted the blueprint for Chapter ${selected.chapterNumber}`,
    ))
  }, [
    activeTocChapter,
    clearAutoSaveTimer,
    currentWorkingState,
    dataProjectSessionRef,
    deleteBlueprint,
    editingChapterNumber,
    persistProjectDraftState,
    projectKey,
    projectMatches,
    setActiveTocChapter,
    setAutoSaveState,
    setEditingChapterNumber,
    text,
  ])

  const handleClearAllBlueprints = useCallback(async (): Promise<void> => {
    if (!projectMatches || currentBlueprintsState.length === 0) return
    const projectSession = matchingDataProjectSession(projectKey, dataProjectSessionRef.current)
    if (!projectSession) return
    const clearedSnapshots = captureBlueprintSnapshots(blueprintsRef.current)
    const ok = await confirm(text(
      `确认清空全部 ${currentBlueprintsState.length} 章细纲？\n此操作不可撤销，但不会删除草稿或正文章节。`,
      `Clear all ${currentBlueprintsState.length} chapter blueprints?\nThis cannot be undone, but drafts and manuscript chapters will remain.`,
    ), {
      title: text('清空全部细纲', 'Clear all blueprints'),
      confirmText: text('清空全部', 'Clear all'),
      danger: true,
    })
    if (!ok || !isCurrentProjectSession(projectSession)) return

    const result = await clearAllBlueprints(projectSession, projectKey)
    if (!isCurrentProjectSession(projectSession)) return
    if (!result.success) {
      toast.error(text(`清空失败\n\n${result.error ?? '未知错误'}`, 'Could not clear the chapter blueprints.'))
      return
    }
    const current = currentWorkingState(projectKey, projectSession)
    const next = reconcileClearedBlueprintSnapshots(current.blueprints, clearedSnapshots)
    persistProjectDraftState(projectKey, projectSession, next.blueprints, next.dirtyChapterNumbers)
    if (next.dirtyChapterNumbers.size === 0) {
      clearAutoSaveTimer()
      setAutoSaveState('idle')
    }
    if (isCurrentProjectSession(projectSession)) {
      setEditingChapterNumber(null)
      setActiveTocChapter(null)
    }
    emitBlueprintResourceRefresh(projectKey, projectSession)
    toast.success(text('已清空全部细纲', 'All chapter blueprints cleared'))
  }, [
    blueprintsRef,
    clearAllBlueprints,
    clearAutoSaveTimer,
    currentBlueprintsState.length,
    currentWorkingState,
    dataProjectSessionRef,
    persistProjectDraftState,
    projectKey,
    projectMatches,
    setActiveTocChapter,
    setAutoSaveState,
    setEditingChapterNumber,
    text,
  ])

  const handlePlanBlueprints = useCallback((): void => {
    const projectSession = currentProjectSessionForPath(projectKey)
    if (!projectMatches || !projectSession) return
    handoffToBlueprint({
      existingCount: blueprintsRef.current.length,
      nextChapterNumber: nextWriteChapter ?? blueprintsRef.current.length + 1,
      totalChapters,
    })
  }, [blueprintsRef, nextWriteChapter, projectKey, projectMatches, totalChapters])

  const handleWriteChapter = useCallback((blueprint: ChapterBlueprint): void => {
    const projectSession = matchingDataProjectSession(projectKey, dataProjectSessionRef.current)
    if (!projectSession) return
    void openChapterWritingWorkspace(blueprint, projectSession).catch((error) => {
      const message = errorMessage(error)
      toast.error(text(`无法打开章节写作区：${message}`, `Could not open the chapter writing workspace: ${message}`))
    })
  }, [dataProjectSessionRef, projectKey, text])

  return {
    handleAddChapter,
    handleDeleteChapter,
    handleClearAllBlueprints,
    handlePlanBlueprints,
    handleWriteChapter,
  }
}
