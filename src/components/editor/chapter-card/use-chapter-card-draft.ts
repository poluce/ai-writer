/**
 * 章节细纲草稿生命周期 hook。
 *
 * 负责可见草稿状态、固定 Tab 账本同步、防抖自动保存、保存队列、退出保存注册
 * 以及卸载时的末次落盘。远端加载与权威章节读取在 useChapterCardData 中，
 * 本 hook 只接收调用方冻结的数据会话引用，用于校验账本写入对象仍属当前会话。
 */

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type Dispatch,
  type RefObject,
  type SetStateAction,
} from 'react'
import {
  saveAllBlueprints,
  saveChapterBlueprint,
  type ChapterBlueprint,
} from '../../../services/blueprint-domain'
import type { ProjectSessionContext } from '../../../shared/ipc-channels'
import {
  captureBlueprintSnapshots,
  getChapterCardProjectDraft,
  persistChapterCardDraftLedger,
  reconcileSavedBlueprintSnapshots,
  updateChapterCardProjectDraft,
  updateEditableChapterBlueprintField,
  type DraftState,
  type EditableChapterBlueprintField,
} from '../../../shared/chapter-card-draft-ledger'
import { composeEditorDraftTabWriter } from '../../../services/ports/editor-draft-ledger-port'
import { registerEditorExitSaveHandler } from '../../../stores/editor-store'
import { toast } from '../../ui/Toast'
import {
  errorMessage,
  isCurrentProjectSession,
  isLoadedCurrentSession,
  matchingDataProjectSession,
  readDraftLedgerFromFixedTab,
} from '../chapter-card-shared'
import {
  AUTO_SAVE_DELAY_MS,
  type AutoSaveState,
  type LocalizeText,
} from './chapter-card-view-model'

export interface UseChapterCardDraftOptions {
  projectKey: string
  projectMatches: boolean
  text: LocalizeText
  dataProjectSessionRef: RefObject<ProjectSessionContext | null>
}

export interface ChapterCardDraftController {
  blueprints: ChapterBlueprint[]
  dirtyChapterNumbers: Set<number>
  saving: boolean
  autoSaveState: AutoSaveState
  blueprintsRef: RefObject<ChapterBlueprint[]>
  dirtyChapterNumbersRef: RefObject<Set<number>>
  persistRef: RefObject<(forceAll?: boolean) => Promise<void>>
  setSaving: Dispatch<SetStateAction<boolean>>
  setAutoSaveState: Dispatch<SetStateAction<AutoSaveState>>
  applyVisibleDraftState: (nextBlueprints: ChapterBlueprint[], nextDirty: Set<number>) => void
  persistProjectDraftState: (
    projectKey: string,
    projectSession: ProjectSessionContext,
    nextBlueprints: ChapterBlueprint[],
    nextDirty: Set<number>,
  ) => void
  currentWorkingState: (projectKey: string, projectSession: ProjectSessionContext) => DraftState
  clearAutoSaveTimer: () => void
  persistDirtyBlueprints: (forceAll?: boolean) => Promise<void>
  scheduleAutoSave: () => void
  markChapterDirty: (nextBlueprints: ChapterBlueprint[], chapterNumber: number) => void
  updateBlueprintField: <K extends EditableChapterBlueprintField>(
    chapterNumber: number,
    key: K,
    value: ChapterBlueprint[K],
  ) => void
  flushPendingAutoSave: () => void
}

export function useChapterCardDraft({
  projectKey,
  projectMatches,
  text,
  dataProjectSessionRef,
}: UseChapterCardDraftOptions): ChapterCardDraftController {
  const [blueprints, setBlueprints] = useState<ChapterBlueprint[]>([])
  const [saving, setSaving] = useState(false)
  const [autoSaveState, setAutoSaveState] = useState<AutoSaveState>('idle')
  const [dirtyChapterNumbers, setDirtyChapterNumbers] = useState<Set<number>>(() => new Set())
  const blueprintsRef = useRef<ChapterBlueprint[]>([])
  const dirtyChapterNumbersRef = useRef<Set<number>>(new Set())
  const autoSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const saveInFlightRef = useRef(false)
  const saveQueuedRef = useRef(false)
  const mountedRef = useRef(true)

  const applyVisibleDraftState = useCallback((
    nextBlueprints: ChapterBlueprint[],
    nextDirty: Set<number>,
  ): void => {
    blueprintsRef.current = nextBlueprints
    dirtyChapterNumbersRef.current = nextDirty
    setBlueprints(nextBlueprints)
    setDirtyChapterNumbers(nextDirty)
  }, [])

  const persistProjectDraftState = useCallback((
    targetProjectKey: string,
    projectSession: ProjectSessionContext,
    nextBlueprints: ChapterBlueprint[],
    nextDirty: Set<number>,
  ): void => {
    if (!isLoadedCurrentSession(projectSession, dataProjectSessionRef.current)) return
    const ledger = updateChapterCardProjectDraft(
      readDraftLedgerFromFixedTab(),
      targetProjectKey,
      nextBlueprints,
      nextDirty,
    )
    persistChapterCardDraftLedger(composeEditorDraftTabWriter(), ledger)
    applyVisibleDraftState(nextBlueprints, nextDirty)
  }, [applyVisibleDraftState, dataProjectSessionRef])

  const currentWorkingState = useCallback((
    targetProjectKey: string,
    projectSession: ProjectSessionContext,
  ): DraftState => {
    if (isLoadedCurrentSession(projectSession, dataProjectSessionRef.current)) {
      return {
        blueprints: blueprintsRef.current,
        dirtyChapterNumbers: dirtyChapterNumbersRef.current,
      }
    }
    const draft = getChapterCardProjectDraft(readDraftLedgerFromFixedTab(), targetProjectKey)
    return {
      blueprints: draft?.blueprints ?? [],
      dirtyChapterNumbers: new Set(draft?.dirtyChapterNumbers ?? []),
    }
  }, [dataProjectSessionRef])

  const clearAutoSaveTimer = useCallback(() => {
    if (autoSaveTimerRef.current) {
      clearTimeout(autoSaveTimerRef.current)
      autoSaveTimerRef.current = null
    }
  }, [])

  const persistDirtyBlueprints = useCallback(async (forceAll = false): Promise<void> => {
    if (saveInFlightRef.current) {
      saveQueuedRef.current = true
      return
    }
    if (!projectMatches) return
    const projectSession = matchingDataProjectSession(projectKey, dataProjectSessionRef.current)
    if (!projectSession) return

    saveInFlightRef.current = true
    if (mountedRef.current) {
      setSaving(true)
      setAutoSaveState('saving')
    }
    try {
      do {
        saveQueuedRef.current = false
        const currentDirty = dirtyChapterNumbersRef.current
        const allBlueprints = blueprintsRef.current
        const dirtyList = forceAll
          ? allBlueprints
          : allBlueprints.filter(blueprint => currentDirty.has(blueprint.chapterNumber))
        if (dirtyList.length === 0) break

        let savedSnapshots: ReturnType<typeof captureBlueprintSnapshots>
        if (dirtyList.length === 1 && !forceAll) {
          const selected = dirtyList[0]
          savedSnapshots = captureBlueprintSnapshots([selected])
          await saveChapterBlueprint(selected, projectKey, projectSession)
        } else {
          const saveInput = forceAll ? allBlueprints : dirtyList
          savedSnapshots = captureBlueprintSnapshots(saveInput)
          await saveAllBlueprints(saveInput, projectKey, projectSession)
        }

        if (!isCurrentProjectSession(projectSession)) return
        const current = currentWorkingState(projectKey, projectSession)
        const nextDirty = reconcileSavedBlueprintSnapshots(
          current.blueprints,
          current.dirtyChapterNumbers,
          savedSnapshots,
        )
        persistProjectDraftState(
          projectKey,
          projectSession,
          current.blueprints,
          nextDirty,
        )
        if (nextDirty.size > 0) {
          saveQueuedRef.current = true
        }
      } while (saveQueuedRef.current)

      if (mountedRef.current) setAutoSaveState('saved')
    } catch (error) {
      if (!isCurrentProjectSession(projectSession)) return
      const message = errorMessage(error)
      toast.error(text(`自动保存细纲失败：${message}`, 'Could not save chapter blueprints.'))
      if (mountedRef.current) setAutoSaveState('error')
    } finally {
      saveInFlightRef.current = false
      if (mountedRef.current) setSaving(false)
    }
  }, [
    currentWorkingState,
    dataProjectSessionRef,
    persistProjectDraftState,
    projectKey,
    projectMatches,
    text,
  ])

  const persistRef = useRef(persistDirtyBlueprints)
  useEffect(() => {
    persistRef.current = persistDirtyBlueprints
  }, [persistDirtyBlueprints])

  const scheduleAutoSave = useCallback(() => {
    if (!mountedRef.current) return
    setAutoSaveState('pending')
    clearAutoSaveTimer()
    autoSaveTimerRef.current = setTimeout(() => {
      autoSaveTimerRef.current = null
      void persistRef.current(false)
    }, AUTO_SAVE_DELAY_MS)
  }, [clearAutoSaveTimer])

  const markChapterDirty = useCallback((
    nextBlueprints: ChapterBlueprint[],
    chapterNumber: number,
  ): void => {
    if (!projectMatches) return
    const projectSession = matchingDataProjectSession(projectKey, dataProjectSessionRef.current)
    if (!projectSession) return
    const nextDirty = new Set(dirtyChapterNumbersRef.current)
    nextDirty.add(chapterNumber)
    persistProjectDraftState(projectKey, projectSession, nextBlueprints, nextDirty)
  }, [dataProjectSessionRef, persistProjectDraftState, projectKey, projectMatches])

  const updateBlueprintField = useCallback(<K extends EditableChapterBlueprintField>(
    chapterNumber: number,
    key: K,
    value: ChapterBlueprint[K],
  ): void => {
    const nextBlueprints = blueprintsRef.current.map(blueprint => (
      blueprint.chapterNumber === chapterNumber
        ? updateEditableChapterBlueprintField(blueprint, key, value)
        : blueprint
    ))
    markChapterDirty(nextBlueprints, chapterNumber)
    scheduleAutoSave()
  }, [markChapterDirty, scheduleAutoSave])

  /** 结束编辑时若仍有未触发的防抖计时器，丢弃计时并立即保存一次。 */
  const flushPendingAutoSave = useCallback(() => {
    if (!autoSaveTimerRef.current) return
    clearAutoSaveTimer()
    void persistRef.current(false)
  }, [clearAutoSaveTimer])

  // 退出保存处理函数每次渲染刷新，始终使用最新的项目过滤与文案闭包。
  const exitSaveRef = useRef<() => Promise<void>>(async () => undefined)
  useEffect(() => {
    exitSaveRef.current = async () => {
      clearAutoSaveTimer()
      await persistRef.current(true)
    }
  })

  // 注册生命周期由编辑器 store 的关闭 Tab 路径统一清理；此处不提前解绑，
  // 以保持非活跃 Tab 仍可被退出保存流程找到。
  useEffect(() => {
    registerEditorExitSaveHandler({
      type: 'chapter-card',
      projectKey,
      save: () => exitSaveRef.current(),
    })
  }, [projectKey])

  // 卸载时若有尚未触发的自动保存计时器，立即落盘一次（此时不再更新组件状态）。
  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      if (autoSaveTimerRef.current) {
        clearTimeout(autoSaveTimerRef.current)
        autoSaveTimerRef.current = null
        void persistRef.current(false)
      }
    }
  }, [])

  return {
    blueprints,
    dirtyChapterNumbers,
    saving,
    autoSaveState,
    blueprintsRef,
    dirtyChapterNumbersRef,
    persistRef,
    setSaving,
    setAutoSaveState,
    applyVisibleDraftState,
    persistProjectDraftState,
    currentWorkingState,
    clearAutoSaveTimer,
    persistDirtyBlueprints,
    scheduleAutoSave,
    markChapterDirty,
    updateBlueprintField,
    flushPendingAutoSave,
  }
}
