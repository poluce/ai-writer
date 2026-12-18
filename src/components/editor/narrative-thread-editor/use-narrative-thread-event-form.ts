import { useState } from 'react'

import type { NarrativeThreadEventInput, NarrativeThreadEventType } from '../../../shared/narrative-thread'
import { useI18n } from '../../i18n/use-i18n'
import {
  canConfirmNarrativeThreadEventForm,
  EMPTY_NARRATIVE_THREAD_EVENT_FORM,
  narrativeThreadEventInput,
  type NarrativeThreadEventFormState,
  type NarrativeThreadEventSaveHandlers,
} from './narrative-thread-event-form'

export interface NarrativeThreadEventFormController {
  planId: number | null
  draftId: number
  type: NarrativeThreadEventType
  evidence: string
  reason: string
  error: string
  canSave: boolean
  setDraftId: (draftId: number) => void
  setType: (type: NarrativeThreadEventType) => void
  setEvidence: (evidence: string) => void
  setReason: (reason: string) => void
  openForPlan: (planId: number) => void
  save: () => void
}

export interface UseNarrativeThreadEventFormOptions {
  /** Selection default owned by the load lifecycle (first finalized draft, kept across reloads). */
  draftId: number
  onDraftChange: (draftId: number) => void
  saveEvent: (input: NarrativeThreadEventInput | null, handlers: NarrativeThreadEventSaveHandlers) => Promise<void>
}

/**
 * Interaction state for one thread's inline beat-confirmation form. The chosen
 * draft, event type, evidence and reason persist across thread switches exactly
 * as before; opening a thread clears the boundary error, and a successful save
 * clears the plan binding plus evidence and reason.
 */
export function useNarrativeThreadEventForm({
  draftId,
  onDraftChange,
  saveEvent,
}: UseNarrativeThreadEventFormOptions): NarrativeThreadEventFormController {
  const { text } = useI18n()
  const [planId, setPlanId] = useState<number | null>(EMPTY_NARRATIVE_THREAD_EVENT_FORM.planId)
  const [type, setType] = useState<NarrativeThreadEventType>(EMPTY_NARRATIVE_THREAD_EVENT_FORM.type)
  const [evidence, setEvidence] = useState(EMPTY_NARRATIVE_THREAD_EVENT_FORM.evidence)
  const [reason, setReason] = useState(EMPTY_NARRATIVE_THREAD_EVENT_FORM.reason)
  const [error, setError] = useState('')

  const form: NarrativeThreadEventFormState = { planId, draftId, type, evidence, reason }
  const canSave = canConfirmNarrativeThreadEventForm(form)

  const openForPlan = (nextPlanId: number) => {
    setPlanId(nextPlanId)
    setError('')
  }

  const save = () => {
    void saveEvent(narrativeThreadEventInput(form), {
      onStart: () => setError(''),
      onSaved: () => {
        setPlanId(null)
        setEvidence('')
        setReason('')
      },
      onEvidenceBoundaryError: () => setError(text(
        '请粘贴所选定稿章节中实际出现的短原文。',
        'Paste a short excerpt that appears in the selected finalized chapter.',
      )),
    })
  }

  return {
    planId,
    draftId,
    type,
    evidence,
    reason,
    error,
    canSave,
    setDraftId: onDraftChange,
    setType,
    setEvidence,
    setReason,
    openForPlan,
    save,
  }
}
