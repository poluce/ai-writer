import { describe, expect, it } from 'vitest'

import {
  canConfirmNarrativeThreadEventForm,
  createEmptyNarrativeThreadEventForm,
  EMPTY_NARRATIVE_THREAD_EVENT_FORM,
  isShortEvidenceBoundaryFailure,
  narrativeThreadEventInput,
  narrativeThreadEventInputFromCandidate,
  type NarrativeThreadEventFormState,
} from '../../../../../../src/components/editor/narrative-thread-editor/narrative-thread-event-form'
import type { BoundEventCandidate } from '../../../../../../src/components/editor/narrative-thread-editor/narrative-thread-candidates'

const BOUND_FORM: NarrativeThreadEventFormState = {
  planId: 4,
  draftId: 7,
  type: 'planted',
  evidence: '门上出现刻痕。',
  reason: '定稿正文已出现约定的视觉线索。',
}

describe('narrative thread event form helpers', () => {
  it('creates an independent empty event form that matches the legacy defaults', () => {
    const first = createEmptyNarrativeThreadEventForm()
    const second = createEmptyNarrativeThreadEventForm()

    expect(first).toEqual({
      planId: null,
      draftId: 0,
      type: 'planted',
      evidence: '',
      reason: '',
    })
    expect(first).toEqual(EMPTY_NARRATIVE_THREAD_EVENT_FORM)
    expect(first).not.toBe(second)

    first.type = 'resolved'
    first.evidence = '局部证据'
    expect(second.type).toBe('planted')
    expect(second.evidence).toBe('')
    expect(EMPTY_NARRATIVE_THREAD_EVENT_FORM.type).toBe('planted')
  })

  it('can confirm only when a thread is bound and evidence/reason are non-blank', () => {
    expect(canConfirmNarrativeThreadEventForm(BOUND_FORM)).toBe(true)
    expect(canConfirmNarrativeThreadEventForm({ ...BOUND_FORM, planId: null })).toBe(false)
    expect(canConfirmNarrativeThreadEventForm({ ...BOUND_FORM, evidence: '' })).toBe(false)
    expect(canConfirmNarrativeThreadEventForm({ ...BOUND_FORM, evidence: ' \t\n' })).toBe(false)
    expect(canConfirmNarrativeThreadEventForm({ ...BOUND_FORM, reason: '' })).toBe(false)
    expect(canConfirmNarrativeThreadEventForm({ ...BOUND_FORM, reason: '   ' })).toBe(false)
  })

  it('builds the confirmation input only while a thread is bound', () => {
    expect(narrativeThreadEventInput({ ...BOUND_FORM, planId: null })).toBeNull()
    expect(narrativeThreadEventInput({
      ...BOUND_FORM,
      type: 'progressing',
      evidence: ' 门上出现刻痕。 ',
      reason: ' 确认第一章。 ',
    })).toEqual({
      planId: 4,
      draftId: 7,
      type: 'progressing',
      evidence: ' 门上出现刻痕。 ',
      reason: ' 确认第一章。 ',
    })
  })

  it('strips candidate-only binding metadata when building a confirmation input', () => {
    const candidate: BoundEventCandidate = {
      type: 'planted',
      evidence: '门上出现刻痕。',
      reason: '定稿正文已出现约定的视觉线索。',
      planId: 4,
      draftId: 7,
      chapterNumber: 1,
    }

    expect(narrativeThreadEventInputFromCandidate(candidate)).toEqual({
      planId: 4,
      draftId: 7,
      type: 'planted',
      evidence: '门上出现刻痕。',
      reason: '定稿正文已出现约定的视觉线索。',
    })
    expect(narrativeThreadEventInputFromCandidate(candidate)).not.toHaveProperty('chapterNumber')
    expect(candidate.chapterNumber).toBe(1)
  })

  it('recognizes only the short-evidence boundary failure as controlled actionable feedback', () => {
    expect(isShortEvidenceBoundaryFailure('Error: 短证据必须来自绑定的定稿正文；C:\\private\\novel.txt')).toBe(true)
    expect(isShortEvidenceBoundaryFailure('短证据必须来自绑定的定稿正文')).toBe(true)
    expect(isShortEvidenceBoundaryFailure('event confirmation failed')).toBe(false)
    expect(isShortEvidenceBoundaryFailure('短证据不存在于任何位置')).toBe(false)
    expect(isShortEvidenceBoundaryFailure(undefined)).toBe(false)
    expect(isShortEvidenceBoundaryFailure('')).toBe(false)
  })
})
