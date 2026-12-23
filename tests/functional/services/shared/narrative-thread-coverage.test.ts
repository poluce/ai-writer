import { describe, expect, it } from 'vitest'

import { countNarrativeThreadCoveredChapters } from '../../../../src/shared/narrative-thread'

describe('剧情线索覆盖章数', () => {
  it('把重叠的计划章节只算一次，并限制在全书计划章数内', () => {
    expect(countNarrativeThreadCoveredChapters([
      { targetStartChapter: 1, targetEndChapter: 2 },
      { targetStartChapter: 2, targetEndChapter: 3 },
      { targetStartChapter: 8, targetEndChapter: 9 },
    ], 4)).toBe(3)
  })

  it('没有线索或全书章数无效时覆盖章数为 0', () => {
    expect(countNarrativeThreadCoveredChapters([], 100)).toBe(0)
    expect(countNarrativeThreadCoveredChapters([
      { targetStartChapter: 1, targetEndChapter: 2 },
    ], 0)).toBe(0)
  })
})
