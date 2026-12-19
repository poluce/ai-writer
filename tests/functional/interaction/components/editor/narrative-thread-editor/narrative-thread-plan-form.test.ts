import { describe, expect, it } from 'vitest'

import {
  canSaveNarrativeThreadPlanForm,
  createEmptyNarrativeThreadPlan,
  EMPTY_NARRATIVE_THREAD_PLAN,
  narrativeThreadPlanFromView,
  parseNarrativeThreadChapterInput,
  setNarrativeThreadPlanField,
  validateNarrativeThreadPlanForm,
} from '../../../../../../src/components/editor/narrative-thread-editor/narrative-thread-plan-form'
import type { NarrativeThreadPlanInput, NarrativeThreadView } from '../../../../../../src/shared/narrative-thread'

const THREAD: NarrativeThreadView = {
  id: 12,
  title: '门上的刻痕',
  type: '伏笔',
  targetStartChapter: 2,
  targetEndChapter: 6,
  authorIntent: '第四章揭示来源。',
  status: 'progressing',
  dormantChapters: 1,
  overdue: true,
  events: [{
    id: 3,
    planId: 12,
    draftId: 7,
    chapterNumber: 1,
    chapterTitle: '第一章',
    type: 'planted',
    evidence: '门上出现刻痕。',
    reason: '埋设入口。',
    createdAt: '2026-01-01T00:00:00.000Z',
  }],
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-02T00:00:00.000Z',
}

const VALID_PLAN: NarrativeThreadPlanInput = {
  title: '门上的刻痕',
  type: '伏笔',
  targetStartChapter: 1,
  targetEndChapter: 3,
  authorIntent: '第三章揭示来源。',
}

describe('narrative thread plan form helpers', () => {
  it('creates an independent empty plan that matches the legacy defaults', () => {
    const first = createEmptyNarrativeThreadPlan()
    const second = createEmptyNarrativeThreadPlan()

    expect(first).toEqual({
      title: '',
      type: '',
      targetStartChapter: 1,
      targetEndChapter: 1,
      authorIntent: '',
    })
    expect(first).toEqual(EMPTY_NARRATIVE_THREAD_PLAN)
    expect(first).not.toBe(second)
    expect(first).not.toBe(EMPTY_NARRATIVE_THREAD_PLAN)

    first.title = '局部草稿'
    first.targetEndChapter = 9
    expect(second.title).toBe('')
    expect(second.targetEndChapter).toBe(1)
    expect(EMPTY_NARRATIVE_THREAD_PLAN.title).toBe('')
  })

  it('projects only author-editable fields out of a persisted thread view', () => {
    const draft = narrativeThreadPlanFromView(THREAD)

    expect(draft).toEqual({
      title: '门上的刻痕',
      type: '伏笔',
      targetStartChapter: 2,
      targetEndChapter: 6,
      authorIntent: '第四章揭示来源。',
    })
    expect(draft).not.toHaveProperty('id')
    expect(draft).not.toHaveProperty('status')
    expect(draft).not.toHaveProperty('dormantChapters')
    expect(draft).not.toHaveProperty('overdue')
    expect(draft).not.toHaveProperty('events')

    draft.title = '编辑后的标题'
    expect(THREAD.title).toBe('门上的刻痕')
  })

  it('updates one typed field at a time without mutating the previous draft', () => {
    const renamed = setNarrativeThreadPlanField(VALID_PLAN, 'title', '门上的三道刻痕')
    const rescheduled = setNarrativeThreadPlanField(renamed, 'targetStartChapter', 4)

    expect(renamed).toEqual({ ...VALID_PLAN, title: '门上的三道刻痕' })
    expect(rescheduled).toEqual({ ...VALID_PLAN, title: '门上的三道刻痕', targetStartChapter: 4 })
    expect(VALID_PLAN.title).toBe('门上的刻痕')
    expect(renamed.targetStartChapter).toBe(1)
    expect(renamed).not.toBe(VALID_PLAN)
    expect(rescheduled).not.toBe(renamed)
  })

  it('keeps the legacy Number(raw) chapter coercion', () => {
    expect(parseNarrativeThreadChapterInput('3')).toBe(3)
    expect(parseNarrativeThreadChapterInput('2.5')).toBe(2.5)
    expect(parseNarrativeThreadChapterInput('')).toBe(0)
    expect(Number.isNaN(parseNarrativeThreadChapterInput('not-a-number'))).toBe(true)
  })

  it('validates required trimmed fields and the inclusive chapter range', () => {
    expect(validateNarrativeThreadPlanForm(VALID_PLAN)).toEqual({
      title: true,
      type: true,
      authorIntent: true,
      chapterRange: true,
      valid: true,
    })
    expect(canSaveNarrativeThreadPlanForm(VALID_PLAN)).toBe(true)

    expect(validateNarrativeThreadPlanForm({ ...VALID_PLAN, title: '   ' })).toMatchObject({
      title: false,
      valid: false,
    })
    expect(validateNarrativeThreadPlanForm({ ...VALID_PLAN, type: '' })).toMatchObject({
      type: false,
      valid: false,
    })
    expect(validateNarrativeThreadPlanForm({ ...VALID_PLAN, authorIntent: '\n\t' })).toMatchObject({
      authorIntent: false,
      valid: false,
    })
    expect(validateNarrativeThreadPlanForm({ ...VALID_PLAN, targetStartChapter: 5, targetEndChapter: 4 })).toMatchObject({
      title: true,
      type: true,
      authorIntent: true,
      chapterRange: false,
      valid: false,
    })
    expect(canSaveNarrativeThreadPlanForm({ ...VALID_PLAN, targetStartChapter: 5, targetEndChapter: 4 })).toBe(false)
  })

  it('treats equal setup and payoff chapters as a valid range', () => {
    expect(validateNarrativeThreadPlanForm({
      ...VALID_PLAN,
      targetStartChapter: 3,
      targetEndChapter: 3,
    }).valid).toBe(true)
    expect(validateNarrativeThreadPlanForm({
      ...VALID_PLAN,
      targetStartChapter: 1,
      targetEndChapter: 2,
    }).valid).toBe(true)
  })

  it('keeps the legacy predicate for non-finite chapter values without adding new constraints', () => {
    const nonFinite = validateNarrativeThreadPlanForm({
      ...VALID_PLAN,
      targetStartChapter: Number.NaN,
      targetEndChapter: Number.NaN,
    })
    expect(nonFinite.chapterRange).toBe(true)
    expect(nonFinite.valid).toBe(true)

    const emptyNumberInput = validateNarrativeThreadPlanForm({
      ...VALID_PLAN,
      targetStartChapter: parseNarrativeThreadChapterInput(''),
      targetEndChapter: 1,
    })
    expect(emptyNumberInput.chapterRange).toBe(true)
    expect(emptyNumberInput.valid).toBe(true)
  })
})
