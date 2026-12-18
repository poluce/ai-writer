import { useCallback, useEffect, useState } from 'react'

import type { DatabaseChannels } from '../../../shared/ipc-channels'
import type { NarrativeThreadView } from '../../../shared/narrative-thread'
import { dbBlueprintGetAllWithSession } from '../../../services/clients/blueprint-client'
import { dbDraftListAllWithSession } from '../../../services/clients/draft-client'
import { dbNarrativeThreadListWithSession } from '../../../services/clients/narrative-client'
import { useProjectStore } from '../../../stores/project-store'
import { useI18n } from '../../i18n/use-i18n'
import { captureProjectSession, isProjectSessionCurrent, isProjectSessionPath } from '../../project-session-gate'
import { toast } from '../../ui/Toast'

export type NarrativeThreadFinalizedDraft = DatabaseChannels['db:draft-list-all']['return'][number]
export type NarrativeThreadBlueprint = DatabaseChannels['db:blueprint-get-all']['return'][number]

export type NarrativeThreadEditorView = 'plot-tree' | 'plans'

export interface UseNarrativeThreadDataOptions {
  projectKey: string
  view: NarrativeThreadEditorView
}

/**
 * Read lifecycle for the editor: threads, finalized draft summaries and
 * blueprints for the frozen project session. It also owns the two selections
 * that default from loaded data (the event form's finalized draft and the AI
 * dialog's blueprint chapter), preserving their "keep an existing choice"
 * behavior across reloads.
 */
export function useNarrativeThreadData({ projectKey, view }: UseNarrativeThreadDataOptions) {
  const { text } = useI18n()
  const currentProjectId = useProjectStore(state => state.currentProject?.id)
  const [threads, setThreads] = useState<NarrativeThreadView[]>([])
  const [finalizedDrafts, setFinalizedDrafts] = useState<NarrativeThreadFinalizedDraft[]>([])
  const [blueprints, setBlueprints] = useState<NarrativeThreadBlueprint[]>([])
  const [eventDraftId, setEventDraftId] = useState(0)
  const [aiBlueprintChapter, setAiBlueprintChapter] = useState(0)

  const reload = useCallback(async () => {
    const session = captureProjectSession(useProjectStore.getState().currentProject)
    if (!session || !isProjectSessionPath(session, projectKey)) return
    try {
      const [nextThreads, drafts, nextBlueprints] = await Promise.all([
        dbNarrativeThreadListWithSession(session, projectKey),
        dbDraftListAllWithSession(session, projectKey),
        dbBlueprintGetAllWithSession(session, projectKey),
      ])
      if (!isProjectSessionCurrent(session)) return
      const finalized = drafts.filter(draft => draft.status === 'finalized')
      setFinalizedDrafts(finalized)
      setThreads(nextThreads)
      setBlueprints(nextBlueprints)
      setEventDraftId(previous => previous || finalized[0]?.id || 0)
      setAiBlueprintChapter(previous => previous || nextBlueprints[0]?.chapterNumber || 0)
    } catch {
      if (isProjectSessionCurrent(session)) toast.error(text('加载伏笔与线索失败', 'Could not load narrative threads'))
    }
  }, [projectKey, text])

  useEffect(() => {
    if (view === 'plans') queueMicrotask(() => { void reload() })
  }, [reload, currentProjectId, view])

  return {
    threads,
    finalizedDrafts,
    blueprints,
    eventDraftId,
    setEventDraftId,
    aiBlueprintChapter,
    setAiBlueprintChapter,
    reload,
  }
}
