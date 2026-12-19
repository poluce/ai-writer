import { describe, expect, it } from 'vitest'

import {
  findActiveTab,
  resolveAdjacentTabId,
  resolveFallbackActiveTabId,
} from '../../../../../../src/components/panels/editor-area/editor-tab-selection'
import type { EditorTab } from '../../../../../../src/shared/contracts/editor-tab'

function tab(id: string, overrides: Partial<EditorTab> = {}): EditorTab {
  return { id, name: `Tab ${id}`, type: 'outline', ...overrides }
}

const tabs = [tab('a'), tab('b'), tab('c')]

describe('findActiveTab', () => {
  it('returns the matching tab object and undefined when the id is empty or stale', () => {
    expect(findActiveTab(tabs, 'b')).toBe(tabs[1])
    expect(findActiveTab(tabs, null)).toBeUndefined()
    expect(findActiveTab(tabs, 'missing')).toBeUndefined()
    expect(findActiveTab([], 'a')).toBeUndefined()
  })
})

describe('resolveFallbackActiveTabId', () => {
  it('returns null when there are no tabs or the active id is already valid', () => {
    expect(resolveFallbackActiveTabId([], null)).toBeNull()
    expect(resolveFallbackActiveTabId([], 'stale')).toBeNull()
    expect(resolveFallbackActiveTabId(tabs, 'a')).toBeNull()
    expect(resolveFallbackActiveTabId(tabs, 'c')).toBeNull()
  })

  it('returns the first tab id when the active id is null or no longer exists', () => {
    expect(resolveFallbackActiveTabId(tabs, null)).toBe('a')
    expect(resolveFallbackActiveTabId(tabs, 'removed')).toBe('a')
    expect(resolveFallbackActiveTabId([tab('only')], 'removed')).toBe('only')
    expect(tabs.map(item => item.id)).toEqual(['a', 'b', 'c'])
  })
})

describe('resolveAdjacentTabId', () => {
  it('returns null when there are no tabs', () => {
    expect(resolveAdjacentTabId([], 'a', 'left')).toBeNull()
    expect(resolveAdjacentTabId([], null, 'right')).toBeNull()
  })

  it('cycles left and right through the open tabs in order', () => {
    expect(resolveAdjacentTabId(tabs, 'b', 'left')).toBe('a')
    expect(resolveAdjacentTabId(tabs, 'b', 'right')).toBe('c')
    expect(resolveAdjacentTabId(tabs, 'a', 'left')).toBe('c')
    expect(resolveAdjacentTabId(tabs, 'a', 'right')).toBe('b')
    expect(resolveAdjacentTabId(tabs, 'c', 'left')).toBe('b')
    expect(resolveAdjacentTabId(tabs, 'c', 'right')).toBe('a')
  })

  it('lands on the last tab for left and the first tab for right when the active id is null or stale', () => {
    for (const activeTabId of [null, 'removed']) {
      expect(resolveAdjacentTabId(tabs, activeTabId, 'left')).toBe('c')
      expect(resolveAdjacentTabId(tabs, activeTabId, 'right')).toBe('a')
    }
  })

  it('keeps a single tab selected in both directions and still visits pinned tabs', () => {
    const only = [tab('only')]
    expect(resolveAdjacentTabId(only, 'only', 'left')).toBe('only')
    expect(resolveAdjacentTabId(only, 'only', 'right')).toBe('only')

    const pinned = [tab('a', { pinned: true }), tab('b', { pinned: true }), tab('c')]
    expect(resolveAdjacentTabId(pinned, 'a', 'right')).toBe('b')
    expect(resolveAdjacentTabId(pinned, 'b', 'right')).toBe('c')
    expect(resolveAdjacentTabId(pinned, 'c', 'left')).toBe('b')
    expect(pinned.map(item => item.id)).toEqual(['a', 'b', 'c'])
  })
})
