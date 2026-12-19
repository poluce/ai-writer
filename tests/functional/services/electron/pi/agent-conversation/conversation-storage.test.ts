import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

import type { DurableConversationRecord } from '../../../../../../electron/pi/durable-conversation-store'
import type { ConversationIndexRepository } from '../../../../../../electron/pi/agent-conversation/durable-conversation-index'
import { DurableConversationStorage } from '../../../../../../electron/pi/agent-conversation/conversation-storage'

const roots: string[] = []

afterEach(() => {
  for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true })
})

function temporaryRoot(): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'vela-conversation-storage-'))
  roots.push(root)
  return root
}

function record(id: string, overrides: Partial<DurableConversationRecord> = {}): DurableConversationRecord {
  return {
    id,
    storageDir: id,
    createdAt: 1000,
    modifiedAt: 2000,
    ...overrides,
  }
}

type IndexStub = Pick<ConversationIndexRepository, 'readAll' | 'insertIfAbsent'>

function indexStub(overrides: Partial<IndexStub> = {}): IndexStub {
  return {
    readAll: async () => new Map<string, DurableConversationRecord>(),
    insertIfAbsent: async inserted => inserted,
    ...overrides,
  }
}

describe('DurableConversationStorage.ensurePresent', () => {
  it('recreates only missing storage directories and never overwrites existing content', async () => {
    const durableRoot = temporaryRoot()
    const storage = new DurableConversationStorage(durableRoot, indexStub())

    const existingDir = path.join(durableRoot, 'conv-existing')
    fs.mkdirSync(existingDir, { recursive: true })
    fs.writeFileSync(path.join(existingDir, 'marker.txt'), 'keep me', 'utf8')
    await storage.ensurePresent(record('conv-existing'), 'conv-existing')
    expect(fs.readFileSync(path.join(existingDir, 'marker.txt'), 'utf8')).toBe('keep me')
    expect(fs.existsSync(path.join(existingDir, 'main.jsonl'))).toBe(false)

    await storage.ensurePresent(record('conv-missing'), 'conv-missing')
    expect(fs.existsSync(path.join(durableRoot, 'conv-missing', 'main.jsonl'))).toBe(true)

    // 越界 storageDir 被忽略，不触碰 durableRoot 之外的目录。
    const outside = path.join(durableRoot, '..', 'vela-conversation-storage-outside')
    fs.rmSync(outside, { recursive: true, force: true })
    await storage.ensurePresent(record('escape', { storageDir: path.join('..', 'vela-conversation-storage-outside') }), 'escape')
    expect(fs.existsSync(outside)).toBe(false)
  })
})

describe('DurableConversationStorage.create', () => {
  it('clears orphan directories, initializes durable JSONL storage and commits the index record', async () => {
    const durableRoot = temporaryRoot()
    const inserted: DurableConversationRecord[] = []
    const storage = new DurableConversationStorage(durableRoot, indexStub({
      insertIfAbsent: async created => {
        inserted.push(created)
        return created
      },
    }))

    const orphanDir = path.join(durableRoot, 'conv-a')
    fs.mkdirSync(orphanDir, { recursive: true })
    fs.writeFileSync(path.join(orphanDir, 'stale.txt'), 'stale', 'utf8')

    const created = await storage.create('conv-a', [], {
      createdAt: 1000,
      modifiedAt: 2000,
      cwd: '/project',
      name: '会话',
      values: { vela: { 'session-config': { modelId: 'prof-x', thinkingLevel: 'high' } } },
    })

    const expected: DurableConversationRecord = {
      id: 'conv-a',
      storageDir: 'conv-a',
      createdAt: 1000,
      modifiedAt: 2000,
      cwd: '/project',
      name: '会话',
      values: { vela: { 'session-config': { modelId: 'prof-x', thinkingLevel: 'high' } } },
    }
    expect(created).toEqual(expected)
    expect(inserted).toEqual([expected])
    expect(fs.existsSync(path.join(orphanDir, 'stale.txt'))).toBe(false)
    expect(fs.existsSync(path.join(orphanDir, 'main.jsonl'))).toBe(true)
  })

  it('rolls back the new storage directory when the index write fails', async () => {
    const durableRoot = temporaryRoot()
    const storage = new DurableConversationStorage(durableRoot, indexStub({
      insertIfAbsent: async () => { throw new Error('index write failed') },
    }))

    await expect(storage.create('conv-a', [], { createdAt: 1, modifiedAt: 1 })).rejects.toThrow('index write failed')
    expect(fs.existsSync(path.join(durableRoot, 'conv-a'))).toBe(false)
  })

  it('discards its unowned directory and returns the winner when another instance already committed the id', async () => {
    const durableRoot = temporaryRoot()
    const winner = record('conv-a', { storageDir: 'winner-dir', createdAt: 5, modifiedAt: 9 })
    const storage = new DurableConversationStorage(durableRoot, indexStub({
      insertIfAbsent: async () => winner,
    }))

    await expect(storage.create('conv-a', [], { createdAt: 1, modifiedAt: 1 })).resolves.toBe(winner)
    expect(fs.existsSync(path.join(durableRoot, 'conv-a'))).toBe(false)
    expect(fs.existsSync(path.join(durableRoot, 'winner-dir'))).toBe(false)
  })
})

describe('DurableConversationStorage.remove', () => {
  it('removes the recorded storage directory and ignores missing or invalid directories', async () => {
    const durableRoot = temporaryRoot()
    const storage = new DurableConversationStorage(durableRoot, indexStub())
    const target = path.join(durableRoot, 'conv-a')
    fs.mkdirSync(target, { recursive: true })
    fs.writeFileSync(path.join(target, 'main.jsonl'), '{}', 'utf8')

    await storage.remove(record('conv-a'), 'conv-a')
    expect(fs.existsSync(target)).toBe(false)

    await expect(storage.remove(record('conv-a'), 'conv-a')).resolves.toBeUndefined()
    await expect(storage.remove(record('escape', { storageDir: path.join('..', 'outside') }), 'escape'))
      .resolves.toBeUndefined()
    expect(fs.existsSync(durableRoot)).toBe(true)
  })
})
