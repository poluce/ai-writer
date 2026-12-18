import type { NarrativeThreadPlanInput, NarrativeThreadView } from '../../../shared/narrative-thread'

/** Initial values of the "new plan" form; kept as a factory so state never shares a mutable object. */
export const EMPTY_NARRATIVE_THREAD_PLAN: Readonly<NarrativeThreadPlanInput> = Object.freeze({
  title: '',
  type: '',
  targetStartChapter: 1,
  targetEndChapter: 1,
  authorIntent: '',
})

export type NarrativeThreadPlanField = keyof NarrativeThreadPlanInput

export interface NarrativeThreadPlanFormValidation {
  title: boolean
  type: boolean
  authorIntent: boolean
  chapterRange: boolean
  valid: boolean
}

export function createEmptyNarrativeThreadPlan(): NarrativeThreadPlanInput {
  return { ...EMPTY_NARRATIVE_THREAD_PLAN }
}

/**
 * Copies only the author-editable fields out of a persisted thread.
 * Identity, status, dormancy and event history never leak into the edit form.
 */
export function narrativeThreadPlanFromView(thread: NarrativeThreadView): NarrativeThreadPlanInput {
  return {
    title: thread.title,
    type: thread.type,
    targetStartChapter: thread.targetStartChapter,
    targetEndChapter: thread.targetEndChapter,
    authorIntent: thread.authorIntent,
  }
}

export function setNarrativeThreadPlanField<K extends NarrativeThreadPlanField>(
  plan: NarrativeThreadPlanInput,
  field: K,
  value: NarrativeThreadPlanInput[K],
): NarrativeThreadPlanInput {
  return { ...plan, [field]: value }
}

/**
 * The chapter inputs have always used plain `Number(raw)` coercion.
 * Range validation is deliberately separate so existing browser input
 * behavior (including an empty numeric field) stays unchanged.
 */
export function parseNarrativeThreadChapterInput(raw: string): number {
  return Number(raw)
}

/** Mirrors the "Save plan" button's existing enablement predicate, without `busy`. */
export function validateNarrativeThreadPlanForm(plan: NarrativeThreadPlanInput): NarrativeThreadPlanFormValidation {
  const title = plan.title.trim().length > 0
  const type = plan.type.trim().length > 0
  const authorIntent = plan.authorIntent.trim().length > 0
  // Written as the negated failure predicate to preserve the legacy predicate
  // exactly, including its treatment of non-finite chapter numbers.
  const chapterRange = !(plan.targetEndChapter < plan.targetStartChapter)
  return {
    title,
    type,
    authorIntent,
    chapterRange,
    valid: title && type && authorIntent && chapterRange,
  }
}

export function canSaveNarrativeThreadPlanForm(plan: NarrativeThreadPlanInput): boolean {
  return validateNarrativeThreadPlanForm(plan).valid
}
