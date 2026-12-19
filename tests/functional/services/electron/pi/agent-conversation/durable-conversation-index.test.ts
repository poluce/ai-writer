import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  DURABLE_INDEX_FILE,
  DURABLE_INDEX_VERSION,
  type DurableConversationRecord,
} from '../../../../../../electron/pi/durable-conversation-store'
import { ConversationIndexRepository } from '../../../../../../electron/pi/agent-conversation/durable-conversation-index'

const roots: string[] = []

afterEach(() => {
  vi.restoreAllMocks()
  for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true })
})

function temporaryRoot(): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'vela-index-repo-'))
  roots.push(root)
  return root
}

function record(id: string, overrides: Partial<DurableConversationRecord> = {}): DurableConversationRecord {
  return {
    id,
    storageDir: id,
    createdAt: 1_700_000_000_000,
    modifiedAt: 1_700_000_100_000,
    ...overrides,
  }
}

function makeRepository(root: string, options: { isClosed?: () => boolean } = {}) {
  return new ConversationIndexRepository({
    durableRoot: root,
    indexFile: path.join(root, DURABLE_INDEX_FILE),
    ...options,
  })
}

function tempFiles(root: string): string[] {
  return fs.readdirSync(root).filter(name => name.endsWith('.tmp'))
}

describe('ConversationIndexRepository', () => {
  it('treats a missing index as empty without creating files or directories', async () => {
    const root = temporaryRoot()
    const indexFile = path.join(root, DURABLE_INDEX_FILE)
    const repository = makeRepository(root)

    expect(await repository.readAll()).toEqual(new Map())
    expect(await repository.read('missing')).toBeUndefined()
    expect(fs.existsSync(indexFile)).toBe(false)
    expect(fs.readdirSync(root)).toEqual([])
  })

  it('atomically inserts records sorted by id, retains normalized snapshot data and does not overwrite existing ids', async () => {
    const root = temporaryRoot()
    const indexFile = path.join(root, DURABLE_INDEX_FILE)
    const repository = makeRepository(root)

    const second = record('conv-b', { cwd: '/project', values: {}, legacySources: [] })
    const first = record('conv-a', {
      name: '会话 A',
      values: { vela: { 'session-config': { modelId: 'prof-1', thinkingLevel: 'high' } } },
      legacySources: ['/legacy/a.jsonl'],
    })

    const savedSecond = await repository.insertIfAbsent(second)
    // 与旧 insertRecordIfAbsent 一致：返回写入后的规范化快照（空 values/legacySources 被省略）。
    expect(savedSecond).toEqual({
      id: 'conv-b',
      storageDir: 'conv-b',
      createdAt: 1_700_000_000_000,
      modifiedAt: 1_700_000_100_000,
      cwd: '/project',
    })
    expect(await repository.insertIfAbsent(first)).toEqual(first)

    const file = JSON.parse(fs.readFileSync(indexFile, 'utf8')) as {
      version: number
      conversations: Record<string, DurableConversationRecord>
    }
    expect(file.version).toBe(DURABLE_INDEX_VERSION)
    expect(Object.keys(file.conversations)).toEqual(['conv-a', 'conv-b'])
    expect(file.conversations['conv-a']).toEqual(first)
    expect(file.conversations['conv-b']).toEqual(savedSecond)
    expect(fs.readFileSync(indexFile, 'utf8')).toBe(`${JSON.stringify(file, null, 2)}\n`)
    expect(tempFiles(root)).toEqual([])

    // 同 id 已存在时保留先写入者，不覆盖也不改写磁盘。
    const before = fs.readFileSync(indexFile, 'utf8')
    const duplicate = await repository.insertIfAbsent(record('conv-a', { name: '不应覆盖' }))
    expect(duplicate).toEqual(first)
    expect(fs.readFileSync(indexFile, 'utf8')).toBe(before)

    expect(await repository.read('conv-a')).toEqual(first)
    expect(await repository.read('conv-b')).toEqual(savedSecond)
    expect([...(await repository.readAll()).keys()]).toEqual(['conv-a', 'conv-b'])
  })

  it('updates and removes records under the same lock and skips disk writes when nothing changes', async () => {
    const root = temporaryRoot()
    const indexFile = path.join(root, DURABLE_INDEX_FILE)
    const repository = makeRepository(root)
    await repository.insertIfAbsent(record('conv-a', { name: '旧名' }))
    await repository.insertIfAbsent(record('conv-b'))

    const updated = await repository.update('conv-a', current => ({
      ...current,
      name: '新名',
      modifiedAt: current.modifiedAt + 50,
    }))
    expect(updated).toMatchObject({ id: 'conv-a', name: '新名', modifiedAt: 1_700_000_100_050 })
    const afterUpdate = fs.readFileSync(indexFile, 'utf8')
    expect(JSON.parse(afterUpdate).conversations['conv-a'].name).toBe('新名')

    // change 返回 undefined：返回当前记录且不改写磁盘。
    expect(await repository.update('conv-a', () => undefined)).toEqual(updated)
    expect(fs.readFileSync(indexFile, 'utf8')).toBe(afterUpdate)
    // 未知 id：返回 undefined，不影响索引。
    expect(await repository.update('missing', current => ({ ...current, name: 'x' }))).toBeUndefined()
    expect(fs.readFileSync(indexFile, 'utf8')).toBe(afterUpdate)

    await repository.removeIfPresent('conv-a')
    expect(await repository.read('conv-a')).toBeUndefined()
    expect(Object.keys(JSON.parse(fs.readFileSync(indexFile, 'utf8')).conversations)).toEqual(['conv-b'])
    const afterRemove = fs.readFileSync(indexFile, 'utf8')
    // 移除不存在的记录不写盘。
    await repository.removeIfPresent('conv-a')
    expect(fs.readFileSync(indexFile, 'utf8')).toBe(afterRemove)

    repository.reset()
    expect(await repository.read('conv-b')).toMatchObject({ id: 'conv-b', storageDir: 'conv-b' })
  })

  it('respects isClosed for reads and updates while readAll still reflects the index file', async () => {
    const root = temporaryRoot()
    let closed = false
    const repository = makeRepository(root, { isClosed: () => closed })
    await repository.insertIfAbsent(record('conv-a', { name: '关闭前' }))

    closed = true
    expect(await repository.read('conv-a')).toBeUndefined()
    expect(await repository.update('conv-a', current => ({ ...current, name: '关闭后' }))).toBeUndefined()
    expect(JSON.parse(fs.readFileSync(path.join(root, DURABLE_INDEX_FILE), 'utf8')).conversations['conv-a'].name)
      .toBe('关闭前')
    expect((await repository.readAll()).get('conv-a')?.name).toBe('关闭前')
  })

  it('serializes concurrent inserts and updates without losing records', async () => {
    const root = temporaryRoot()
    const repository = makeRepository(root)

    await Promise.all([
      repository.insertIfAbsent(record('conv-c')),
      repository.insertIfAbsent(record('conv-a')),
      repository.insertIfAbsent(record('conv-b')),
    ])
    expect([...(await repository.readAll()).keys()].sort()).toEqual(['conv-a', 'conv-b', 'conv-c'])

    const updates = Array.from({ length: 5 }, (_, index) => repository.update('conv-a', current => ({
      ...current,
      name: `step-${index}`,
      modifiedAt: current.modifiedAt + 1,
    })))
    const results = await Promise.all(updates)
    expect(results.map(item => item?.name)).toEqual(['step-0', 'step-1', 'step-2', 'step-3', 'step-4'])
    const final = await repository.read('conv-a')
    expect(final).toMatchObject({ name: 'step-4', modifiedAt: 1_700_000_100_005 })

    const file = JSON.parse(fs.readFileSync(path.join(root, DURABLE_INDEX_FILE), 'utf8'))
    expect(Object.keys(file.conversations)).toEqual(['conv-a', 'conv-b', 'conv-c'])
    expect(file.conversations['conv-a'].name).toBe('step-4')
    expect(tempFiles(root)).toEqual([])
  })

  it('backs up a corrupt index and recovers with an empty snapshot on the next write', async () => {
    const root = temporaryRoot()
    const indexFile = path.join(root, DURABLE_INDEX_FILE)
    fs.writeFileSync(indexFile, '{"version":1,"conversations":{', 'utf8')
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const repository = makeRepository(root)

    expect(await repository.readAll()).toEqual(new Map())
    expect(fs.existsSync(indexFile)).toBe(false)
    const backups = fs.readdirSync(root).filter(name => name.startsWith('index.corrupt-') && name.endsWith('.json'))
    expect(backups).toHaveLength(1)
    expect(fs.readFileSync(path.join(root, backups[0]), 'utf8')).toBe('{"version":1,"conversations":{')
    expect(errorSpy).toHaveBeenCalled()

    await repository.insertIfAbsent(record('conv-a'))
    const recovered = JSON.parse(fs.readFileSync(indexFile, 'utf8'))
    expect(recovered.version).toBe(DURABLE_INDEX_VERSION)
    expect(Object.keys(recovered.conversations)).toEqual(['conv-a'])
  })

  it('backs up an unsupported-version index instead of trusting its records', async () => {
    const root = temporaryRoot()
    const indexFile = path.join(root, DURABLE_INDEX_FILE)
    fs.writeFileSync(indexFile, JSON.stringify({
      version: DURABLE_INDEX_VERSION + 1,
      conversations: { 'conv-a': record('conv-a') },
    }), 'utf8')
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const repository = makeRepository(root)

    expect(await repository.readAll()).toEqual(new Map())
    expect(fs.existsSync(indexFile)).toBe(false)
    expect(fs.readdirSync(root).some(name => name.startsWith('index.corrupt-'))).toBe(true)
  })
})
