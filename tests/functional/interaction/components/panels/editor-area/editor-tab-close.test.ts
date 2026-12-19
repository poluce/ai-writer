import { describe, expect, it } from 'vitest'

import {
  batchCloseConfirmDescription,
  resolveBatchCloseDecision,
  resolveTabCloseDecision,
} from '../../../../../../src/components/panels/editor-area/editor-tab-close'
import type { EditorTab } from '../../../../../../src/shared/contracts/editor-tab'

function tab(id: string, overrides: Partial<EditorTab> = {}): EditorTab {
  return { id, name: id, type: 'outline', ...overrides }
}

const zh = (zhText: string) => zhText
const en = (_zhText: string, enText: string) => enText

describe('resolveTabCloseDecision', () => {
  it('ignores missing and pinned tabs regardless of dirty state', () => {
    expect(resolveTabCloseDecision(undefined)).toEqual({ kind: 'ignore' })
    expect(resolveTabCloseDecision(tab('pinned-clean', { pinned: true }))).toEqual({ kind: 'ignore' })
    expect(resolveTabCloseDecision(tab('pinned-dirty', { pinned: true, dirty: true })))
      .toEqual({ kind: 'ignore' })
  })

  it('closes clean tabs directly and asks for confirmation for dirty tabs', () => {
    expect(resolveTabCloseDecision(tab('clean'))).toEqual({ kind: 'close', tabId: 'clean' })
    expect(resolveTabCloseDecision(tab('explicitly-clean', { dirty: false })))
      .toEqual({ kind: 'close', tabId: 'explicitly-clean' })
    expect(resolveTabCloseDecision(tab('dirty', { dirty: true })))
      .toEqual({ kind: 'confirm', tabId: 'dirty' })
  })
})

describe('resolveBatchCloseDecision', () => {
  const tabs = [
    tab('a'),
    tab('b', { dirty: true }),
    tab('c'),
    tab('pinned', { pinned: true }),
    tab('pinned-dirty', { pinned: true, dirty: true }),
    tab('e', { dirty: true }),
  ]

  it('does nothing when no requested id maps to a closable tab', () => {
    expect(resolveBatchCloseDecision(tabs, [])).toEqual({ kind: 'none' })
    expect(resolveBatchCloseDecision(tabs, ['missing', 'another-missing'])).toEqual({ kind: 'none' })
    expect(resolveBatchCloseDecision(tabs, ['pinned', 'pinned-dirty'])).toEqual({ kind: 'none' })
    expect(resolveBatchCloseDecision(tabs, ['pinned', 'missing'])).toEqual({ kind: 'none' })
  })

  it('closes only clean closable ids directly, preserving request order and dropping pinned/unknown ids', () => {
    expect(resolveBatchCloseDecision(tabs, ['c', 'pinned', 'missing', 'a']))
      .toEqual({ kind: 'close', tabIds: ['c', 'a'] })
    expect(resolveBatchCloseDecision([tab('a'), tab('b', { dirty: false })], ['a', 'b']))
      .toEqual({ kind: 'close', tabIds: ['a', 'b'] })
  })

  it('confirms with every closable id when any of them is dirty, listing dirty ids separately', () => {
    expect(resolveBatchCloseDecision(tabs, ['c', 'b', 'pinned-dirty', 'missing', 'a']))
      .toEqual({ kind: 'confirm', tabIds: ['c', 'b', 'a'], dirtyTabIds: ['b'] })
    expect(resolveBatchCloseDecision(tabs, ['b', 'e']))
      .toEqual({ kind: 'confirm', tabIds: ['b', 'e'], dirtyTabIds: ['b', 'e'] })
  })
})

describe('batchCloseConfirmDescription', () => {
  const tabs = [
    tab('clean'),
    tab('dirty-1', { dirty: true }),
    tab('dirty-2', { dirty: true }),
    tab('pinned-dirty', { pinned: true, dirty: true }),
  ]

  it('counts unsaved changes among the pending ids and renders both locales', () => {
    const ids = ['clean', 'dirty-1', 'dirty-2']
    expect(batchCloseConfirmDescription(ids, tabs, zh))
      .toBe('即将关闭 3 个文件，其中 2 个有未保存的修改。是否放弃修改并全部关闭？')
    expect(batchCloseConfirmDescription(ids, tabs, en))
      .toBe('Close 3 files? 2 have unsaved changes that will be discarded.')

    expect(batchCloseConfirmDescription(['clean', 'dirty-1'], tabs, zh))
      .toBe('即将关闭 2 个文件，其中 1 个有未保存的修改。是否放弃修改并全部关闭？')
    expect(batchCloseConfirmDescription(['clean', 'dirty-1'], tabs, en))
      .toBe('Close 2 files? 1 have unsaved changes that will be discarded.')
  })

  it('supports clean-only, empty, and unknown-id input with the original total counts', () => {
    expect(batchCloseConfirmDescription(['clean'], tabs, zh)).toBe('即将关闭 1 个文件。')
    expect(batchCloseConfirmDescription(['clean'], tabs, en)).toBe('Close 1 files.')
    expect(batchCloseConfirmDescription(null, tabs, zh)).toBe('即将关闭 0 个文件。')
    expect(batchCloseConfirmDescription([], tabs, en)).toBe('Close 0 files.')
    // 总数按待关闭 id 计算；未知 id 计入总数但不会被当作 dirty。
    expect(batchCloseConfirmDescription(['dirty-1', 'missing'], tabs, zh))
      .toBe('即将关闭 2 个文件，其中 1 个有未保存的修改。是否放弃修改并全部关闭？')
    // 固定 Tab 若出现在待关闭列表里，其 dirty 仍按原逻辑计入文案。
    expect(batchCloseConfirmDescription(['pinned-dirty'], tabs, zh))
      .toBe('即将关闭 1 个文件，其中 1 个有未保存的修改。是否放弃修改并全部关闭？')
  })
})
