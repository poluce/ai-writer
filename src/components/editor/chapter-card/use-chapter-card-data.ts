/**
 * 章节细纲数据生命周期 hook。
 *
 * 负责远端细纲读取、与本地固定 Tab 草稿账本合并、权威下一章读取、请求时序
 * 防串写（LatestRequestGate + 冻结会话）以及加载/权威错误/旧版导入恢复提示状态。
 * 初始挂载的微任务加载也在本 hook 内完成；刷新事件订阅由协调组件接线。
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
import type { I18nLocale } from '../../../application/ui/i18n'
import { readAuthoritativeNextChapter } from '../../../services/authoritative-chapter-sequence'
import { loadDirectoryBlueprints } from '../../../services/blueprint-domain'
import type { ProjectSessionContext } from '../../../shared/ipc-channels'
import { refreshChapterCardDraftFromRemote } from '../../../shared/chapter-card-draft-ledger'
import { sameProjectSessionContext } from '../../../shared/project-session-context'
import { toast } from '../../ui/Toast'
import {
  currentProjectSessionForPath,
  errorMessage,
  isCurrentProjectSession,
  isRenderableProjectSession,
  readDraftLedgerFromFixedTab,
  recoveryChapterFromSequenceError,
} from '../chapter-card-shared'
import { LatestRequestGate } from '../latest-request-gate'
import {
  resolveActiveTocChapterAfterLoad,
  type LocalizeText,
} from './chapter-card-view-model'
import type { ChapterCardDraftController } from './use-chapter-card-draft'

type ChapterCardDraftSync = Pick<
  ChapterCardDraftController,
  | 'applyVisibleDraftState'
  | 'persistProjectDraftState'
  | 'clearAutoSaveTimer'
  | 'setAutoSaveState'
  | 'setSaving'
>

export interface UseChapterCardDataOptions {
  projectKey: string
  projectMatches: boolean
  renderedProjectId: string | null
  renderedProjectPath: string | null
  locale: I18nLocale
  text: LocalizeText
  dataProjectSessionRef: RefObject<ProjectSessionContext | null>
  draft: ChapterCardDraftSync
  setActiveTocChapter: Dispatch<SetStateAction<number | null>>
}

export interface ChapterCardDataController {
  loading: boolean
  dataProjectSession: ProjectSessionContext | null
  nextWriteChapter: number | null
  authorityError: string | null
  legacyImportedTextRecoveryChapter: number | null
  loadBlueprints: () => Promise<void>
}

export function useChapterCardData({
  projectKey,
  projectMatches,
  renderedProjectId,
  renderedProjectPath,
  locale,
  text,
  dataProjectSessionRef,
  draft,
  setActiveTocChapter,
}: UseChapterCardDataOptions): ChapterCardDataController {
  const [loading, setLoading] = useState(true)
  const [dataProjectSession, setDataProjectSession] = useState<ProjectSessionContext | null>(null)
  const [nextWriteChapter, setNextWriteChapter] = useState<number | null>(null)
  const [authorityError, setAuthorityError] = useState<string | null>(null)
  const [legacyImportedTextRecoveryChapter, setLegacyImportedTextRecoveryChapter] = useState<number | null>(null)
  const loadRequestGateRef = useRef(new LatestRequestGate())
  const {
    applyVisibleDraftState,
    persistProjectDraftState,
    clearAutoSaveTimer,
    setAutoSaveState,
    setSaving,
  } = draft

  const loadBlueprints = useCallback(async (): Promise<void> => {
    function clearLoadedState(): void {
      dataProjectSessionRef.current = null
      setDataProjectSession(null)
      setNextWriteChapter(null)
      setAuthorityError(null)
      setLegacyImportedTextRecoveryChapter(null)
      setSaving(false)
      setAutoSaveState('idle')
      clearAutoSaveTimer()
      applyVisibleDraftState([], new Set())
    }

    const projectSession = currentProjectSessionForPath(projectKey)
    if (!isRenderableProjectSession(
      projectSession,
      projectMatches,
      renderedProjectId,
      renderedProjectPath,
    )) {
      loadRequestGateRef.current.begin()
      clearLoadedState()
      setLoading(false)
      return
    }
    const activeSession: ProjectSessionContext = projectSession
    const requestId = loadRequestGateRef.current.begin()
    function isLatestProjectRequest(): boolean {
      return loadRequestGateRef.current.isLatest(requestId)
        && isCurrentProjectSession(activeSession)
    }
    setLoading(true)
    setLegacyImportedTextRecoveryChapter(null)
    if (!sameProjectSessionContext(dataProjectSessionRef.current, activeSession)) {
      clearLoadedState()
    }
    try {
      const restored = await refreshChapterCardDraftFromRemote({
        projectKey,
        loadRemote: () => loadDirectoryBlueprints(projectKey, activeSession),
        readLedger: readDraftLedgerFromFixedTab,
        isProjectCurrent: isLatestProjectRequest,
        commit: (state, restoredDraft) => {
          dataProjectSessionRef.current = activeSession
          setDataProjectSession(activeSession)
          if (restoredDraft) {
            persistProjectDraftState(
              projectKey,
              activeSession,
              state.blueprints,
              state.dirtyChapterNumbers,
            )
          } else {
            applyVisibleDraftState(state.blueprints, state.dirtyChapterNumbers)
          }
        },
      })
      if (!restored || !isLatestProjectRequest()) return
      if (restored.blueprints.length > 0) {
        setActiveTocChapter(previous => resolveActiveTocChapterAfterLoad(
          previous,
          restored.blueprints,
        ))
        if (restored.dirtyChapterNumbers.size > 0) {
          setAutoSaveState('pending')
        }
      }
      try {
        const nextChapter = await readAuthoritativeNextChapter(activeSession, locale)
        if (!isLatestProjectRequest()) return
        setAuthorityError(null)
        setLegacyImportedTextRecoveryChapter(null)
        setNextWriteChapter(nextChapter)
      } catch (error) {
        if (!isLatestProjectRequest()) return
        setAuthorityError(errorMessage(error))
        setLegacyImportedTextRecoveryChapter(recoveryChapterFromSequenceError(error))
        setNextWriteChapter(null)
      }
    } catch (error) {
      if (isLatestProjectRequest()) {
        setAuthorityError(errorMessage(error))
        toast.error(text('读取章节细纲失败', 'Could not load chapter blueprints'))
      }
    } finally {
      if (isLatestProjectRequest()) setLoading(false)
    }
  }, [
    projectKey,
    projectMatches,
    renderedProjectId,
    renderedProjectPath,
    text,
    locale,
    applyVisibleDraftState,
    persistProjectDraftState,
    clearAutoSaveTimer,
    dataProjectSessionRef,
    setActiveTocChapter,
    setAutoSaveState,
    setSaving,
  ])

  useEffect(() => {
    let mounted = true
    Promise.resolve().then(() => { if (mounted) loadBlueprints() })
    return () => { mounted = false }
  }, [loadBlueprints, projectKey])

  return {
    loading,
    dataProjectSession,
    nextWriteChapter,
    authorityError,
    legacyImportedTextRecoveryChapter,
    loadBlueprints,
  }
}
