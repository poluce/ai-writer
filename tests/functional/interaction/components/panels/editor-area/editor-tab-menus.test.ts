import { describe, expect, it } from 'vitest'

import {
  buildMoreMenuModel,
  buildTabContextMenuModel,
  type EditorMenuActionItem,
  type EditorMenuEntry,
  type EditorMenuTabItem,
} from '../../../../../../src/components/panels/editor-area/editor-tab-menus'
import type { EditorTab } from '../../../../../../src/shared/contracts/editor-tab'

const zh = (zhText: string) => zhText
const en = (_zhText: string, enText: string) => enText

const tabs: EditorTab[] = [
  { id: 'pinned', name: '设定', type: 'config', pinned: true },
  { id: 'a', name: '第一章', type: 'outline' },
  { id: 'b', name: '第二章', type: 'outline', dirty: true },
  { id: 'c', name: '第三章', type: 'outline' },
]

function action(model: EditorMenuEntry[], key: string): EditorMenuActionItem {
  const entry = model.find(item => item.key === key)
  expect(entry?.type, `expected action entry ${key}`).toBe('action')
  return entry as EditorMenuActionItem
}

function dividerKeys(model: EditorMenuEntry[]): string[] {
  return model.filter(entry => entry.type === 'divider').map(entry => entry.key)
}

function gotoEntries(model: EditorMenuEntry[]): EditorMenuTabItem[] {
  return model.filter((entry): entry is EditorMenuTabItem => entry.type === 'tab')
}

describe('buildTabContextMenuModel', () => {
  it('exposes close actions in the original order with intent targets and pins', () => {
    const model = buildTabContextMenuModel(tabs, 'b', zh)
    expect(model.map(entry => entry.key)).toEqual(['close', 'close-others', 'close-right', 'div1', 'close-all'])
    expect(dividerKeys(model)).toEqual(['div1'])

    expect(action(model, 'close')).toEqual({
      type: 'action',
      key: 'close',
      label: '关闭',
      shortcut: '⌘W',
      disabled: false,
      intent: { kind: 'close-tab', tabId: 'b' },
    })
    expect(action(model, 'close-others')).toEqual({
      type: 'action',
      key: 'close-others',
      label: '关闭其他',
      disabled: false,
      intent: { kind: 'batch-close', tabIds: ['a', 'c'] },
    })
    expect(action(model, 'close-right')).toEqual({
      type: 'action',
      key: 'close-right',
      label: '关闭右侧所有',
      disabled: false,
      intent: { kind: 'batch-close', tabIds: ['c'] },
    })
    expect(action(model, 'close-all')).toEqual({
      type: 'action',
      key: 'close-all',
      label: '关闭所有',
      danger: true,
      intent: { kind: 'batch-close', tabIds: ['a', 'b', 'c'] },
    })
  })

  it('disables target-dependent actions for a pinned tab while other batch targets stay available', () => {
    const pinnedModel = buildTabContextMenuModel(tabs, 'pinned', zh)
    expect(action(pinnedModel, 'close').disabled).toBe(true)
    expect(action(pinnedModel, 'close-others').disabled).toBe(true)
    expect(action(pinnedModel, 'close-right').disabled).toBe(false)
    expect(action(pinnedModel, 'close-right').intent).toEqual({ kind: 'batch-close', tabIds: ['a', 'b', 'c'] })
    expect(action(pinnedModel, 'close-all').disabled).toBeUndefined()
    expect(action(pinnedModel, 'close-all').intent).toEqual({ kind: 'batch-close', tabIds: ['a', 'b', 'c'] })
  })

  it('disables close-right for the last tab and close-others for a single tab', () => {
    const lastModel = buildTabContextMenuModel(tabs, 'c', zh)
    expect(action(lastModel, 'close-right').disabled).toBe(true)
    expect(action(lastModel, 'close-right').intent).toEqual({ kind: 'batch-close', tabIds: [] })
    expect(action(lastModel, 'close-others').intent).toEqual({ kind: 'batch-close', tabIds: ['a', 'b'] })
    expect(action(lastModel, 'close').disabled).toBe(false)

    const single = buildTabContextMenuModel([tabs[1]], 'a', zh)
    expect(action(single, 'close').disabled).toBe(false)
    expect(action(single, 'close-others').disabled).toBe(true)
    expect(action(single, 'close-right').disabled).toBe(true)
    expect(action(single, 'close-all').intent).toEqual({ kind: 'batch-close', tabIds: ['a'] })

    const singlePinned = buildTabContextMenuModel([tabs[0]], 'pinned', zh)
    expect(action(singlePinned, 'close').disabled).toBe(true)
    expect(action(singlePinned, 'close-others').disabled).toBe(true)
    expect(action(singlePinned, 'close-right').disabled).toBe(true)
    expect(action(singlePinned, 'close-all').intent).toEqual({ kind: 'batch-close', tabIds: [] })
  })

  it('keeps the legacy fallback for a tab id that is no longer in the list', () => {
    const stale = buildTabContextMenuModel(tabs, 'removed', zh)
    expect(action(stale, 'close').disabled).toBe(false)
    expect(action(stale, 'close-others').disabled).toBe(false)
    expect(action(stale, 'close-others').intent).toEqual({ kind: 'batch-close', tabIds: ['a', 'b', 'c'] })
    expect(action(stale, 'close-right').disabled).toBe(false)
    expect(action(stale, 'close-right').intent).toEqual({ kind: 'batch-close', tabIds: ['a', 'b', 'c'] })
  })

  it('localizes labels through the injected text function', () => {
    const model = buildTabContextMenuModel(tabs, 'b', en)
    expect(model.map(entry => entry.type === 'action' ? entry.label : entry.type)).toEqual([
      'Close',
      'Close others',
      'Close all to the right',
      'divider',
      'Close all',
    ])
    expect(action(model, 'close').shortcut).toBe('⌘W')
  })
})

describe('buildMoreMenuModel', () => {
  it('builds close actions followed by the open-editor list for the active tab', () => {
    const model = buildMoreMenuModel(tabs, 'b', zh)
    expect(model.map(entry => entry.key)).toEqual([
      'close-current',
      'close-others',
      'close-right',
      'div-close',
      'close-all',
      'div-list',
      'goto-pinned',
      'goto-a',
      'goto-b',
      'goto-c',
    ])
    expect(dividerKeys(model)).toEqual(['div-close', 'div-list'])

    expect(action(model, 'close-current')).toEqual({
      type: 'action',
      key: 'close-current',
      label: '关闭',
      shortcut: '⌘W',
      disabled: false,
      intent: { kind: 'close-tab', tabId: 'b' },
    })
    expect(action(model, 'close-others')).toEqual({
      type: 'action',
      key: 'close-others',
      label: '关闭其他',
      disabled: false,
      intent: { kind: 'batch-close', tabIds: ['a', 'c'] },
    })
    expect(action(model, 'close-right')).toEqual({
      type: 'action',
      key: 'close-right',
      label: '关闭右侧所有',
      disabled: false,
      intent: { kind: 'batch-close', tabIds: ['c'] },
    })
    expect(action(model, 'close-all')).toEqual({
      type: 'action',
      key: 'close-all',
      label: '关闭所有',
      danger: true,
      intent: { kind: 'batch-close', tabIds: ['a', 'b', 'c'] },
    })

    expect(gotoEntries(model)).toEqual([
      { type: 'tab', key: 'goto-pinned', label: '设定', tabId: 'pinned', active: false },
      { type: 'tab', key: 'goto-a', label: '第一章', tabId: 'a', active: false },
      { type: 'tab', key: 'goto-b', label: '第二章', tabId: 'b', active: true },
      { type: 'tab', key: 'goto-c', label: '第三章', tabId: 'c', active: false },
    ])
  })

  it('keeps close-current disabled for a pinned active tab but still offers closing the other tabs', () => {
    const pinnedModel = buildMoreMenuModel(tabs, 'pinned', zh)
    expect(action(pinnedModel, 'close-current').disabled).toBe(true)
    expect(action(pinnedModel, 'close-current').intent).toEqual({ kind: 'close-tab', tabId: 'pinned' })
    expect(action(pinnedModel, 'close-others').disabled).toBe(false)
    expect(action(pinnedModel, 'close-others').intent).toEqual({ kind: 'batch-close', tabIds: ['a', 'b', 'c'] })
    expect(action(pinnedModel, 'close-right').disabled).toBe(false)
    expect(action(pinnedModel, 'close-right').intent).toEqual({ kind: 'batch-close', tabIds: ['a', 'b', 'c'] })
    expect(gotoEntries(pinnedModel).filter(entry => entry.active).map(entry => entry.tabId)).toEqual(['pinned'])
  })

  it('derives close-right and close-others from the active tab position', () => {
    const first = buildMoreMenuModel(tabs, 'a', zh)
    expect(action(first, 'close-others').intent).toEqual({ kind: 'batch-close', tabIds: ['b', 'c'] })
    expect(action(first, 'close-right').intent).toEqual({ kind: 'batch-close', tabIds: ['b', 'c'] })
    expect(action(first, 'close-current').disabled).toBe(false)

    const last = buildMoreMenuModel(tabs, 'c', zh)
    expect(action(last, 'close-others').intent).toEqual({ kind: 'batch-close', tabIds: ['a', 'b'] })
    expect(action(last, 'close-right').disabled).toBe(true)
    expect(action(last, 'close-right').intent).toEqual({ kind: 'batch-close', tabIds: [] })
  })

  it('handles no active tab and a stale active id while preserving the legacy action rules', () => {
    const noActive = buildMoreMenuModel(tabs, null, zh)
    expect(action(noActive, 'close-current')).toMatchObject({
      disabled: true,
      intent: { kind: 'close-tab', tabId: null },
    })
    expect(action(noActive, 'close-others')).toMatchObject({
      disabled: true,
      intent: { kind: 'batch-close', tabIds: ['a', 'b', 'c'] },
    })
    expect(action(noActive, 'close-right')).toMatchObject({
      disabled: true,
      intent: { kind: 'batch-close', tabIds: ['a', 'b', 'c'] },
    })
    expect(action(noActive, 'close-all').intent).toEqual({ kind: 'batch-close', tabIds: ['a', 'b', 'c'] })
    expect(gotoEntries(noActive).every(entry => !entry.active)).toBe(true)

    const stale = buildMoreMenuModel(tabs, 'removed', zh)
    expect(action(stale, 'close-current')).toMatchObject({
      disabled: false,
      intent: { kind: 'close-tab', tabId: 'removed' },
    })
    expect(action(stale, 'close-others')).toMatchObject({
      disabled: false,
      intent: { kind: 'batch-close', tabIds: ['a', 'b', 'c'] },
    })
    expect(action(stale, 'close-right')).toMatchObject({
      disabled: false,
      intent: { kind: 'batch-close', tabIds: ['a', 'b', 'c'] },
    })
    expect(gotoEntries(stale).every(entry => !entry.active)).toBe(true)
  })

  it('omits the open-editor list when there are no tabs and disables multi-tab actions', () => {
    const empty = buildMoreMenuModel([], null, zh)
    expect(empty.map(entry => entry.key)).toEqual([
      'close-current',
      'close-others',
      'close-right',
      'div-close',
      'close-all',
    ])
    expect(gotoEntries(empty)).toEqual([])
    expect(action(empty, 'close-current').disabled).toBe(true)
    expect(action(empty, 'close-others').disabled).toBe(true)
    expect(action(empty, 'close-right').disabled).toBe(true)
    expect(action(empty, 'close-all').intent).toEqual({ kind: 'batch-close', tabIds: [] })
  })

  it('disables close-others and close-right for a single active tab and localizes labels', () => {
    const single = buildMoreMenuModel([tabs[1]], 'a', en)
    expect(single.map(entry => entry.type === 'divider' ? 'divider' : entry.label)).toEqual([
      'Close',
      'Close others',
      'Close all to the right',
      'divider',
      'Close all',
      'divider',
      '第一章',
    ])
    expect(action(single, 'close-others').disabled).toBe(true)
    expect(action(single, 'close-right').disabled).toBe(true)
    expect(action(single, 'close-current').disabled).toBe(false)
    expect(gotoEntries(single)).toEqual([
      { type: 'tab', key: 'goto-a', label: '第一章', tabId: 'a', active: true },
    ])
  })
})
