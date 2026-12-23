import { useState } from 'react'

import type { NarrativeThreadEventInput, NarrativeThreadPlanInput } from '../../../shared/narrative-thread'
import type { NarrativeThreadPlanCandidate } from '../../../services/narrative-thread-candidate-generator'
import {
  dbNarrativeThreadEventConfirmWithSession,
  dbNarrativeThreadPlanCreateWithSession,
  dbNarrativeThreadPlanDeleteWithSession,
  dbNarrativeThreadPlanUpdateWithSession,
} from '../../../services/clients/narrative-client'
import { useProjectStore } from '../../../stores/project-store'
import { useI18n } from '../../i18n/use-i18n'
import { emitRefreshResource } from '../../../application/ui/events'
import { captureProjectSession, isProjectSessionCurrent, isProjectSessionPath } from '../../project-session-gate'
import { toast } from '../../ui/Toast'
import type { BoundEventCandidate } from './narrative-thread-candidates'
import {
  isShortEvidenceBoundaryFailure,
  narrativeThreadEventInputFromCandidate,
  type NarrativeThreadEventSaveHandlers,
} from './narrative-thread-event-form'

export interface UseNarrativeThreadPersistenceOptions {
  projectKey: string
  reload: () => Promise<void>
}

/**
 * Shared write lifecycle for plan CRUD, candidate confirmation and finalized
 * event confirmation. Every operation freezes the project session before the
 * first await, serializes through one `busy` flag, refreshes through `reload`
 * only while that session is still current, and surfaces only the controlled
 * localized toast messages.
 */
export function useNarrativeThreadPersistence({ projectKey, reload }: UseNarrativeThreadPersistenceOptions) {
  const { text } = useI18n()
  const [busy, setBusy] = useState(false)

  const savePlan = async (
    editingId: number | null,
    plan: NarrativeThreadPlanInput,
    onSaved: () => void,
  ) => {
    const session = captureProjectSession(useProjectStore.getState().currentProject)
    if (!session || !isProjectSessionPath(session, projectKey) || busy) return
    setBusy(true)
    try {
      const result = editingId === null
        ? await dbNarrativeThreadPlanCreateWithSession(session, plan, projectKey)
        : await dbNarrativeThreadPlanUpdateWithSession(session, editingId, plan, projectKey)
      if (!result.success) throw new Error(result.error)
      if (!isProjectSessionCurrent(session)) return
      onSaved()
      emitRefreshResource({ resources: ['all'], projectPath: session.projectPath, projectSession: session })
      await reload()
    } catch {
      if (isProjectSessionCurrent(session)) toast.error(text('保存伏笔与线索失败', 'Could not save narrative thread'))
    } finally {
      if (isProjectSessionCurrent(session)) setBusy(false)
    }
  }

  const deletePlan = async (id: number) => {
    const session = captureProjectSession(useProjectStore.getState().currentProject)
    if (!session || !isProjectSessionPath(session, projectKey) || busy) return
    setBusy(true)
    try {
      const result = await dbNarrativeThreadPlanDeleteWithSession(session, id, projectKey)
      if (!result.success) throw new Error(result.error)
      if (isProjectSessionCurrent(session)) {
        emitRefreshResource({ resources: ['all'], projectPath: session.projectPath, projectSession: session })
        await reload()
      }
    } catch {
      if (isProjectSessionCurrent(session)) toast.error(text('删除伏笔与线索失败', 'Could not delete narrative thread'))
    } finally {
      if (isProjectSessionCurrent(session)) setBusy(false)
    }
  }

  const confirmPlanCandidate = async (candidate: NarrativeThreadPlanCandidate, onConfirmed: () => void) => {
    const session = captureProjectSession(useProjectStore.getState().currentProject)
    if (!session || !isProjectSessionPath(session, projectKey) || busy) return
    setBusy(true)
    try {
      const result = await dbNarrativeThreadPlanCreateWithSession(session, candidate, projectKey)
      if (!result.success) throw new Error(result.error)
      if (!isProjectSessionCurrent(session)) return
      onConfirmed()
      emitRefreshResource({ resources: ['all'], projectPath: session.projectPath, projectSession: session })
      await reload()
    } catch {
      if (isProjectSessionCurrent(session)) toast.error(text('保存伏笔与线索失败', 'Could not save narrative thread'))
    } finally {
      if (isProjectSessionCurrent(session)) setBusy(false)
    }
  }

  const confirmEventCandidate = async (candidate: BoundEventCandidate, onConfirmed: () => void) => {
    const session = captureProjectSession(useProjectStore.getState().currentProject)
    if (!session || !isProjectSessionPath(session, projectKey) || busy) return
    setBusy(true)
    try {
      const result = await dbNarrativeThreadEventConfirmWithSession(
        session,
        narrativeThreadEventInputFromCandidate(candidate),
        projectKey,
      )
      if (!result.success) throw new Error(result.error)
      if (!isProjectSessionCurrent(session)) return
      onConfirmed()
      emitRefreshResource({ resources: ['all'], projectPath: session.projectPath, projectSession: session })
      await reload()
    } catch {
      if (isProjectSessionCurrent(session)) toast.error(text('保存定稿事件失败', 'Could not save finalized event'))
    } finally {
      if (isProjectSessionCurrent(session)) setBusy(false)
    }
  }

  const saveEvent = async (input: NarrativeThreadEventInput | null, handlers: NarrativeThreadEventSaveHandlers) => {
    const session = captureProjectSession(useProjectStore.getState().currentProject)
    if (!session || !isProjectSessionPath(session, projectKey) || input === null || busy) return
    setBusy(true)
    handlers.onStart()
    try {
      const result = await dbNarrativeThreadEventConfirmWithSession(session, input, projectKey)
      if (!result.success) {
        if (isShortEvidenceBoundaryFailure(result.error)) {
          handlers.onEvidenceBoundaryError()
          return
        }
        throw new Error('event confirmation failed')
      }
      if (!isProjectSessionCurrent(session)) return
      handlers.onSaved()
      emitRefreshResource({ resources: ['all'], projectPath: session.projectPath, projectSession: session })
      await reload()
    } catch {
      if (isProjectSessionCurrent(session)) toast.error(text('保存定稿事件失败', 'Could not save finalized event'))
    } finally {
      if (isProjectSessionCurrent(session)) setBusy(false)
    }
  }

  return {
    busy,
    savePlan,
    deletePlan,
    confirmPlanCandidate,
    confirmEventCandidate,
    saveEvent,
  }
}
