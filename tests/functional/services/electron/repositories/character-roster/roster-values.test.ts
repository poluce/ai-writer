import { describe, expect, it } from 'vitest'

import {
  compareRosterText,
  hasManualValue,
  isObject,
  requiredText,
  requiredTextOrFiniteNumber,
} from '../../../../../../electron/repositories/character-roster/roster-values'

describe('character roster value helpers', () => {
  it('recognizes only plain non-array objects', () => {
    expect(isObject({})).toBe(true)
    expect(isObject({ nested: 1 })).toBe(true)
    expect(isObject(null)).toBe(false)
    expect(isObject(undefined)).toBe(false)
    expect(isObject([])).toBe(false)
    expect(isObject('text')).toBe(false)
    expect(isObject(1)).toBe(false)
  })

  it('requires trimmed text and reports the field label', () => {
    expect(requiredText('  林舟  ', '角色名')).toBe('林舟')
    expect(requiredText('', '角色名')).toBe('')
    for (const invalid of [undefined, null, 7, true, {}, []]) {
      expect(() => requiredText(invalid, '角色名')).toThrow('角色名必须是文本')
    }
  })

  it('only widens the numeric scalar normalizer to finite numbers', () => {
    expect(requiredTextOrFiniteNumber(18, '年龄')).toBe('18')
    expect(requiredTextOrFiniteNumber(-2.5, '年龄')).toBe('-2.5')
    expect(requiredTextOrFiniteNumber(' 二十六岁 ', '年龄')).toBe('二十六岁')
    for (const invalid of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, true, null, undefined]) {
      expect(() => requiredTextOrFiniteNumber(invalid, '年龄')).toThrow('年龄必须是文本')
    }
  })

  it('orders text deterministically by code unit without numeric coercion', () => {
    expect(compareRosterText('A', 'B')).toBe(-1)
    expect(compareRosterText('B', 'A')).toBe(1)
    expect(compareRosterText('same', 'same')).toBe(0)
    expect(compareRosterText('10', '2')).toBe(-1)
    expect([...['b', 'a', 'B', 'A']].sort(compareRosterText)).toEqual(['A', 'B', 'a', 'b'])
  })

  it('treats only non-blank text and non-zero finite numbers as manual values', () => {
    expect(hasManualValue('作者手写')).toBe(true)
    expect(hasManualValue('  ')).toBe(false)
    expect(hasManualValue('')).toBe(false)
    expect(hasManualValue(3)).toBe(true)
    expect(hasManualValue(-1)).toBe(true)
    expect(hasManualValue(0)).toBe(false)
    expect(hasManualValue(Number.NaN)).toBe(false)
    expect(hasManualValue(Number.POSITIVE_INFINITY)).toBe(false)
    expect(hasManualValue(null)).toBe(false)
    expect(hasManualValue(undefined)).toBe(false)
    expect(hasManualValue(false)).toBe(false)
    expect(hasManualValue(true)).toBe(true)
    expect(hasManualValue([])).toBe(true)
    expect(hasManualValue({})).toBe(true)
  })
})
