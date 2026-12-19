import { describe, expect, it } from 'vitest'

import {
  capacityDraftInvalid,
  formatCapacity,
  parseCapacity,
} from '../../../../../../src/components/settings/generation-model-form/capacity'

describe('capacity draft grammar', () => {
  it('parses decimal capacities with optional K/M suffixes and trims whitespace', () => {
    expect(parseCapacity('')).toBeUndefined()
    expect(parseCapacity('   ')).toBeUndefined()
    expect(parseCapacity('8192')).toBe(8192)
    expect(parseCapacity('256K')).toBe(256_000)
    expect(parseCapacity('2k')).toBe(2_000)
    expect(parseCapacity('1M')).toBe(1_000_000)
    expect(parseCapacity('1.5M')).toBe(1_500_000)
    expect(parseCapacity(' 64K ')).toBe(64_000)
    expect(parseCapacity('0')).toBe(0)
    expect(parseCapacity('1.2345K')).toBe(1234.5)
    expect(parseCapacity('0.000001K')).toBe(0.001)
  })

  it('returns NaN for malformed capacity strings', () => {
    for (const raw of ['64KB', 'abc', '1 G', '-1', '1e3', 'K', '1.2.3K', '1,000']) {
      expect(Number.isNaN(parseCapacity(raw)), raw).toBe(true)
    }
  })

  it('formats integer capacities back to DSH-style K/M text', () => {
    expect(formatCapacity(null)).toBe('')
    expect(formatCapacity(undefined)).toBe('')
    expect(formatCapacity(0)).toBe('0')
    expect(formatCapacity(-5)).toBe('-5')
    expect(formatCapacity(1234.5)).toBe('1234.5')
    expect(formatCapacity(1_000_000)).toBe('1M')
    expect(formatCapacity(2_000_000)).toBe('2M')
    expect(formatCapacity(500_000)).toBe('500K')
    expect(formatCapacity(1_500_000)).toBe('1500K')
    expect(formatCapacity(1500)).toBe('1500')
    expect(formatCapacity(1024)).toBe('1024')
  })

  it('flags only non-empty drafts that are not positive integers', () => {
    expect(capacityDraftInvalid(undefined)).toBe(false)
    expect(capacityDraftInvalid('')).toBe(false)
    expect(capacityDraftInvalid('   ')).toBe(false)
    expect(capacityDraftInvalid('256K')).toBe(false)
    expect(capacityDraftInvalid('1M')).toBe(false)
    expect(capacityDraftInvalid('8192')).toBe(false)
    expect(capacityDraftInvalid('1.5K')).toBe(false)
    expect(capacityDraftInvalid('64KB')).toBe(true)
    expect(capacityDraftInvalid('0')).toBe(true)
    expect(capacityDraftInvalid('-5')).toBe(true)
    expect(capacityDraftInvalid('1.5')).toBe(true)
    expect(capacityDraftInvalid('abc')).toBe(true)
  })
})
