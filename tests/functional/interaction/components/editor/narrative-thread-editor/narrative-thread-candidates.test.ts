import { describe, expect, it } from 'vitest'

import {
  bindEventCandidate,
  withoutCandidate,
  type BoundEventCandidate,
} from '../../../../../../src/components/editor/narrative-thread-editor/narrative-thread-candidates'

describe('narrative thread candidate helpers', () => {
  it('binds a proposed event candidate to the frozen plan and finalized draft', () => {
    const candidate = {
      type: 'planted' as const,
      evidence: '门上出现刻痕。',
      reason: '定稿正文已出现约定的视觉线索。',
    }

    const bound = bindEventCandidate(candidate, { planId: 4, draftId: 7, chapterNumber: 1 })

    expect(bound).toEqual({
      type: 'planted',
      evidence: '门上出现刻痕。',
      reason: '定稿正文已出现约定的视觉线索。',
      planId: 4,
      draftId: 7,
      chapterNumber: 1,
    })
    expect(bound).not.toBe(candidate)
    expect(candidate).not.toHaveProperty('planId')
    expect(candidate).not.toHaveProperty('draftId')
    expect(candidate).not.toHaveProperty('chapterNumber')
  })

  it('does not share binding objects between candidates bound to different plans', () => {
    const candidate = { type: 'progressing' as const, evidence: '证据', reason: '理由' }
    const first = bindEventCandidate(candidate, { planId: 1, draftId: 7, chapterNumber: 1 })
    const second = bindEventCandidate(candidate, { planId: 2, draftId: 9, chapterNumber: 3 })

    expect(first).toMatchObject({ planId: 1, draftId: 7, chapterNumber: 1 })
    expect(second).toMatchObject({ planId: 2, draftId: 9, chapterNumber: 3 })
    expect(first).not.toBe(second)
  })

  it('removes only the rejected candidate by reference identity', () => {
    const first: BoundEventCandidate = {
      type: 'planted', evidence: '证据一', reason: '理由一', planId: 1, draftId: 7, chapterNumber: 1,
    }
    const second: BoundEventCandidate = {
      type: 'resolved', evidence: '证据二', reason: '理由二', planId: 1, draftId: 7, chapterNumber: 1,
    }
    const structurallyEqualCopy: BoundEventCandidate = { ...first }

    const afterReject = withoutCandidate([first, second, structurallyEqualCopy], first)

    expect(afterReject).toEqual([second, structurallyEqualCopy])
    expect(afterReject).not.toContain(first)
    expect(afterReject).toHaveLength(2)
    expect(afterReject[1]).not.toBe(first)
    expect(afterReject[1]).toEqual(first)
  })

  it('leaves untouched lists and candidates without matching entries intact', () => {
    const candidates = [{ title: '一' }, { title: '二' }]
    const result = withoutCandidate(candidates, { title: '一' })

    expect(result).toEqual(candidates)
    expect(result).not.toBe(candidates)
    expect(result[0]).toBe(candidates[0])
    expect(withoutCandidate(candidates, candidates[1])).toEqual([candidates[0]])
    expect(withoutCandidate([], candidates[0])).toEqual([])
  })
})
