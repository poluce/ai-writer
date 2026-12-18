import { useCallback, useEffect, useRef, useState } from 'react'

import type { PlotTreeSnapshot, PlotTreeSourceBundle } from '../../../shared/plot-tree'
import {
  dbPlotTreeClearWithSession,
  dbPlotTreeReadWithSession,
  dbPlotTreeSaveWithSession,
} from '../../../services/clients/narrative-client'
import type { GeneratePlotTreeInput } from '../../../services/plot-tree-generator'
import { useProjectStore } from '../../../stores/project-store'
import { useWorkflowStore } from '../../../stores/workflow-store'
import { getI18nState, useI18n } from '../../i18n/use-i18n'
import { captureProjectSession, isProjectSessionCurrent, isProjectSessionPath } from '../../project-session-gate'
import {
  plotTreeErrorMessage,
  plotTreeFailureLogMessage,
  resolvePlotTreeFailureCode,
  type LocaleText,
  type PlotTreeFailureCode,
} from './plot-tree-error'
import type { NarrativeThreadEditorView } from './use-narrative-thread-data'

export interface UsePlotTreeControllerOptions {
  projectKey: string
  view: NarrativeThreadEditorView
  generator: (request: GeneratePlotTreeInput) => Promise<PlotTreeSnapshot>
  /** Already resolved from the current render's generation models and UI override. */
  selectedPlotModelId: string | null
}

/**
 * Plot-tree tab lifecycle: reads the source bundle when the tab becomes
 * visible, generates and saves snapshots under a frozen session/model/locale,
 * aborts an in-flight plot request on project change or unmount, and clears the
 * derived snapshot. Generation failure logs only safe error codes.
 */
export function usePlotTreeController({
  projectKey,
  view,
  generator,
  selectedPlotModelId,
}: UsePlotTreeControllerOptions) {
  const { text } = useI18n()
  const currentProjectId = useProjectStore(state => state.currentProject?.id)
  const [plotSources, setPlotSources] = useState<PlotTreeSourceBundle | null>(null)
  const [plotBusy, setPlotBusy] = useState(false)
  const [plotError, setPlotError] = useState('')
  const plotAbortRef = useRef<AbortController | null>(null)

  const loadPlotTree = useCallback(async () => {
    const session = captureProjectSession(useProjectStore.getState().currentProject)
    if (!session || !isProjectSessionPath(session, projectKey)) return
    try {
      const sources = await dbPlotTreeReadWithSession(session, projectKey)
      if (!isProjectSessionCurrent(session)) return
      setPlotSources(sources)
      setPlotError('')
    } catch (error) {
      if (isProjectSessionCurrent(session)) {
        setPlotError(plotTreeErrorMessage(
          error,
          text,
          ['无法读取剧情总览资料。', 'Could not read plot tree sources.'],
        ))
      }
    }
  }, [projectKey, text])

  useEffect(() => {
    if (view === 'plot-tree') queueMicrotask(() => { void loadPlotTree() })
  }, [loadPlotTree, currentProjectId, view])

  useEffect(() => () => {
    plotAbortRef.current?.abort()
  }, [currentProjectId, projectKey])

  const refreshPlotTree = async () => {
    const session = captureProjectSession(useProjectStore.getState().currentProject)
    const uiLocale = getI18nState().locale
    const uiText: LocaleText = (zhCNText, enUSText) => uiLocale === 'en-US' ? enUSText : zhCNText
    const frozenModelId = selectedPlotModelId
    if (!session || !isProjectSessionPath(session, projectKey) || !plotSources
      || !frozenModelId || plotBusy) return
    const controller = new AbortController()
    plotAbortRef.current?.abort()
    plotAbortRef.current = controller
    setPlotBusy(true)
    setPlotError('')
    let failureCode: PlotTreeFailureCode | null = null
    try {
      const snapshot = await generator({
        modelId: frozenModelId,
        projectSession: session,
        sources: plotSources,
        signal: controller.signal,
      })
      if (!isProjectSessionCurrent(session) || controller.signal.aborted) return
      let saved
      try {
        saved = await dbPlotTreeSaveWithSession(session, snapshot, plotSources.sourceRevision, projectKey)
      } catch {
        failureCode = 'save_failed'
        throw new Error('剧情树快照保存失败')
      }
      if (!isProjectSessionCurrent(session) || controller.signal.aborted) return
      const savedSnapshot = saved.snapshot
      if (!saved.success || !savedSnapshot) {
        if (saved.errorCode === 'sources-changed') {
          failureCode = 'sources_changed'
          await loadPlotTree()
        } else {
          failureCode = 'save_failed'
        }
        throw new Error(saved.errorCode === 'sources-changed'
          ? uiText(
              '剧情资料在生成期间已更新，本次结果未保存，请重新生成。',
              'Plot sources changed during generation. This result was not saved; generate it again.',
            )
          : '剧情树快照保存失败')
      }
      setPlotSources(previous => previous ? { ...previous, snapshot: savedSnapshot } : previous)
    } catch (error) {
      if (isProjectSessionCurrent(session) && !controller.signal.aborted) {
        failureCode ??= resolvePlotTreeFailureCode(error)
        if (failureCode) {
          useWorkflowStore.getState().addLog('error', plotTreeFailureLogMessage(failureCode, uiText))
        }
        setPlotError(plotTreeErrorMessage(
          error,
          uiText,
          ['剧情总览生成失败。', 'Could not generate the plot tree.'],
        ))
      }
    } finally {
      if (plotAbortRef.current === controller) plotAbortRef.current = null
      if (isProjectSessionCurrent(session) && !controller.signal.aborted) setPlotBusy(false)
    }
  }

  const clearPlotTree = async () => {
    const session = captureProjectSession(useProjectStore.getState().currentProject)
    if (!session || !isProjectSessionPath(session, projectKey) || !plotSources?.snapshot) return
    setPlotError('')
    try {
      const result = await dbPlotTreeClearWithSession(session, projectKey)
      if (!isProjectSessionCurrent(session)) return
      if (!result.success) throw new Error(result.error ?? text(
        '无法清除剧情总览。',
        'Could not clear the plot tree.',
      ))
      setPlotSources(previous => previous ? { ...previous, snapshot: null } : previous)
    } catch (error) {
      if (isProjectSessionCurrent(session)) {
        setPlotError(plotTreeErrorMessage(
          error,
          text,
          ['无法清除剧情总览。', 'Could not clear the plot tree.'],
        ))
      }
    }
  }

  return {
    plotSources,
    plotBusy,
    plotError,
    refreshPlotTree,
    clearPlotTree,
  }
}
