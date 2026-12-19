import { describe, expect, it, vi } from 'vitest'

import {
  assertRelationshipClosure,
  mapManualRelationshipTargets,
  mergeCurrentStateManualWins,
  mergeDerivedCurrentState,
  mergeExistingEntryManualWins,
  mergeGeneratedEntriesWithExisting,
  mergeIncrementalEntries,
  resolveManualEntries,
  type IncrementalFinalizationGuards,
} from '../../../../../../electron/repositories/character-roster/roster-merge'
import type { CharacterRosterEntry } from '../../../../../../src/shared/character-roster'
import { commitRequest, entry, finalizedSource, state } from './roster-fixtures'

function unusedGuards(): IncrementalFinalizationGuards & {
  assertCurrentFinalizedSource: ReturnType<typeof vi.fn>
  hasFinalizedDraft: ReturnType<typeof vi.fn>
} {
  return {
    assertCurrentFinalizedSource: vi.fn(() => {
      throw new Error('blueprint sync must not require finalized evidence')
    }),
    hasFinalizedDraft: vi.fn(() => {
      throw new Error('blueprint sync must not inspect finalized drafts')
    }),
  }
}

describe('character roster merge policies', () => {
  it('fills only non-manual current-state fields from generated state', () => {
    expect(mergeCurrentStateManualWins(undefined, undefined)).toBeUndefined()

    const generated = state({
      location: '码头',
      powerLevel: '炼气',
      mentalState: '警觉',
      recentEvents: '发现线索',
      updatedAtChapter: 5,
    })
    const existing = state({
      location: '作者山庄',
      physicalState: '轻伤',
      keyItems: '旧剑',
      updatedAtChapter: 3,
      provenance: { location: { kind: 'author', chapterNumber: 2 } },
    })
    const merged = mergeCurrentStateManualWins(existing, generated)

    expect(merged).toEqual({
      location: '作者山庄',
      powerLevel: '炼气',
      physicalState: '轻伤',
      mentalState: '警觉',
      keyItems: '旧剑',
      recentEvents: '发现线索',
      updatedAtChapter: 3,
      provenance: { location: { kind: 'author', chapterNumber: 2 } },
    })
    expect(merged).not.toBe(existing)
    expect(existing).toMatchObject({ powerLevel: '', updatedAtChapter: 3 })
    expect(generated).toMatchObject({ location: '码头', updatedAtChapter: 5 })
    expect(mergeCurrentStateManualWins(existing, undefined)).toEqual(existing)
    expect(mergeCurrentStateManualWins(undefined, generated)).toEqual(generated)

    const blank = state({ location: '  ', updatedAtChapter: 0 })
    const withProvenance = state({
      location: '码头',
      updatedAtChapter: 4,
      provenance: { location: { kind: 'author', chapterNumber: 4 } },
    })
    expect(mergeCurrentStateManualWins(blank, withProvenance)).toMatchObject({
      location: '码头',
      updatedAtChapter: 4,
      provenance: { location: { kind: 'author', chapterNumber: 4 } },
    })
  })

  it('merges generated entry fields into only the empty manual slots', () => {
    const existing = entry(' 林舟 ', {
      role: 'supporting',
      gender: '女',
      age: '',
      appearance: '作者手写的旧斗篷',
      personality: '',
      background: '',
      abilities: '',
      motivation: '',
      arc: '',
      notes: '作者已确认，不应覆盖',
      relationships: [],
      legacyRelationshipNotes: '作者手工填写的旧关系备注，不得被生成 JSON 覆盖',
      currentState: state({ location: '作者山庄', powerLevel: '', updatedAtChapter: 1 }),
    })
    const generated = entry(' 林舟 ', {
      role: 'antagonist',
      gender: '男',
      age: '三十岁',
      appearance: '模型试图覆盖的银色斗篷',
      personality: '热烈',
      background: '航海经历',
      abilities: '航海术',
      motivation: '复仇',
      arc: '坠落',
      notes: '模型备注',
      relationships: [{ target: '苏绾', relation: '师徒' }],
      legacyRelationshipNotes: '生成备注不应进入手工卡',
      currentState: state({
        location: '模型港口',
        powerLevel: '炼气',
        updatedAtChapter: 2,
        provenance: { location: { kind: 'derived', source: finalizedSource(2, 2) } },
      }),
    })

    const merged = mergeExistingEntryManualWins(existing, generated)

    expect(merged).toMatchObject({
      name: '林舟',
      role: 'supporting',
      gender: '女',
      age: '三十岁',
      appearance: '作者手写的旧斗篷',
      personality: '热烈',
      background: '航海经历',
      abilities: '航海术',
      motivation: '复仇',
      arc: '坠落',
      notes: '作者已确认，不应覆盖',
      relationships: [],
      legacyRelationshipNotes: '作者手工填写的旧关系备注，不得被生成 JSON 覆盖',
      currentState: {
        location: '作者山庄',
        powerLevel: '炼气',
        updatedAtChapter: 1,
      },
    })
    expect(merged.currentState?.provenance).toEqual({
      location: { kind: 'derived', source: finalizedSource(2, 2) },
    })
    expect(existing.name).toBe(' 林舟 ')
    expect(existing.relationships).toEqual([])
    expect(existing.currentState).toMatchObject({ location: '作者山庄', powerLevel: '' })

    const emptyStructured = entry('林舟', {
      relationships: [],
      legacyRelationshipNotes: '   ',
    })
    const generatedRelations = entry('林舟', {
      relationships: [{ target: '苏绾', relation: '师徒' }],
    })
    expect(mergeExistingEntryManualWins(emptyStructured, generatedRelations).relationships)
      .toEqual([{ target: '苏绾', relation: '师徒' }])

    const withStructured = entry('林舟', {
      relationships: [{ target: '苏绾', relation: '旧识' }],
    })
    const generatedOther = entry('林舟', {
      relationships: [{ target: '顾临', relation: '敌对' }],
    })
    expect(mergeExistingEntryManualWins(withStructured, generatedOther).relationships)
      .toEqual([{ target: '苏绾', relation: '旧识' }])
  })

  it('validates relationship closure for sealed rosters', () => {
    expect(() => assertRelationshipClosure([
      entry('Alice', { relationships: [{ target: 'Bob', relation: '同伴' }] }),
      entry('Bob', { relationships: [{ target: ' alice ', relation: '同伴' }] }),
    ])).not.toThrow()

    expect(() => assertRelationshipClosure([entry('Alice'), entry(' ALICE ')]))
      .toThrow(/已有角色身份不安全/)
    expect(() => assertRelationshipClosure([entry('  ')]))
      .toThrow(/已有角色身份不安全/)
    expect(() => assertRelationshipClosure([
      entry('Alice', { relationships: [{ target: 'Missing', relation: '同伴' }] }),
    ])).toThrow(/已有角色关系不完整/)
    expect(() => assertRelationshipClosure([
      entry('Alice', { relationships: [{ target: 'Bob', relation: '  ' }] }),
      entry('Bob'),
    ])).toThrow(/已有角色关系不完整/)
    expect(() => assertRelationshipClosure([
      entry('Alice', { relationships: [{ target: ' ALICE ', relation: '镜像' }] }),
    ])).toThrow(/已有角色关系不完整/)
    expect(() => assertRelationshipClosure([
      entry('Alice', {
        relationships: [
          { target: 'Bob', relation: '同伴' },
          { target: 'Bob', relation: '同伴' },
        ],
      }),
      entry('Bob'),
    ])).toThrow(/已有角色关系存在重复/)
  })

  it('merges generated candidates around existing manual facts and validates the combined closure', () => {
    const existing = [
      entry(' 林舟 ', {
        role: 'supporting',
        appearance: '作者手写的旧斗篷',
        background: '',
        abilities: '',
        motivation: '',
        arc: '',
        notes: '作者已确认，不应覆盖',
        relationships: [{ target: '苏绾', relation: '旧识' }],
      }),
      entry('苏绾', {
        notes: '仅存在于旧名单，必须原样保留',
        relationships: [{ target: '林舟', relation: '旧识' }],
      }),
    ]
    const generated = [
      entry(' 林舟 ', {
        role: 'protagonist',
        appearance: '模型试图覆盖的银色斗篷',
        background: '铁砧镇学徒',
        abilities: '锻造',
        motivation: '守住家人',
        arc: '从学徒成长为守护者',
        notes: '模型备注',
        relationships: [{ target: '苏绾', relation: '师徒' }],
      }),
      entry('顾临', {
        role: 'antagonist',
        relationships: [{ target: '林舟', relation: '敌对' }],
      }),
    ]

    const merged = mergeGeneratedEntriesWithExisting(generated, existing)

    expect(merged).toHaveLength(3)
    expect(merged.map(item => item.name)).toEqual(['林舟', '苏绾', '顾临'])
    expect(merged[0]).toMatchObject({
      name: '林舟',
      role: 'supporting',
      appearance: '作者手写的旧斗篷',
      background: '铁砧镇学徒',
      abilities: '锻造',
      motivation: '守住家人',
      arc: '从学徒成长为守护者',
      notes: '作者已确认，不应覆盖',
      relationships: [{ target: '苏绾', relation: '旧识' }],
    })
    expect(merged[1]).toEqual(existing[1])
    expect(merged[2]).toEqual(generated[1])
    expect(existing[0]?.relationships).toEqual([{ target: '苏绾', relation: '旧识' }])

    expect(() => mergeGeneratedEntriesWithExisting(
      [entry('顾临', { relationships: [{ target: '不存在', relation: '敌对' }] })],
      existing,
    )).toThrow(/已有角色关系不完整/)
    expect(() => mergeGeneratedEntriesWithExisting([], [
      entry('林舟', { relationships: [{ target: '不存在', relation: '旧识' }] }),
    ])).toThrow(/已有角色关系不完整/)
  })

  it('applies derived chapter-state patches without overwriting author, legacy or unknown values', () => {
    const source = finalizedSource(2, 2)
    const previousSource = finalizedSource(1, 1)
    const existing = state({
      location: '作者山庄',
      powerLevel: '炼气',
      physicalState: '',
      mentalState: '警觉',
      keyItems: '',
      recentEvents: '',
      updatedAtChapter: 1,
      provenance: {
        location: { kind: 'author', chapterNumber: 1 },
        powerLevel: { kind: 'derived', source: previousSource },
        physicalState: { kind: 'legacy' },
        mentalState: { kind: 'author', chapterNumber: 1 },
      },
    })
    const candidate = state({
      location: '模型码头',
      powerLevel: '筑基',
      physicalState: '重伤',
      mentalState: '',
      keyItems: '新剑',
      recentEvents: '发现线索',
      updatedAtChapter: 2,
      provenance: {
        location: { kind: 'derived', source },
        powerLevel: { kind: 'derived', source },
        physicalState: { kind: 'derived', source },
        keyItems: { kind: 'author', chapterNumber: 2 },
        recentEvents: { kind: 'derived', source },
      },
    })

    const merged = mergeDerivedCurrentState(existing, candidate, source)

    expect(merged).toEqual({
      location: '作者山庄',
      powerLevel: '筑基',
      physicalState: '',
      mentalState: '警觉',
      keyItems: '',
      recentEvents: '发现线索',
      updatedAtChapter: 2,
      provenance: {
        location: { kind: 'author', chapterNumber: 1 },
        powerLevel: { kind: 'derived', source },
        physicalState: { kind: 'legacy' },
        mentalState: { kind: 'author', chapterNumber: 1 },
        recentEvents: { kind: 'derived', source },
      },
    })
    expect(existing).toMatchObject({ powerLevel: '炼气', updatedAtChapter: 1 })
    expect(existing.provenance?.powerLevel).toEqual({ kind: 'derived', source: previousSource })

    const unchanged = mergeDerivedCurrentState(existing, state({
      location: '模型码头',
      updatedAtChapter: 2,
      provenance: { location: { kind: 'author', chapterNumber: 2 } },
    }), source)
    expect(unchanged).toBe(existing)

    expect(mergeDerivedCurrentState(undefined, state({
      location: '码头',
      keyItems: '新剑',
      updatedAtChapter: 9,
      provenance: {
        location: { kind: 'derived', source },
        keyItems: { kind: 'author', chapterNumber: 2 },
      },
    }), source)).toEqual({
      location: '码头',
      powerLevel: '',
      physicalState: '',
      mentalState: '',
      keyItems: '',
      recentEvents: '',
      updatedAtChapter: source.chapterNumber,
      provenance: { location: { kind: 'derived', source } },
    })
    expect(mergeDerivedCurrentState(undefined, state({
      provenance: { location: { kind: 'author', chapterNumber: 2 } },
    }), source)).toBeUndefined()

    const cleared = mergeDerivedCurrentState(
      state({
        location: '旧港口',
        updatedAtChapter: 1,
        provenance: { location: { kind: 'derived', source: previousSource } },
      }),
      state({
        location: '',
        updatedAtChapter: 2,
        provenance: { location: { kind: 'derived', source } },
      }),
      source,
    )
    expect(cleared).toMatchObject({
      location: '',
      updatedAtChapter: 2,
      provenance: { location: { kind: 'derived', source } },
    })

    expect(() => mergeDerivedCurrentState(existing, state({
      updatedAtChapter: 2,
      provenance: {
        location: {
          kind: 'derived',
          source: { ...source, contentHash: 'f'.repeat(64) },
        },
      },
    }), source)).toThrow(/角色状态字段与定稿来源不一致/)
  })

  it('merges blueprint sync candidates by replacing structured relationships and appending valid additions', () => {
    const guards = unusedGuards()
    const existing = [
      entry('林舟', {
        notes: '人工备注',
        relationships: [{ target: '苏绾', relation: '旧识' }],
        currentState: state({ location: '旧港口', updatedAtChapter: 1 }),
      }),
      entry('苏绾', {
        relationships: [{ target: '林舟', relation: '旧识' }],
        currentState: state({ location: '旧城', updatedAtChapter: 1 }),
      }),
    ]
    const candidates = [
      entry(' 林舟 ', {
        notes: '模型备注',
        relationships: [{ target: '顾临', relation: '师徒' }],
        currentState: state({
          location: '模型港口',
          updatedAtChapter: 2,
          provenance: { location: { kind: 'derived', source: finalizedSource(2, 2) } },
        }),
      }),
      entry('苏绾', { relationships: [] }),
    ]
    const addition = entry('顾临', {
      relationships: [{ target: '林舟', relation: '师徒' }],
    })

    const merged = mergeIncrementalEntries(
      [...candidates, addition],
      existing,
      'blueprint_sync',
      undefined,
      guards,
    )

    expect(merged).toEqual([
      {
        ...existing[0],
        relationships: [{ target: '顾临', relation: '师徒' }],
      },
      { ...existing[1] },
      addition,
    ])
    expect(merged[0]?.notes).toBe('人工备注')
    expect(merged[0]?.currentState).toEqual(existing[0]?.currentState)
    expect(merged[0]?.relationships).not.toBe(existing[0]?.relationships)
    expect(guards.assertCurrentFinalizedSource).not.toHaveBeenCalled()
    expect(guards.hasFinalizedDraft).not.toHaveBeenCalled()

    expect(() => mergeIncrementalEntries(
      [entry('顾临', { relationships: [{ target: '不存在', relation: '师徒' }] })],
      existing,
      'blueprint_sync',
      undefined,
      guards,
    )).toThrow(/已有角色关系不完整/)
  })

  it('enforces chapter-progress finalization evidence, candidate chapters and no unknown additions', () => {
    const source = finalizedSource(2, 2)
    const assertCurrentFinalizedSource = vi.fn()
    const hasFinalizedDraft = vi.fn(() => false)
    const guards = { assertCurrentFinalizedSource, hasFinalizedDraft }
    const existing = [entry('林舟', { relationships: [] })]
    const candidateFor = (item: CharacterRosterEntry) => item

    expect(() => mergeIncrementalEntries(
      [candidateFor(entry('林舟'))],
      existing,
      'chapter_progress',
      undefined,
      guards,
    )).toThrow(/章节状态更新缺少定稿来源收据/)
    expect(assertCurrentFinalizedSource).not.toHaveBeenCalled()

    const invalidStates = [
      entry('林舟'),
      entry('林舟', { currentState: state({ updatedAtChapter: 3 }) }),
    ]
    for (const candidate of invalidStates) {
      assertCurrentFinalizedSource.mockClear()
      expect(() => mergeIncrementalEntries(
        [candidate],
        existing,
        'chapter_progress',
        source,
        guards,
      )).toThrow(/角色「林舟」的章节状态尚未定稿，已拒绝后处理写入/)
      expect(assertCurrentFinalizedSource).toHaveBeenCalledExactlyOnceWith(source)
    }

    const failingGuard = {
      assertCurrentFinalizedSource: vi.fn(() => {
        throw new Error('角色状态来源已失效，已拒绝过期后处理写入')
      }),
      hasFinalizedDraft,
    }
    expect(() => mergeIncrementalEntries(
      [entry('林舟')],
      existing,
      'chapter_progress',
      source,
      failingGuard,
    )).toThrow(/来源已失效/)
    expect(failingGuard.assertCurrentFinalizedSource).toHaveBeenCalledExactlyOnceWith(source)

    expect(() => mergeIncrementalEntries(
      [
        entry('林舟', { currentState: state({ updatedAtChapter: 2 }) }),
        entry('顾临', { currentState: state({ updatedAtChapter: 2 }) }),
      ],
      existing,
      'chapter_progress',
      source,
      guards,
    )).toThrow(/章节定稿后处理不能创建未知角色「顾临」/)
    expect(hasFinalizedDraft).not.toHaveBeenCalled()
  })

  it('rejects older chapter progress only when that chapter was finalized, otherwise merges the derived patch', () => {
    const source = finalizedSource(2, 2)
    const candidate = (existing: CharacterRosterEntry): CharacterRosterEntry => ({
      ...existing,
      relationships: [],
      currentState: state({
        location: '第二章现场',
        updatedAtChapter: 2,
        provenance: { location: { kind: 'derived', source } },
      }),
    })

    const newerExisting = [entry('林舟', {
      currentState: state({ location: '第三章现场', updatedAtChapter: 3 }),
      relationships: [],
    })]
    const finalizedGuard = {
      assertCurrentFinalizedSource: vi.fn(),
      hasFinalizedDraft: vi.fn(() => true),
    }
    expect(() => mergeIncrementalEntries(
      [candidate(newerExisting[0]!)],
      newerExisting,
      'chapter_progress',
      source,
      finalizedGuard,
    )).toThrow(/角色「林舟」已由较新章节更新，已拒绝旧章节后处理覆盖/)
    expect(finalizedGuard.assertCurrentFinalizedSource).toHaveBeenCalledExactlyOnceWith(source)
    expect(finalizedGuard.hasFinalizedDraft).toHaveBeenCalledExactlyOnceWith(3)

    const unfinalizedGuard = {
      assertCurrentFinalizedSource: vi.fn(),
      hasFinalizedDraft: vi.fn(() => false),
    }
    const olderEmptyExisting = [entry('林舟', {
      currentState: state({ updatedAtChapter: 3 }),
      relationships: [],
    })]
    const merged = mergeIncrementalEntries(
      [candidate(olderEmptyExisting[0]!)],
      olderEmptyExisting,
      'chapter_progress',
      source,
      unfinalizedGuard,
    )
    expect(unfinalizedGuard.hasFinalizedDraft).toHaveBeenCalledExactlyOnceWith(3)
    expect(merged[0]?.currentState).toMatchObject({
      location: '第二章现场',
      updatedAtChapter: 2,
      provenance: { location: { kind: 'derived', source } },
    })
  })

  it('merges chapter-progress state patches while preserving unrelated manual profile facts', () => {
    const source = finalizedSource(2, 2)
    const existing = [
      entry('林舟', {
        notes: '人工档案',
        relationships: [{ target: '苏绾', relation: '师徒' }],
        currentState: state({
          location: '作者山庄',
          updatedAtChapter: 1,
          provenance: { location: { kind: 'author', chapterNumber: 1 } },
        }),
      }),
      entry('苏绾', { relationships: [{ target: '林舟', relation: '师徒' }] }),
    ]
    const candidate = entry('林舟', {
      notes: '模型重写',
      relationships: [{ target: '苏绾', relation: '同伴' }],
      currentState: state({
        location: '模型码头',
        powerLevel: '炼气',
        updatedAtChapter: 2,
        provenance: {
          location: { kind: 'derived', source },
          powerLevel: { kind: 'derived', source },
        },
      }),
    })
    const guards = { assertCurrentFinalizedSource: vi.fn(), hasFinalizedDraft: vi.fn(() => false) }

    const merged = mergeIncrementalEntries([candidate], existing, 'chapter_progress', source, guards)

    expect(merged).toHaveLength(2)
    expect(merged[0]).toMatchObject({
      name: '林舟',
      notes: '人工档案',
      relationships: [{ target: '苏绾', relation: '同伴' }],
      currentState: {
        location: '作者山庄',
        powerLevel: '炼气',
        updatedAtChapter: 2,
        provenance: {
          location: { kind: 'author', chapterNumber: 1 },
          powerLevel: { kind: 'derived', source },
        },
      },
    })
    expect(merged[1]).toEqual(existing[1])
    expect(guards.assertCurrentFinalizedSource).toHaveBeenCalledExactlyOnceWith(source)
    expect(guards.hasFinalizedDraft).not.toHaveBeenCalled()
    expect(existing[0]?.notes).toBe('人工档案')
    expect(existing[0]?.currentState).toMatchObject({ location: '作者山庄', updatedAtChapter: 1 })

    expect(() => mergeIncrementalEntries(
      [entry('林舟', {
        relationships: [{ target: '不存在', relation: '同伴' }],
        currentState: state({
          updatedAtChapter: 2,
          provenance: { location: { kind: 'derived', source } },
        }),
      })],
      [entry('林舟')],
      'chapter_progress',
      source,
      guards,
    )).toThrow(/已有角色关系不完整/)
  })

  it('maps manual relationship targets through renames, drops deleted/self edges and dedupes sorted edges', () => {
    const candidate = entry('Alpha', {
      notes: 'keep',
      relationships: [
        { target: 'old-self', relation: 'self' },
        { target: 'Alpha', relation: 'own' },
        { target: 'old-beta', relation: 'r2' },
        { target: 'Beta', relation: 'r2' },
        { target: 'Deleted', relation: 'gone' },
        { target: 'Gamma', relation: 'r1' },
        { target: 'Gamma', relation: 'r1' },
      ],
    })
    const originalRelationships = structuredClone(candidate.relationships)

    const mapped = mapManualRelationshipTargets(
      candidate,
      new Map([['old-self', 'Alpha'], ['old-beta', 'Beta']]),
      new Set(['Alpha', 'Beta', 'Gamma']),
    )

    expect(mapped).toMatchObject({
      name: 'Alpha',
      notes: 'keep',
      relationships: [
        { target: 'Beta', relation: 'r2' },
        { target: 'Gamma', relation: 'r1' },
      ],
    })
    expect(mapped).not.toBe(candidate)
    expect(candidate.relationships).toEqual(originalRelationships)
  })

  it('resolves manual renames, deleted relationship edges, legacy notes and field provenance', () => {
    const existing = [
      entry('林舟', {
        relationships: [{ target: '苏绾', relation: '旧师徒' }],
        legacyRelationshipNotes: '作者手写旧关系',
        currentState: state({
          location: '作者山庄',
          powerLevel: '炼气',
          mentalState: '警觉',
          updatedAtChapter: 3,
          provenance: {
            location: { kind: 'author', chapterNumber: 1 },
            powerLevel: { kind: 'legacy' },
            mentalState: { kind: 'author', chapterNumber: 2 },
          },
        }),
      }),
      entry('苏绾', { relationships: [{ target: '林舟', relation: '旧师徒' }] }),
    ]
    const request = commitRequest({
      intent: 'manual_edit',
      renames: [
        { originalName: '林舟', newName: '陆舟' },
        { originalName: '苏绾', newName: '顾湘' },
      ],
      entries: [
        entry('陆舟', {
          relationships: [
            { target: '苏绾', relation: '旧师徒' },
            { target: '林舟', relation: '自指' },
            { target: '顾湘', relation: '新同伴' },
            { target: '顾湘', relation: '新同伴' },
          ],
          currentState: {
            location: '北境',
            powerLevel: '炼气',
            physicalState: '',
            mentalState: '警觉',
            keyItems: '',
            recentEvents: '新事件',
            updatedAtChapter: 4,
            provenance: {
              recentEvents: { kind: 'legacy' },
              physicalState: { kind: 'author', chapterNumber: 4 },
            },
          },
        }),
        entry('顾湘', { relationships: [{ target: '陆舟', relation: '同伴' }] }),
      ],
    })

    const resolved = resolveManualEntries(request, existing)

    expect([...resolved.renameByOriginal.entries()]).toEqual([
      ['林舟', '陆舟'],
      ['苏绾', '顾湘'],
    ])
    expect(resolved.entries).toHaveLength(2)
    expect(resolved.entries[0]).toMatchObject({
      name: '陆舟',
      legacyRelationshipNotes: '作者手写旧关系',
      relationships: [
        { target: '顾湘', relation: '新同伴' },
        { target: '顾湘', relation: '旧师徒' },
      ],
      currentState: {
        location: '北境',
        powerLevel: '炼气',
        physicalState: '',
        mentalState: '警觉',
        keyItems: '',
        recentEvents: '新事件',
        updatedAtChapter: 4,
        provenance: {
          location: { kind: 'author', chapterNumber: 4 },
          powerLevel: { kind: 'legacy' },
          physicalState: { kind: 'author', chapterNumber: 4 },
          mentalState: { kind: 'author', chapterNumber: 2 },
          recentEvents: { kind: 'author', chapterNumber: 4 },
        },
      },
    })
    expect(resolved.entries[1]).toMatchObject({
      name: '顾湘',
      relationships: [{ target: '陆舟', relation: '同伴' }],
    })
    expect(resolved.entries[0]?.currentState).not.toHaveProperty('provenance.keyItems')
    expect(existing[0]?.name).toBe('林舟')
    expect(existing[0]?.relationships).toEqual([{ target: '苏绾', relation: '旧师徒' }])

    const unknownOriginal = commitRequest({
      intent: 'manual_edit',
      entries: [entry('陆舟')],
      renames: [{ originalName: '不存在', newName: '陆舟' }],
    })
    expect(() => resolveManualEntries(unknownOriginal, existing))
      .toThrow(/角色「不存在」不存在，无法改名/)

    const missingTarget = commitRequest({
      intent: 'manual_edit',
      entries: [entry('其他人')],
      renames: [{ originalName: '林舟', newName: '陆舟' }],
    })
    expect(() => resolveManualEntries(missingTarget, existing))
      .toThrow(/角色改名「林舟 → 陆舟」与保存内容不一致/)

    expect(() => resolveManualEntries(commitRequest({
      intent: 'manual_edit',
      entries: [entry('Alpha'), entry(' ALPHA ')],
    }), [])).toThrow(/已有角色身份不安全/)
  })
})
