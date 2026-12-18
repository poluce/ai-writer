/**
 * 章节细纲编辑器 — 薄协调层。
 *
 * 草稿账本/自动保存在 useChapterCardDraft，远端加载与权威章节在 useChapterCardData，
 * 旧版导入正文恢复在 useChapterCardLegacyRecovery，新建/删除/清空/写作交接在
 * useChapterCardActions；纯派生逻辑在 chapter-card-view-model，展示区域拆到
 * chapter-card/ 下的工具栏、横幅、空态、目录与条目流。本文件只保留视图选择状态、
 * 刷新事件接线与页头/版式组合。
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  BookOpen,
  RefreshCw,
} from 'lucide-react'
import { useProjectStore } from '../../stores/project-store'
import { useCharacterStore } from '../../stores/character-store'
import type { ProjectSessionContext } from '../../shared/ipc-channels'
import {
  projectSessionContextFromProject,
  sameProjectPathKey,
  sameProjectSessionContext,
} from '../../shared/project-session-context'
import { onRefreshResource, onFinalizeComplete } from '../../application/ui/events'
import {
  dbBlueprintClearAllWithSession,
  dbBlueprintDeleteWithSession,
} from '../../services/clients/blueprint-client'
import { useI18n } from '../i18n/use-i18n'
import { shouldRefreshBlueprints } from './blueprint-refresh'
import { currentProjectSessionForPath } from './chapter-card-shared'
import { useChapterCardDraft } from './chapter-card/use-chapter-card-draft'
import { useChapterCardData } from './chapter-card/use-chapter-card-data'
import { useChapterCardLegacyRecovery } from './chapter-card/use-chapter-card-legacy-recovery'
import { useChapterCardActions } from './chapter-card/use-chapter-card-actions'
import {
  FILTER_ALL,
  deriveAvailableRoles,
  deriveChapterCardCapabilities,
  filterChapterBlueprints,
  hasAnyAuthorGuidance,
  isAutoSaveSettled,
  resolveActiveTocChapterFromScroll,
  resolveAutoSaveLabel,
  resolveDisplayedAutoSaveState,
  type LedgerDensity,
} from './chapter-card/chapter-card-view-model'
import { ChapterCardBanners } from './chapter-card/ChapterCardBanners'
import {
  ChapterCardEmptyBlueprintState,
  ChapterCardNoMatchingState,
} from './chapter-card/ChapterCardEmptyStates'
import { ChapterCardHeader } from './chapter-card/ChapterCardHeader'
import { ChapterCardToolbar } from './chapter-card/ChapterCardToolbar'
import { ChapterCardToc } from './chapter-card/ChapterCardToc'
import { ChapterCardLedgerStream } from './chapter-card/ChapterCardLedgerStream'

interface ChapterCardEditorProps {
  projectKey: string
  initialChapterNumber?: number
}

/** 章节细纲编辑器 — 连续分章剧本手稿 */
export default function ChapterCardEditor({
  projectKey,
  initialChapterNumber,
}: ChapterCardEditorProps) {
  const { text, locale } = useI18n()
  const currentProject = useProjectStore(s => s.currentProject)
  const characterCards = useCharacterStore(s => s.characters)
  const characterLoaded = useCharacterStore(s => s.loaded)
  const characterProjectSession = useCharacterStore(s => s.dataProjectSession)

  const [density, setDensity] = useState<LedgerDensity>('read')
  const [roleFilter, setRoleFilter] = useState<string>(FILTER_ALL)
  const [searchQuery, setSearchQuery] = useState('')
  const [editingChapterNumber, setEditingChapterNumber] = useState<number | null>(null)
  const [activeTocChapter, setActiveTocChapter] = useState<number | null>(null)

  const pageRef = useRef<HTMLDivElement>(null)
  const dataProjectSessionRef = useRef<ProjectSessionContext | null>(null)

  const currentProjectSession = projectSessionContextFromProject(currentProject)
  const renderedProjectId = currentProjectSession?.projectId ?? null
  const renderedProjectPath = currentProjectSession?.projectPath ?? null
  const projectMatches = sameProjectPathKey(currentProjectSession?.projectPath, projectKey)

  const scrollToChapter = useCallback((chapterNumber: number) => {
    setActiveTocChapter(chapterNumber)
    requestAnimationFrame(() => {
      document
        .getElementById(`chapter-ledger-entry-${chapterNumber}`)
        ?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    })
  }, [])

  const draft = useChapterCardDraft({
    projectKey,
    projectMatches,
    text,
    dataProjectSessionRef,
  })
  const {
    blueprints,
    dirtyChapterNumbers,
    saving,
    autoSaveState,
    blueprintsRef,
    updateBlueprintField,
    flushPendingAutoSave,
  } = draft

  const {
    loading,
    dataProjectSession,
    nextWriteChapter,
    authorityError,
    legacyImportedTextRecoveryChapter,
    loadBlueprints,
  } = useChapterCardData({
    projectKey,
    projectMatches,
    renderedProjectId,
    renderedProjectPath,
    locale,
    text,
    dataProjectSessionRef,
    draft,
    setActiveTocChapter,
  })

  const projectDataReady = Boolean(
    projectMatches
    && sameProjectSessionContext(currentProjectSession, dataProjectSession),
  )

  const characterSuggestions = useMemo(() => {
    if (!characterLoaded || !currentProjectSession) return []
    if (!sameProjectSessionContext(characterProjectSession, currentProjectSession)) return []
    return characterCards.map(card => card.name).filter(Boolean)
  }, [characterCards, characterLoaded, characterProjectSession, currentProjectSession])

  const {
    recoveringLegacyImportedText,
    handleClearLegacyImportedText,
  } = useChapterCardLegacyRecovery({
    projectKey,
    projectMatches,
    text,
    dataProjectSessionRef,
    loadBlueprints,
  })

  const {
    handleAddChapter,
    handleDeleteChapter,
    handleClearAllBlueprints,
    handlePlanBlueprints,
    handleWriteChapter,
  } = useChapterCardActions({
    projectKey,
    projectMatches,
    text,
    nextWriteChapter,
    authorityError,
    activeTocChapter,
    editingChapterNumber,
    totalChapters: currentProject?.novelConfig.totalChapters,
    dataProjectSessionRef,
    draft,
    ui: {
      setEditingChapterNumber,
      setActiveTocChapter,
      setRoleFilter,
      setSearchQuery,
      setDensity,
      scrollToChapter,
    },
    clients: {
      deleteBlueprint: (projectSession, selected, projectKey) =>
        dbBlueprintDeleteWithSession(projectSession, selected.chapterNumber, projectKey),
      clearAllBlueprints: (projectSession, projectKey) =>
        dbBlueprintClearAllWithSession(projectSession, projectKey),
    },
  })

  useEffect(() => {
    if (loading || initialChapterNumber === undefined) return
    const exists = blueprintsRef.current.some(
      blueprint => blueprint.chapterNumber === initialChapterNumber,
    )
    if (exists) {
      setRoleFilter(FILTER_ALL)
      setSearchQuery('')
      setDensity('read')
      scrollToChapter(initialChapterNumber)
    }
  }, [blueprintsRef, initialChapterNumber, loading, scrollToChapter])

  useEffect(() => {
    const unsubscribers = [
      onFinalizeComplete(({ projectPath, projectSession }) => {
        if (
          !sameProjectPathKey(projectPath, projectKey)
          || !sameProjectSessionContext(projectSession, currentProjectSessionForPath(projectKey))
        ) return
        loadBlueprints()
      }),
      onRefreshResource((payload) => {
        if (
          sameProjectSessionContext(
            payload.projectSession,
            currentProjectSessionForPath(projectKey),
          )
          && shouldRefreshBlueprints(payload.resources)
        ) {
          loadBlueprints()
        }
      }),
    ]
    return () => {
      for (const unsubscribe of unsubscribers) unsubscribe()
    }
  }, [loadBlueprints, projectKey])

  if (loading) {
    return (
      <div className="flex items-center justify-center h-full gap-2" style={{ color: 'var(--color-text-muted)' }}>
        <RefreshCw size={16} className="animate-spin" /> {text('加载章节细纲...', 'Loading chapter blueprints...')}
      </div>
    )
  }

  if (!projectMatches) {
    return (
      <div className="flex flex-col items-center justify-center h-full gap-3 opacity-40">
        <BookOpen size={36} />
        <span className="text-sm">{text('此标签属于另一个项目，请切回原项目后继续。', 'This tab belongs to another project. Switch back to continue.')}</span>
      </div>
    )
  }

  const visibleBlueprints = projectDataReady ? blueprints : []
  const nextWritableBlueprint = nextWriteChapter === null
    ? null
    : visibleBlueprints.find(blueprint => blueprint.chapterNumber === nextWriteChapter)
  const canRecoverLegacyImportedText = projectDataReady
    && legacyImportedTextRecoveryChapter !== null

  const capabilities = deriveChapterCardCapabilities({
    projectDataReady,
    authorityError,
    nextWriteChapter,
    blueprintCount: visibleBlueprints.length,
    saving,
  })
  const availableRoles = deriveAvailableRoles(visibleBlueprints)
  const hasAnyGuidance = hasAnyAuthorGuidance(visibleBlueprints)
  const filteredBlueprints = filterChapterBlueprints(visibleBlueprints, {
    roleFilter,
    searchQuery,
  })
  const resolvedAutoSaveState = resolveDisplayedAutoSaveState(
    autoSaveState,
    dirtyChapterNumbers.size,
  )
  const saveLabel = resolveAutoSaveLabel(resolvedAutoSaveState, text)
  const autoSaveSettled = isAutoSaveSettled(resolvedAutoSaveState)

  const handlePageScroll = () => {
    const container = pageRef.current
    if (!container || filteredBlueprints.length === 0) return
    const threshold = container.getBoundingClientRect().top + 110
    const entries = filteredBlueprints.flatMap(blueprint => {
      const element = document.getElementById(`chapter-ledger-entry-${blueprint.chapterNumber}`)
      return element
        ? [{ chapterNumber: blueprint.chapterNumber, top: element.getBoundingClientRect().top }]
        : []
    })
    const next = resolveActiveTocChapterFromScroll(
      entries,
      {
        firstChapterNumber: filteredBlueprints[0].chapterNumber,
        lastChapterNumber: filteredBlueprints[filteredBlueprints.length - 1].chapterNumber,
      },
      {
        threshold,
        scrollTop: container.scrollTop,
        clientHeight: container.clientHeight,
        scrollHeight: container.scrollHeight,
      },
    )
    setActiveTocChapter(prev => (prev === next ? prev : next))
  }

  const jumpToWritableChapter = () => {
    if (!nextWritableBlueprint) return
    setRoleFilter(FILTER_ALL)
    setSearchQuery('')
    setDensity('read')
    scrollToChapter(nextWritableBlueprint.chapterNumber)
  }

  const handleDensityChange = (nextDensity: LedgerDensity): void => {
    if (nextDensity === 'compact') setEditingChapterNumber(null)
    setDensity(nextDensity)
  }

  const handleTocSelect = (chapterNumber: number): void => {
    if (density === 'compact') {
      setDensity('read')
      setEditingChapterNumber(null)
    }
    scrollToChapter(chapterNumber)
  }

  const handleStartEdit = (chapterNumber: number): void => {
    setDensity('read')
    setEditingChapterNumber(chapterNumber)
    setActiveTocChapter(chapterNumber)
  }

  function handleDoneEdit(): void {
    setEditingChapterNumber(null)
    flushPendingAutoSave()
  }

  const handleResetFilters = (): void => {
    setRoleFilter(FILTER_ALL)
    setSearchQuery('')
  }

  return (
    <div className="chapter-ledger-page" ref={pageRef} onScroll={handlePageScroll}>
      <div className="chapter-ledger-sheet">
        <ChapterCardHeader
          visibleBlueprints={visibleBlueprints}
          projectDataReady={projectDataReady}
          nextWritableBlueprint={nextWritableBlueprint}
          resolvedAutoSaveState={resolvedAutoSaveState}
          autoSaveSettled={autoSaveSettled}
          saveLabel={saveLabel}
          loading={loading}
          capabilities={capabilities}
          clearAllLabel={text('清空全部细纲', 'Clear all blueprints')}
          toolbar={visibleBlueprints.length > 0 ? (
            <ChapterCardToolbar
              availableRoles={availableRoles}
              hasAnyGuidance={hasAnyGuidance}
              roleFilter={roleFilter}
              searchQuery={searchQuery}
              density={density}
              onRoleFilterChange={setRoleFilter}
              onSearchQueryChange={setSearchQuery}
              onDensityChange={handleDensityChange}
            />
          ) : undefined}
          onJumpToWritable={jumpToWritableChapter}
          onPlanBlueprints={handlePlanBlueprints}
          onAddChapter={handleAddChapter}
          onReload={() => void loadBlueprints()}
          onClearAll={() => void handleClearAllBlueprints()}
        />

        <ChapterCardBanners
          canRecoverLegacyImportedText={canRecoverLegacyImportedText}
          legacyImportedTextRecoveryChapter={legacyImportedTextRecoveryChapter}
          recoveringLegacyImportedText={recoveringLegacyImportedText}
          authorityError={authorityError}
          showAuthorityError={projectDataReady && Boolean(authorityError) && !canRecoverLegacyImportedText}
          handleClearLegacyImportedText={() => void handleClearLegacyImportedText()}
        />

        {visibleBlueprints.length === 0 ? (
          <ChapterCardEmptyBlueprintState
            canPlanBlueprints={capabilities.canPlanBlueprints}
            canAddChapter={capabilities.canAddChapter}
            onPlanBlueprints={handlePlanBlueprints}
            onAddChapter={handleAddChapter}
          />
        ) : filteredBlueprints.length === 0 ? (
          <ChapterCardNoMatchingState onResetFilters={handleResetFilters} />
        ) : (
          <div className="chapter-ledger-body">
            <ChapterCardToc
              blueprints={filteredBlueprints}
              activeTocChapter={activeTocChapter}
              onSelectChapter={handleTocSelect}
            />
            <ChapterCardLedgerStream
              blueprints={filteredBlueprints}
              projectDataReady={projectDataReady}
              nextWritableBlueprint={nextWritableBlueprint}
              editingChapterNumber={editingChapterNumber}
              density={density}
              characterSuggestions={characterSuggestions}
              onStartEdit={handleStartEdit}
              onDoneEdit={handleDoneEdit}
              onUpdateField={updateBlueprintField}
              onDeleteChapter={selected => void handleDeleteChapter(selected)}
              handleWriteChapter={handleWriteChapter}
            />
          </div>
        )}
      </div>
    </div>
  )
}
