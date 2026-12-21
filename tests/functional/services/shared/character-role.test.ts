import { describe, expect, it } from 'vitest'

import {
  CHARACTER_ROLES,
  getCharacterRoleLabels,
  normalizeCharacterRole,
} from '../../../../src/shared/character-role'

describe('character role domain', () => {
  it('preserves every canonical character role', () => {
    expect(normalizeCharacterRole('protagonist')).toBe('protagonist')
    expect(normalizeCharacterRole('antagonist')).toBe('antagonist')
    expect(normalizeCharacterRole('supporting')).toBe('supporting')
    expect(normalizeCharacterRole('minor')).toBe('minor')
  })

  it('defaults a missing role to supporting', () => {
    expect(normalizeCharacterRole(undefined)).toBe('supporting')
  })

  it('defaults an unknown role to supporting', () => {
    expect(normalizeCharacterRole('legacy-custom-role')).toBe('supporting')
  })

  it('maps the documented legacy aliases already accepted by character generation', () => {
    expect(normalizeCharacterRole('主角')).toBe('protagonist')
    expect(normalizeCharacterRole('villain')).toBe('antagonist')
    expect(normalizeCharacterRole('重要配角')).toBe('supporting')
    expect(normalizeCharacterRole('次要角色')).toBe('minor')
  })

  it('从同一个共享入口提供标准键名和与语言无关的标签', () => {
    expect(CHARACTER_ROLES).toEqual([
      'protagonist',
      'antagonist',
      'supporting',
      'minor',
    ])
    expect(getCharacterRoleLabels('protagonist')).toEqual({
      zhCN: '主角',
      enUS: 'Protagonist',
    })
    expect(getCharacterRoleLabels('antagonist')).toEqual({
      zhCN: '对立',
      enUS: 'Opposed',
    })
    expect(getCharacterRoleLabels('legacy-custom-role')).toEqual({
      zhCN: '配角',
      enUS: 'Supporting character',
    })
  })
})
