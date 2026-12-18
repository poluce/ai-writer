import type { NarrativeThreadEventInput, NarrativeThreadEventType } from '../../../shared/narrative-thread'
import type { BoundEventCandidate } from './narrative-thread-candidates'

/**
 * Shared inline "confirm finalized event" (beat) form state. Draft/type/evidence/
 * reason intentionally survive switching between threads; only opening a thread
 * clears the inline error and saving resets the plan binding, evidence and reason.
 */
export interface NarrativeThreadEventFormState {
  planId: number | null
  draftId: number
  type: NarrativeThreadEventType
  evidence: string
  reason: string
}

export const EMPTY_NARRATIVE_THREAD_EVENT_FORM: Readonly<NarrativeThreadEventFormState> = Object.freeze({
  planId: null,
  draftId: 0,
  type: 'planted',
  evidence: '',
  reason: '',
})

export function createEmptyNarrativeThreadEventForm(): NarrativeThreadEventFormState {
  return { ...EMPTY_NARRATIVE_THREAD_EVENT_FORM }
}

export interface NarrativeThreadEventSaveHandlers {
  onStart(): void
  onSaved(): void
  onEvidenceBoundaryError(): void
}

/** Save is possible only when the form is bound to a thread and has non-blank evidence and reason. */
export function canConfirmNarrativeThreadEventForm(form: NarrativeThreadEventFormState): boolean {
  return form.planId !== null
    && form.evidence.trim().length > 0
    && form.reason.trim().length > 0
}

/** Builds the confirmation payload for the inline event form, or null while no thread is bound. */
export function narrativeThreadEventInput(form: NarrativeThreadEventFormState): NarrativeThreadEventInput | null {
  if (form.planId === null) return null
  return {
    planId: form.planId,
    draftId: form.draftId,
    type: form.type,
    evidence: form.evidence,
    reason: form.reason,
  }
}

/** Drops the candidate-only binding metadata before confirming an AI-proposed event. */
export function narrativeThreadEventInputFromCandidate(candidate: BoundEventCandidate): NarrativeThreadEventInput {
  return {
    planId: candidate.planId,
    draftId: candidate.draftId,
    type: candidate.type,
    evidence: candidate.evidence,
    reason: candidate.reason,
  }
}

const SHORT_EVIDENCE_BOUNDARY_FAILURE = '短证据必须来自绑定的定稿正文'

/** The only event-confirmation failure whose specific text may be surfaced to the author. */
export function isShortEvidenceBoundaryFailure(error: string | undefined): boolean {
  return Boolean(error?.includes(SHORT_EVIDENCE_BOUNDARY_FAILURE))
}
