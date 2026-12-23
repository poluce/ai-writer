import { describe, expect, it } from 'vitest'

import {
  CHARACTER_ACTIONS,
  isManageCharactersWrite,
  rawManageCharactersAction,
  resolveManageCharactersAction,
} from '../../../../../../../electron/pi/tools/manage-characters/actions.ts'

describe('manage_characters action lexicon', () => {
  it('keeps the canonical action vocabulary and order', () => {
    expect(CHARACTER_ACTIONS).toEqual([
      'read',
      'track_appearances',
      'read_knowledge',
      'update_knowledge',
      'create',
      'batch_create',
      'update',
      'rename',
      'update_relationship',
      'delete',
      'repair',
    ])
  })

  it.each([
    [undefined, 'read', 'read'],
    ['read', 'read', 'read'],
    ['track_appearances', 'track_appearances', 'track_appearances'],
    ['read_knowledge', 'read_knowledge', 'read_knowledge'],
    ['update_knowledge', 'update_knowledge', 'update_knowledge'],
    ['create', 'create', 'create'],
    ['batch_create', 'batch_create', 'batch_create'],
    ['update', 'update', 'update'],
    ['rename', 'rename', 'rename'],
    ['update_relationship', 'update_relationship', 'update_relationship'],
    ['delete', 'delete', 'delete'],
    ['  CREATE  ', 'create', 'create'],
    ['Update', 'update', 'update'],
  ] as const)('normalizes %j to %s and resolves to %s', (action, normalized, resolved) => {
    const params = action === undefined ? {} : { action }
    expect(rawManageCharactersAction(params)).toBe(normalized)
    expect(resolveManageCharactersAction(params)).toBe(resolved)
  })

  it.each([
    ['读取', 'read', false],
    ['查看', 'read', false],
    ['list', 'read', false],
    ['列表', 'read', false],
    ['出场追踪', 'track_appearances', false],
    ['出场', 'track_appearances', false],
    ['改名', 'rename', true],
    ['关系维护', 'update_relationship', true],
    ['批量创建', 'batch_create', true],
    ['创建', 'create', true],
    ['新建', 'create', true],
    ['删除', 'delete', true],
    ['修改', 'update', true],
    ['更新', 'update', true],
  ] as const)('maps legacy alias %s to %s', (action, resolved, isWrite) => {
    const params = { action }
    expect(resolveManageCharactersAction(params)).toBe(resolved)
    expect(isManageCharactersWrite(params)).toBe(isWrite)
  })

  it('treats every canonical write action as a write and reads/tracking as non-writes', () => {
    for (const action of ['create', 'batch_create', 'update', 'rename', 'update_relationship', 'delete', 'update_knowledge', 'repair']) {
      expect(isManageCharactersWrite({ action })).toBe(true)
      expect(resolveManageCharactersAction({ action })).toBe(action)
    }
    for (const action of ['read', 'list', '读取', '查看', '列表', 'track_appearances', '出场追踪', '出场', 'read_knowledge', '知情查询']) {
      expect(isManageCharactersWrite({ action })).toBe(false)
    }
  })

  it('keeps the unknown-action fallback quirk: executes as read but is classified as a write', () => {
    const params = { action: 'archive' }
    expect(resolveManageCharactersAction(params)).toBe('read')
    expect(isManageCharactersWrite(params)).toBe(true)
    expect(isManageCharactersWrite({ action: '   ' })).toBe(true)
    expect(resolveManageCharactersAction({ action: '   ' })).toBe('read')
    expect(isManageCharactersWrite({ action: 0 })).toBe(false)
    expect(resolveManageCharactersAction({ action: 0 })).toBe('read')
    expect(rawManageCharactersAction({ action: 123 })).toBe('123')
    expect(isManageCharactersWrite({ action: 123 })).toBe(true)
    expect(resolveManageCharactersAction({ action: 123 })).toBe('read')
  })
})
