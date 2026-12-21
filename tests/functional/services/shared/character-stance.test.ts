import { describe, expect, it } from 'vitest'

import {
  defaultCharacterStance,
  getCharacterStanceLabels,
  isOpposedToProtagonist,
  normalizeCharacterStance,
} from '../../../../src/shared/character-stance'

describe('角色立场相对主角，而不是道德正邪', () => {
  it('旧卡缺少立场时，只有对立定位默认站在主角对面', () => {
    expect(defaultCharacterStance('protagonist')).toBe('aligned')
    expect(defaultCharacterStance('supporting')).toBe('aligned')
    expect(defaultCharacterStance('minor')).toBe('aligned')
    expect(defaultCharacterStance('antagonist')).toBe('opposed')
    expect(normalizeCharacterStance(undefined, 'antagonist')).toBe('opposed')
    expect(normalizeCharacterStance(undefined, 'supporting')).toBe('aligned')
  })

  it('配角和龙套可以单独标成与主角对立', () => {
    expect(normalizeCharacterStance('对立', 'supporting')).toBe('opposed')
    expect(normalizeCharacterStance('opposed', 'minor')).toBe('opposed')
    expect(isOpposedToProtagonist('supporting', 'opposed')).toBe(true)
    expect(isOpposedToProtagonist('minor', 'aligned')).toBe(false)
  })

  it('主角固定同侧，对立定位固定对立', () => {
    expect(normalizeCharacterStance('opposed', 'protagonist')).toBe('aligned')
    expect(normalizeCharacterStance('aligned', 'antagonist')).toBe('opposed')
    expect(getCharacterStanceLabels('同侧', 'supporting')).toEqual({
      zhCN: '同侧',
      enUS: 'Same side',
    })
  })
})
