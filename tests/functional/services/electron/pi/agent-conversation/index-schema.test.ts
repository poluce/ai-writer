import os from 'node:os'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

import {
  DURABLE_INDEX_VERSION,
  type DurableConversationRecord,
  type DurableConversationValues,
} from '../../../../../../electron/pi/durable-conversation-store'
import {
  formatConversationIndexFile,
  parseConversationIndex,
  parseConversationIndexRecord,
  serializeConversationIndexRecord,
  type DurableConversationIndexFile,
} from '../../../../../../electron/pi/agent-conversation/index-schema'

const durableRoot = path.resolve(os.tmpdir(), 'vela-index-schema-root')

function record(overrides: Partial<DurableConversationRecord> = {}): DurableConversationRecord {
  return {
    id: 'conv-a',
    storageDir: 'conv-a',
    createdAt: 1_700_000_000_000,
    modifiedAt: 1_700_000_100_000,
    ...overrides,
  }
}

describe('parseConversationIndex', () => {
  it('parses an object-keyed or array-form index into a record map and drops invalid entries', () => {
    const raw = {
      version: DURABLE_INDEX_VERSION,
      conversations: {
        'conv-a': {
          id: 'conv-a',
          storageDir: 'conv-a',
          createdAt: 100,
          modifiedAt: 50,
          cwd: '/project',
          name: '会话 A',
          values: {
            vela: { 'session-config': { modelId: 'prof-1', thinkingLevel: 'high' } },
            'pi.lane.config': { main: { thinkingLevel: 'low' } },
          },
          legacySources: ['/legacy/a.jsonl', '', 7, '/legacy/b.jsonl'],
          unknownField: 'ignored',
        },
        'conv-b-deep': {
          id: 'conv-b-deep',
          storageDir: path.join(durableRoot, 'conv-b-deep'),
          createdAt: 200,
          cwd: '',
        },
        broken: { id: 'missing-storage', createdAt: 300 },
        escape: { id: 'escape', storageDir: '../outside', createdAt: 400 },
        'not-a-record': 'nope',
      },
    }

    const parsed = parseConversationIndex(raw, durableRoot)
    expect([...parsed.keys()].sort()).toEqual(['conv-a', 'conv-b-deep'])

    const a = parsed.get('conv-a')!
    expect(a).toEqual({
      id: 'conv-a',
      storageDir: 'conv-a',
      createdAt: 100,
      modifiedAt: 100,
      cwd: '/project',
      name: '会话 A',
      values: {
        vela: { 'session-config': { modelId: 'prof-1', thinkingLevel: 'high' } },
        'pi.lane.config': { main: { thinkingLevel: 'low' } },
      },
      legacySources: ['/legacy/a.jsonl', '/legacy/b.jsonl'],
    })
    expect(a.cwd).toBe('/project')

    const b = parsed.get('conv-b-deep')!
    expect(b).toEqual({
      id: 'conv-b-deep',
      storageDir: path.join(durableRoot, 'conv-b-deep'),
      createdAt: 200,
      modifiedAt: 200,
    })
    expect(b.cwd).toBeUndefined()
  })

  it('accepts the legacy array form and keys the map by each record id', () => {
    const parsed = parseConversationIndex({
      version: DURABLE_INDEX_VERSION,
      conversations: [
        { id: 'one', storageDir: 'one', createdAt: 1 },
        { id: 'two', storageDir: 'two', createdAt: 2, modifiedAt: 9, name: '' },
      ],
    }, durableRoot)

    expect([...parsed.keys()]).toEqual(['one', 'two'])
    expect(parsed.get('two')).toMatchObject({ id: 'two', modifiedAt: 9, name: '' })
  })

  it('preserves own keys such as __proto__ inside values buckets without prototype pollution', () => {
    const raw = JSON.parse(
      '{"version":1,"conversations":{"conv-a":{"id":"conv-a","storageDir":"conv-a","createdAt":1,'
      + '"values":{"vela":{"__proto__":{"polluted":true},"session-config":{"modelId":"prof-1"}}}}}}',
    ) as unknown
    const parsed = parseConversationIndex(raw, durableRoot)
    const bucket = parsed.get('conv-a')!.values!.vela
    expect(Object.prototype.hasOwnProperty.call(bucket, '__proto__')).toBe(true)
    expect(bucket['__proto__']).toEqual({ polluted: true })
    expect(bucket['session-config']).toEqual({ modelId: 'prof-1' })
    expect(Object.getPrototypeOf(bucket)).toBe(Object.prototype)
    expect(({} as Record<string, unknown>).polluted).toBeUndefined()
  })

  it('throws fixed errors for unsupported versions and invalid index shapes', () => {
    expect(() => parseConversationIndex(null, durableRoot)).toThrow('Unsupported durable conversation index version')
    expect(() => parseConversationIndex([], durableRoot)).toThrow('Unsupported durable conversation index version')
    expect(() => parseConversationIndex({ version: 2, conversations: {} }, durableRoot))
      .toThrow('Unsupported durable conversation index version')
    expect(() => parseConversationIndex({ version: DURABLE_INDEX_VERSION }, durableRoot))
      .toThrow('Invalid durable conversation index')
    expect(() => parseConversationIndex({ version: DURABLE_INDEX_VERSION, conversations: 'nope' }, durableRoot))
      .toThrow('Invalid durable conversation index')
    expect(() => parseConversationIndex({ version: DURABLE_INDEX_VERSION, conversations: null }, durableRoot))
      .toThrow('Invalid durable conversation index')
    // 空数组/空对象是合法空索引。
    expect(parseConversationIndex({ version: DURABLE_INDEX_VERSION, conversations: [] }, durableRoot).size).toBe(0)
    expect(parseConversationIndex({ version: DURABLE_INDEX_VERSION, conversations: {} }, durableRoot).size).toBe(0)
  })
})

describe('parseConversationIndexRecord', () => {
  it('validates identity, storage containment and timestamps', () => {
    expect(parseConversationIndexRecord({ storageDir: 'a', createdAt: 1 }, durableRoot)).toBeUndefined()
    expect(parseConversationIndexRecord({ id: '', storageDir: 'a', createdAt: 1 }, durableRoot)).toBeUndefined()
    expect(parseConversationIndexRecord({ id: 'a', createdAt: 1 }, durableRoot)).toBeUndefined()
    expect(parseConversationIndexRecord({ id: 'a', storageDir: 'a' }, durableRoot)).toBeUndefined()
    expect(parseConversationIndexRecord({ id: 'a', storageDir: 'a', createdAt: Number.NaN }, durableRoot)).toBeUndefined()
    expect(parseConversationIndexRecord({ id: 'a', storageDir: 'a', createdAt: Infinity }, durableRoot)).toBeUndefined()
    expect(parseConversationIndexRecord({ id: 'a', storageDir: path.join('..', 'escape'), createdAt: 1 }, durableRoot)).toBeUndefined()
    expect(parseConversationIndexRecord({ id: 'a', storageDir: 'a', createdAt: 1, modifiedAt: 5 }, durableRoot))
      .toEqual({ id: 'a', storageDir: 'a', createdAt: 1, modifiedAt: 5 })
  })

  it('ignores malformed optional fields but keeps valid strings, values and sources', () => {
    const parsed = parseConversationIndexRecord({
      id: 'conv-a',
      storageDir: 'conv-a',
      createdAt: 10,
      modifiedAt: Number.NaN,
      cwd: 42,
      name: 42,
      values: { vela: { 'session-config': { modelId: 'x' } }, broken: 'nope', alsoBroken: null },
      legacySources: 'not-an-array',
    }, durableRoot)
    expect(parsed).toEqual({
      id: 'conv-a',
      storageDir: 'conv-a',
      createdAt: 10,
      modifiedAt: 10,
      values: { vela: { 'session-config': { modelId: 'x' } } },
    })

    const noValues = parseConversationIndexRecord({
      id: 'conv-b',
      storageDir: 'conv-b',
      createdAt: 10,
      values: { onlyBroken: [] },
      legacySources: [null, 3],
    }, durableRoot)
    expect(noValues).toEqual({ id: 'conv-b', storageDir: 'conv-b', createdAt: 10, modifiedAt: 10 })
    expect(noValues?.values).toBeUndefined()
    expect(noValues?.legacySources).toBeUndefined()
  })

  it('rejects missing or empty cwd but keeps empty string names', () => {
    const parsed = parseConversationIndexRecord({
      id: 'conv-c',
      storageDir: 'conv-c',
      createdAt: 10,
      cwd: '',
      name: '',
    }, durableRoot)
    expect(parsed).toEqual({ id: 'conv-c', storageDir: 'conv-c', createdAt: 10, modifiedAt: 10, name: '' })
    expect(parsed?.cwd).toBeUndefined()
  })
})

describe('serializeConversationIndexRecord', () => {
  it('emits only canonical fields in a stable order and omits empty optional containers', () => {
    const full = serializeConversationIndexRecord(record({
      cwd: '/project',
      name: '标题',
      values: { vela: { 'session-config': { modelId: 'prof-1' } } },
      legacySources: ['/legacy/a.jsonl'],
    }))
    expect(Object.keys(full)).toEqual(['id', 'storageDir', 'createdAt', 'modifiedAt', 'cwd', 'name', 'values', 'legacySources'])

    const minimal = serializeConversationIndexRecord(record({
      cwd: undefined,
      name: undefined,
      values: {} as DurableConversationValues,
      legacySources: [],
    }))
    expect(minimal).toEqual({
      id: 'conv-a',
      storageDir: 'conv-a',
      createdAt: 1_700_000_000_000,
      modifiedAt: 1_700_000_100_000,
    })
    expect(Object.keys(minimal)).toEqual(['id', 'storageDir', 'createdAt', 'modifiedAt'])

    const sparse = serializeConversationIndexRecord(record({ cwd: '', name: '', values: { vela: {} } }))
    expect(Object.keys(sparse)).toEqual(['id', 'storageDir', 'createdAt', 'modifiedAt', 'cwd', 'name', 'values'])
  })
})

describe('formatConversationIndexFile', () => {
  it('sorts records by id, serializes a deterministic pretty JSON document and builds the saved snapshot', () => {
    const unsorted = [
      record({
        id: 'conv-b',
        storageDir: 'conv-b',
        values: {},
        legacySources: [],
      }),
      record({
        id: 'conv-a',
        storageDir: 'conv-a',
        cwd: '/project',
        name: '会话 A',
        values: { vela: { 'session-config': { modelId: 'prof-1' } } },
        legacySources: ['/legacy/a.jsonl'],
      }),
    ]

    const formatted = formatConversationIndexFile(unsorted)
    const expectedFile: DurableConversationIndexFile = {
      version: DURABLE_INDEX_VERSION,
      conversations: {
        'conv-a': {
          id: 'conv-a',
          storageDir: 'conv-a',
          createdAt: 1_700_000_000_000,
          modifiedAt: 1_700_000_100_000,
          cwd: '/project',
          name: '会话 A',
          values: { vela: { 'session-config': { modelId: 'prof-1' } } },
          legacySources: ['/legacy/a.jsonl'],
        },
        'conv-b': {
          id: 'conv-b',
          storageDir: 'conv-b',
          createdAt: 1_700_000_000_000,
          modifiedAt: 1_700_000_100_000,
        },
      },
    }

    expect(formatted.file).toEqual(expectedFile)
    expect(Object.keys(formatted.file.conversations)).toEqual(['conv-a', 'conv-b'])
    expect(formatted.text).toBe(`${JSON.stringify(expectedFile, null, 2)}\n`)
    expect(formatted.text.endsWith('\n')).toBe(true)
    expect([...formatted.saved.keys()]).toEqual(['conv-a', 'conv-b'])
    // saved 保存的是规范化后的记录，空 values/legacySources 不会留在快照里。
    expect(formatted.saved.get('conv-b')).toEqual(expectedFile.conversations['conv-b'])
    // 输入不被修改，且序列化结果与入参对象解耦。
    expect(unsorted[0].values).toEqual({})
    expect(formatted.saved.get('conv-a')).not.toBe(unsorted[1])
  })

  it('accepts any iterable (including Map values) and handles an empty index', () => {
    const map = new Map<string, DurableConversationRecord>([
      ['conv-2', record({ id: 'conv-2', storageDir: 'conv-2' })],
      ['conv-1', record({ id: 'conv-1', storageDir: 'conv-1' })],
    ])
    expect([...formatConversationIndexFile(map.values()).saved.keys()]).toEqual(['conv-1', 'conv-2'])

    const empty = formatConversationIndexFile([])
    expect(empty.text).toBe(`${JSON.stringify({ version: DURABLE_INDEX_VERSION, conversations: {} }, null, 2)}\n`)
    expect(empty.saved.size).toBe(0)
  })
})
