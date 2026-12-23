import { describe, expect, it } from 'vitest'

import {
  createDurableConversationRecord,
  type RecordCreationMetadata,
} from '../../../../../../electron/pi/agent-conversation/conversation-record'

describe('createDurableConversationRecord', () => {
  it('builds the canonical record shape and keeps only the provided optional fields', () => {
    const metadata: RecordCreationMetadata = { createdAt: 1000, modifiedAt: 2000, cwd: '/project' }
    const created = createDurableConversationRecord('conv-1', 'conv-1-dir', metadata)

    expect(created).toEqual({
      id: 'conv-1',
      storageDir: 'conv-1-dir',
      createdAt: 1000,
      modifiedAt: 2000,
      cwd: '/project',
    })
    expect(Object.keys(created)).toEqual(['id', 'storageDir', 'createdAt', 'modifiedAt', 'cwd'])
    expect('name' in created).toBe(false)
    expect('values' in created).toBe(false)
    expect(created).not.toBe(metadata)
  })

  it('never lets modifiedAt fall behind createdAt', () => {
    expect(createDurableConversationRecord('conv-1', 'dir', { createdAt: 5000, modifiedAt: 100 }).modifiedAt).toBe(5000)
    expect(createDurableConversationRecord('conv-1', 'dir', { createdAt: 5000, modifiedAt: 5000 }).modifiedAt).toBe(5000)
    expect(createDurableConversationRecord('conv-1', 'dir', { createdAt: 5000, modifiedAt: 9000 }).modifiedAt).toBe(9000)
  })

  it('carries name and values through with stable field order', () => {
    const values = { vela: { 'session-config': { modelId: 'prof-1', thinkingLevel: 'high' } } }
    const created = createDurableConversationRecord('conv-1', 'conv-1', {
      createdAt: 100,
      modifiedAt: 300,
      cwd: '/project',
      name: '会话',
      values,
    })

    expect(Object.keys(created)).toEqual([
      'id',
      'storageDir',
      'createdAt',
      'modifiedAt',
      'cwd',
      'name',
      'values',
    ])
    expect(created).toEqual({
      id: 'conv-1',
      storageDir: 'conv-1',
      createdAt: 100,
      modifiedAt: 300,
      cwd: '/project',
      name: '会话',
      values,
    })
    expect(created.values).toBe(values)
  })

  it('includes explicitly provided empty optional fields while omitting undefined ones', () => {
    const explicitEmpty = createDurableConversationRecord('conv-1', 'dir', {
      createdAt: 1,
      modifiedAt: 1,
      cwd: '',
      name: '',
      values: {},
    })
    expect(explicitEmpty).toEqual({
      id: 'conv-1',
      storageDir: 'dir',
      createdAt: 1,
      modifiedAt: 1,
      cwd: '',
      name: '',
      values: {},
    })

    const omitted = createDurableConversationRecord('conv-1', 'dir', {
      createdAt: 1,
      modifiedAt: 1,
      cwd: undefined,
      name: undefined,
      values: undefined,
    })
    expect(Object.keys(omitted)).toEqual(['id', 'storageDir', 'createdAt', 'modifiedAt'])
  })
})
