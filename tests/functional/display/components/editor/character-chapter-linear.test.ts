import { describe, expect, it } from 'vitest'

import {
  buildCharacterChapterLinearModel,
  splitLinearCastByStance,
} from '../../../../../src/components/editor/character-chapter-linear'

const people = [
  { name: '顾晨', role: 'protagonist' as const, stance: 'aligned' as const },
  { name: '唐晓峰', role: 'supporting' as const, stance: 'aligned' as const },
  { name: '徐立伟', role: 'antagonist' as const, stance: 'opposed' as const },
  { name: '陈工', role: 'minor' as const, stance: 'aligned' as const },
]

describe('人物线性图按章节节点和线段展示出场角色', () => {
  it('两章之间的线段展示前一章出场人物，并在末尾补一个尚未写入的下一章节点', () => {
    const model = buildCharacterChapterLinearModel(people, [
      { chapterNumber: 1, finalized: false, blueprintCharacters: ['顾晨', '陈工'] },
      { chapterNumber: 2, finalized: false, blueprintCharacters: ['顾晨', '唐晓峰'] },
    ])

    expect(model.nodes).toEqual([1, 2, 3])
    expect(model.segments[0]?.cast.map(person => person.name)).toEqual(['顾晨', '陈工'])
    expect(model.segments[1]?.cast.map(person => person.name)).toEqual(['顾晨', '唐晓峰'])
    expect(model.unappeared.map(person => person.name)).toEqual(['徐立伟'])
  })

  it('已定稿章节优先按定稿正文里出现的角色名单统计出场', () => {
    const model = buildCharacterChapterLinearModel(people, [
      {
        chapterNumber: 1,
        finalized: true,
        blueprintCharacters: ['顾晨', '陈工'],
        finalizedContent: '顾晨在实验室遇见徐立伟。',
      },
    ])

    expect(model.segments[0]?.source).toBe('finalized')
    expect(model.segments[0]?.cast.map(person => person.name)).toEqual(['顾晨', '徐立伟'])
  })

  it('对立角色分到左侧，同侧的主角配角和龙套分到右侧', () => {
    const sides = splitLinearCastByStance([
      { name: '顾晨', role: 'protagonist', stance: 'aligned' },
      { name: '高远', role: 'supporting', stance: 'opposed' },
      { name: '徐立伟', role: 'antagonist', stance: 'opposed' },
      { name: '陈工', role: 'minor', stance: 'aligned' },
    ])

    expect(sides.opposed.map(person => person.name)).toEqual(['高远', '徐立伟'])
    expect(sides.aligned.map(person => person.name)).toEqual(['顾晨', '陈工'])
  })
})
