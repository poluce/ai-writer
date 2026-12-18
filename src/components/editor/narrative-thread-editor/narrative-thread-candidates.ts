import type { NarrativeThreadEventCandidate } from '../../../services/narrative-thread-candidate-generator'

export type AICandidateMode = 'plan' | 'event'

export interface BoundEventCandidate extends NarrativeThreadEventCandidate {
  planId: number
  draftId: number
  chapterNumber: number
}

export interface EventCandidateBinding {
  planId: number
  draftId: number
  chapterNumber: number
}

/**
 * Binds a model-proposed event candidate to the plan and finalized draft
 * selected when generation started, so confirmation cannot drift to another row.
 */
export function bindEventCandidate(
  candidate: NarrativeThreadEventCandidate,
  binding: EventCandidateBinding,
): BoundEventCandidate {
  return {
    ...candidate,
    planId: binding.planId,
    draftId: binding.draftId,
    chapterNumber: binding.chapterNumber,
  }
}

/** Rejecting a candidate removes that exact list entry (existing reference-identity semantics). */
export function withoutCandidate<T>(candidates: readonly T[], candidate: T): T[] {
  return candidates.filter(item => item !== candidate)
}
