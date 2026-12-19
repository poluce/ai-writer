import { describe, expect, it } from 'vitest'

import {
  isLegacyEvidenceIntent,
  isManualEditIntent,
  normalizeFinalizedSource,
  normalizeRosterCommitRequest,
  rosterRequestPayloadHash,
} from '../../../../../../electron/repositories/character-roster/roster-normalization'
import { canonicalRosterEntries, hashRosterText } from '../../../../../../electron/repositories/character-roster/roster-projection'
import type { CharacterRosterCommitRequest } from '../../../../../../src/shared/character-roster'
import { commitRequest, entry, finalizedSource } from './roster-fixtures'

function rawRequest(overrides: Record<string, unknown>): CharacterRosterCommitRequest {
  return { ...commitRequest(), ...overrides } as unknown as CharacterRosterCommitRequest
}

describe('character roster commit normalization', () => {
  it('trims fields, coerces finite numeric age, sorts relationships and keeps intent defaults', () => {
    const baseEntries = commitRequest().entries
    const normalized = normalizeRosterCommitRequest({
      ...commitRequest(),
      entries: [
        {
          ...baseEntries[1],
          name: ' 苏绾 ',
          gender: ' 女 ',
          age: 26 as unknown as string,
          relationships: [
            { target: ' 林舟 ', relation: ' 师徒 ' },
            { target: '林舟', relation: '同伴' },
          ],
        },
        {
          ...baseEntries[0],
          name: ' 林舟 ',
          relationships: [{ target: ' 苏绾 ', relation: ' 师徒 ' }],
        },
      ],
    })

    expect(normalized.intent).toBe('initialize')
    expect(normalized.entries.map(item => [item.name, item.gender, item.age])).toEqual([
      ['苏绾', '女', '26'],
      ['林舟', '男', '十八岁'],
    ])
    expect(normalized.entries[0]?.relationships).toEqual([
      { target: '林舟', relation: '同伴' },
      { target: '林舟', relation: '师徒' },
    ])
    expect(normalized.entries[1]?.relationships).toEqual([{ target: '苏绾', relation: '师徒' }])
    expect(normalized).not.toHaveProperty('source')
    expect(normalized).not.toHaveProperty('renames')
    expect(normalized).not.toHaveProperty('expectedLegacyMarkdown')
  })

  it('fails closed for malformed request envelopes and entries', () => {
    const invalidCases: Array<{ candidate: unknown; error: RegExp }> = [
      { candidate: null, error: /角色名单提交请求格式无效/ },
      { candidate: [], error: /角色名单提交请求格式无效/ },
      { candidate: rawRequest({ operationId: undefined }), error: /操作 ID必须是文本/ },
      { candidate: rawRequest({ operationId: '   ' }), error: /操作 ID 不能为空/ },
      { candidate: rawRequest({ schemaVersion: 2 }), error: /schema 版本不受支持/ },
      { candidate: rawRequest({ expectedRevision: -1 }), error: /revision 无效/ },
      { candidate: rawRequest({ expectedRevision: 1.5 }), error: /revision 无效/ },
      { candidate: rawRequest({ expectedRevision: '0' }), error: /revision 无效/ },
      { candidate: rawRequest({ intent: 'bogus' }), error: /提交意图无效/ },
      { candidate: rawRequest({ intent: 'novel_import', entries: [] }), error: /角色名单不能为空/ },
      { candidate: rawRequest({ entries: 'not-a-list' }), error: /角色名单不能为空/ },
      { candidate: rawRequest({ entries: [null] }), error: /角色名单条目格式无效/ },
      { candidate: rawRequest({ entries: [{ ...entry('林舟'), name: 7 }] }), error: /角色名必须是文本/ },
      { candidate: rawRequest({ entries: [{ ...entry('林舟'), name: '  ' }] }), error: /角色名不能为空/ },
      { candidate: rawRequest({ entries: [{ ...entry('林舟'), role: 'villain' }] }), error: /角色「林舟」的定位无效/ },
      { candidate: rawRequest({ entries: [{ ...entry('林舟'), gender: 1 }] }), error: /角色「林舟」的性别必须是文本/ },
      { candidate: rawRequest({ entries: [{ ...entry('林舟'), age: true }] }), error: /角色「林舟」的年龄必须是文本/ },
      { candidate: rawRequest({ entries: [{ ...entry('林舟'), notes: {} }] }), error: /角色「林舟」的备注必须是文本/ },
      { candidate: rawRequest({ entries: [entry('林舟'), entry('林舟')] }), error: /角色名必须唯一/ },
      {
        candidate: rawRequest({ entries: [entry('Alice'), entry(' ALICE ')] }),
        error: /角色名必须唯一/,
      },
    ]

    for (const { candidate, error } of invalidCases) {
      expect(() => normalizeRosterCommitRequest(candidate), String(error)).toThrow(error)
    }
  })

  it('validates relationship shape, self-reference, duplicates, dangling targets and legacy notes', () => {
    const withRelationships = (relationships: unknown) => rawRequest({
      entries: [{ ...entry('林舟'), relationships }],
    })

    expect(() => normalizeRosterCommitRequest(withRelationships('not-a-list')))
      .toThrow(/角色「林舟」的关系必须是列表/)
    expect(() => normalizeRosterCommitRequest(withRelationships([null])))
      .toThrow(/角色「林舟」的第 1 条关系格式无效/)
    expect(() => normalizeRosterCommitRequest(withRelationships([{ target: '', relation: '同伴' }])))
      .toThrow(/角色「林舟」的关系目标不能为空/)
    expect(() => normalizeRosterCommitRequest(withRelationships([{ target: '苏绾', relation: '  ' }])))
      .toThrow(/角色「林舟」的关系说明不能为空/)
    expect(() => normalizeRosterCommitRequest(withRelationships([{ target: 7, relation: '同伴' }])))
      .toThrow(/角色「林舟」的关系目标必须是文本/)
    expect(() => normalizeRosterCommitRequest(withRelationships([{ target: '林舟', relation: '镜像' }])))
      .toThrow(/角色「林舟」不能建立自指关系/)
    expect(() => normalizeRosterCommitRequest(withRelationships([
      { target: '苏绾', relation: '师徒' },
      { target: ' 苏绾 ', relation: ' 师徒 ' },
    ]))).toThrow(/角色「林舟」存在重复关系/)
    expect(() => normalizeRosterCommitRequest(withRelationships([
      { target: ' 不存在 ', relation: '敌对' },
    ]))).toThrow(/角色「林舟」引用了不存在的关系目标「不存在」/)

    // 非闭包候选可以引用本次未变化的既有角色，闭合校验推迟到合并后的完整名单。
    const incremental = normalizeRosterCommitRequest(rawRequest({
      intent: 'architecture_generation',
      entries: [{ ...entry('林舟'), relationships: [{ target: '既有角色', relation: '旧识' }] }],
    }))
    expect(incremental.entries[0]?.relationships).toEqual([{ target: '既有角色', relation: '旧识' }])
    expect(() => normalizeRosterCommitRequest(rawRequest({
      intent: 'legacy_repair',
      expectedLegacyMarkdown: '',
      entries: [{ ...entry('林舟'), relationships: [{ target: '既有角色', relation: '旧识' }] }],
    }))).toThrow(/不存在的关系目标/)

    expect(() => normalizeRosterCommitRequest(rawRequest({
      intent: 'novel_import',
      entries: [{ ...entry('林舟'), legacyRelationshipNotes: '导入候选不得携带自由文本关系' }],
    }))).toThrow(/只有手工角色管理可以提交自由文本关系/)
    expect(() => normalizeRosterCommitRequest(rawRequest({
      intent: 'architecture_generation',
      entries: [{ ...entry('林舟'), legacyRelationshipNotes: undefined }],
    }))).toThrow(/只有手工角色管理可以提交自由文本关系/)

    const manual = normalizeRosterCommitRequest(rawRequest({
      intent: 'manual_edit',
      entries: [
        { ...entry('林舟'), legacyRelationshipNotes: '  手写关系备注  ' },
        { ...entry('苏绾'), legacyRelationshipNotes: '   ' },
        { ...entry('顾临'), legacyRelationshipNotes: 7 },
      ],
    }))
    expect(manual.entries[0]?.legacyRelationshipNotes).toBe('手写关系备注')
    expect(manual.entries[1]).not.toHaveProperty('legacyRelationshipNotes')
    expect(manual.entries[2]).not.toHaveProperty('legacyRelationshipNotes')
  })

  it('normalizes current state fields and provenance without reclassifying legacy values', () => {
    const source = finalizedSource(2, 2)
    const normalized = normalizeRosterCommitRequest(commitRequest({
      entries: [
        entry('林舟', {
          currentState: {
            location: ' 受污染的未来状态 ',
            powerLevel: '',
            physicalState: '',
            mentalState: ' 警觉 ',
            keyItems: '',
            recentEvents: '',
            updatedAtChapter: 2,
            provenance: {
              location: { kind: 'legacy' },
              mentalState: { kind: 'derived', source },
            },
          },
        }),
      ],
    }))
    expect(normalized.entries[0]?.currentState).toEqual({
      location: '受污染的未来状态',
      powerLevel: '',
      physicalState: '',
      mentalState: '警觉',
      keyItems: '',
      recentEvents: '',
      updatedAtChapter: 2,
      provenance: {
        location: { kind: 'legacy' },
        mentalState: { kind: 'derived', source },
      },
    })

    const implicitLegacy = normalizeRosterCommitRequest(commitRequest({
      entries: [entry('林舟', {
        currentState: {
          location: '港口',
          powerLevel: '',
          physicalState: '',
          mentalState: '警觉',
          keyItems: '',
          recentEvents: '',
          updatedAtChapter: 0,
        },
      })],
    }))
    expect(implicitLegacy.entries[0]?.currentState).toEqual({
      location: '港口',
      powerLevel: '',
      physicalState: '',
      mentalState: '警觉',
      keyItems: '',
      recentEvents: '',
      updatedAtChapter: 0,
      provenance: {
        location: { kind: 'legacy' },
        mentalState: { kind: 'legacy' },
      },
    })

    const explicitAuthor = normalizeRosterCommitRequest(commitRequest({
      entries: [entry('林舟', {
        currentState: {
          location: '',
          powerLevel: '',
          physicalState: '',
          mentalState: '',
          keyItems: '',
          recentEvents: '',
          updatedAtChapter: 1,
          provenance: { location: { kind: 'author', chapterNumber: 0 } },
        },
      })],
    }))
    expect(explicitAuthor.entries[0]?.currentState?.provenance).toEqual({
      location: { kind: 'author', chapterNumber: 0 },
    })
    expect(explicitAuthor.entries[0]?.currentState).not.toHaveProperty('provenance.mentalState')
  })

  it('rejects malformed current state shapes and provenance', () => {
    const withState = (currentState: unknown) => rawRequest({
      entries: [{ ...entry('林舟'), currentState }],
    })
    const validState = {
      location: '', powerLevel: '', physicalState: '', mentalState: '', keyItems: '', recentEvents: '',
      updatedAtChapter: 1,
    }

    expect(() => normalizeRosterCommitRequest(withState(null))).toThrow(/角色动态状态格式无效/)
    expect(() => normalizeRosterCommitRequest(withState([]))).toThrow(/角色动态状态格式无效/)
    for (const chapter of [-1, 1.5, '1', undefined]) {
      expect(() => normalizeRosterCommitRequest(withState({ ...validState, updatedAtChapter: chapter })))
        .toThrow(/角色动态状态章节号无效/)
    }
    expect(() => normalizeRosterCommitRequest(withState({ ...validState, location: undefined })))
      .toThrow(/角色状态 location必须是文本/)
    expect(() => normalizeRosterCommitRequest(withState({ ...validState, provenance: null })))
      .toThrow(/角色状态来源格式无效/)
    expect(() => normalizeRosterCommitRequest(withState({ ...validState, provenance: [] })))
      .toThrow(/角色状态来源格式无效/)
    expect(() => normalizeRosterCommitRequest(withState({
      ...validState,
      provenance: { location: { kind: 'unknown' } },
    }))).toThrow(/角色状态来源类型无效/)
    expect(() => normalizeRosterCommitRequest(withState({
      ...validState,
      provenance: { location: { kind: 'author', chapterNumber: -1 } },
    }))).toThrow(/作者角色状态章节无效/)
    expect(() => normalizeRosterCommitRequest(withState({
      ...validState,
      provenance: { location: undefined },
    }))).toThrow(/角色状态来源格式无效/)
    expect(() => normalizeRosterCommitRequest(withState({
      ...validState,
      provenance: { location: { kind: 'derived', source: { ...finalizedSource(2, 2), contentHash: 'NOT-HEX' } } },
    }))).toThrow(/定稿来源收据格式无效/)
    expect(() => normalizeRosterCommitRequest(withState({ ...validState, provenance: { unknownField: { kind: 'author', chapterNumber: 1 } } })))
      .not.toThrow()

    const onlyUnknownProvenance = normalizeRosterCommitRequest(withState({
      ...validState,
      provenance: { unknownField: { kind: 'author', chapterNumber: 1 } },
    }))
    expect(onlyUnknownProvenance.entries[0]?.currentState).not.toHaveProperty('provenance')
  })

  it('validates finalized source receipts and intent-specific source rules', () => {
    const source = finalizedSource(4, 3)
    expect(normalizeFinalizedSource({ ...source, finalizationId: '  finalization-4  ', chapterNumber: 3 }))
      .toEqual({ ...source, finalizationId: 'finalization-4', chapterNumber: 3 })

    const invalidSources: unknown[] = [
      null,
      [],
      'source',
      { ...source, draftId: 0 },
      { ...source, draftId: 1.5 },
      { ...source, draftId: '4' },
      { ...source, chapterNumber: 0 },
      { ...source, chapterNumber: 1.5 },
      { ...source, finalizationId: '' },
      { ...source, finalizationId: '   ' },
      { ...source, contentHash: 'A'.repeat(64) },
      { ...source, contentHash: 'a'.repeat(63) },
    ]
    for (const invalid of invalidSources) {
      expect(() => normalizeFinalizedSource(invalid)).toThrow(/定稿来源收据格式无效/)
    }
    expect(() => normalizeFinalizedSource({ ...source, finalizationId: undefined }))
      .toThrow(/定稿来源 ID必须是文本/)
    expect(() => normalizeFinalizedSource({ ...source, contentHash: undefined }))
      .toThrow(/定稿正文哈希必须是文本/)

    expect(() => normalizeRosterCommitRequest(rawRequest({
      intent: 'chapter_progress',
      entries: [entry('林舟')],
    }))).toThrow(/章节状态更新缺少定稿来源收据/)
    expect(() => normalizeRosterCommitRequest(rawRequest({
      intent: 'initialize',
      source,
    }))).toThrow(/只有章节状态更新可携带定稿来源收据/)

    const progress = normalizeRosterCommitRequest(rawRequest({
      intent: 'chapter_progress',
      source: { ...source, finalizationId: '  finalization-4  ' },
      entries: [entry('林舟')],
    }))
    expect(progress.source).toEqual({ ...source, finalizationId: 'finalization-4' })
  })

  it('normalizes manual renames only for manual_edit and requires unique non-trivial identities', () => {
    const manual = normalizeRosterCommitRequest(rawRequest({
      intent: 'manual_edit',
      entries: [entry('陆舟')],
      renames: [{ originalName: ' 林舟 ', newName: ' 陆舟 ' }],
    }))
    expect(manual.renames).toEqual([{ originalName: '林舟', newName: '陆舟' }])

    const noRenames = normalizeRosterCommitRequest(rawRequest({
      intent: 'manual_edit',
      entries: [entry('陆舟')],
      renames: [],
    }))
    expect(noRenames).not.toHaveProperty('renames')

    expect(() => normalizeRosterCommitRequest(rawRequest({
      intent: 'initialize',
      renames: [{ originalName: '林舟', newName: '陆舟' }],
    }))).toThrow(/只有手工角色管理可以提交角色改名映射/)
    expect(() => normalizeRosterCommitRequest(rawRequest({
      intent: 'manual_edit',
      entries: [entry('陆舟')],
      renames: 'bad',
    }))).toThrow(/角色改名映射必须是列表/)
    expect(() => normalizeRosterCommitRequest(rawRequest({
      intent: 'manual_edit',
      entries: [entry('陆舟')],
      renames: [null],
    }))).toThrow(/角色改名映射格式无效/)
    expect(() => normalizeRosterCommitRequest(rawRequest({
      intent: 'manual_edit',
      entries: [entry('陆舟')],
      renames: [{ originalName: '林舟', newName: '陆舟' }, { originalName: '林舟', newName: '顾临' }],
    }))).toThrow(/角色改名原名和目标名必须唯一/)
    expect(() => normalizeRosterCommitRequest(rawRequest({
      intent: 'manual_edit',
      entries: [entry('陆舟'), entry('顾临')],
      renames: [{ originalName: '林舟', newName: '陆舟' }, { originalName: '苏绾', newName: '陆舟' }],
    }))).toThrow(/角色改名原名和目标名必须唯一/)
    expect(() => normalizeRosterCommitRequest(rawRequest({
      intent: 'manual_edit',
      entries: [entry('林舟')],
      renames: [{ originalName: '林舟', newName: '林舟' }],
    }))).toThrow(/角色改名必须产生新的身份/)
    expect(() => normalizeRosterCommitRequest(rawRequest({
      intent: 'manual_edit',
      entries: [entry('陆舟')],
      renames: [{ originalName: '', newName: '陆舟' }],
    }))).toThrow(/角色改名原名和新名不能为空/)
    expect(() => normalizeRosterCommitRequest(rawRequest({
      intent: 'manual_edit',
      entries: [entry('陆舟')],
      renames: [{ originalName: '林舟', newName: 7 }],
    }))).toThrow(/角色改名新名必须是文本/)

    expect(normalizeRosterCommitRequest(rawRequest({ intent: 'manual_edit', entries: [] })).entries).toEqual([])
  })

  it('requires exact legacy evidence only for legacy intents', () => {
    for (const intent of ['legacy_repair', 'legacy_cards_adoption'] as const) {
      expect(() => normalizeRosterCommitRequest(rawRequest({ intent })))
        .toThrow(/旧角色图谱证据缺失，已拒绝修复/)
      expect(() => normalizeRosterCommitRequest(rawRequest({ intent, expectedLegacyMarkdown: null })))
        .toThrow(/旧角色图谱证据缺失，已拒绝修复/)
      const normalized = normalizeRosterCommitRequest(rawRequest({
        intent,
        expectedLegacyMarkdown: '旧图谱原文',
      }))
      expect(normalized.expectedLegacyMarkdown).toBe('旧图谱原文')

      expect(normalizeRosterCommitRequest(rawRequest({
        intent,
        expectedLegacyMarkdown: '',
      })).expectedLegacyMarkdown).toBe('')
    }

    const initialize = normalizeRosterCommitRequest(rawRequest({
      intent: 'initialize',
      expectedLegacyMarkdown: '普通提交不携带旧图谱证据',
    }))
    expect(initialize).not.toHaveProperty('expectedLegacyMarkdown')
    expect(isManualEditIntent('manual_edit')).toBe(true)
    expect(isManualEditIntent('initialize')).toBe(false)
    expect(isLegacyEvidenceIntent('legacy_repair')).toBe(true)
    expect(isLegacyEvidenceIntent('legacy_cards_adoption')).toBe(true)
    expect(isLegacyEvidenceIntent('manual_edit')).toBe(false)
  })

  it('fingerprints canonical request payloads, keeping intent evidence only where consumed', () => {
    const base = normalizeRosterCommitRequest(commitRequest())
    const expectedInitialize = hashRosterText(JSON.stringify({
      schemaVersion: 1,
      intent: 'initialize',
      entries: canonicalRosterEntries(base.entries),
    }))
    expect(rosterRequestPayloadHash(base)).toBe(expectedInitialize)

    const baseEntries = commitRequest().entries
    const reorderedAndTrimmed = normalizeRosterCommitRequest(rawRequest({
      entries: [
        {
          ...baseEntries[1],
          name: ' 苏绾 ',
          relationships: [{ target: ' 林舟 ', relation: ' 师徒 ' }],
        },
        {
          ...baseEntries[0],
          name: ' 林舟 ',
          notes: ' 左手有旧伤 ',
          relationships: [{ target: ' 苏绾 ', relation: ' 师徒 ' }],
        },
      ],
    }))
    expect(rosterRequestPayloadHash(reorderedAndTrimmed)).toBe(expectedInitialize)

    const changed = normalizeRosterCommitRequest(rawRequest({
      entries: commitRequest().entries.map(item => (
        item.name === '林舟' ? { ...item, notes: '不同的备注' } : item
      )),
    }))
    expect(rosterRequestPayloadHash(changed)).not.toBe(expectedInitialize)

    const manual = normalizeRosterCommitRequest(rawRequest({
      intent: 'manual_edit',
      entries: [entry('陆舟')],
      renames: [{ originalName: '林舟', newName: '陆舟' }],
    }))
    expect(rosterRequestPayloadHash(manual)).toBe(hashRosterText(JSON.stringify({
      schemaVersion: 1,
      intent: 'manual_edit',
      renames: [{ originalName: '林舟', newName: '陆舟' }],
      entries: canonicalRosterEntries(manual.entries),
    })))
    const manualWithoutRenames = normalizeRosterCommitRequest(rawRequest({
      intent: 'manual_edit',
      entries: [entry('陆舟')],
      renames: [],
    }))
    expect(rosterRequestPayloadHash(manualWithoutRenames)).toBe(hashRosterText(JSON.stringify({
      schemaVersion: 1,
      intent: 'manual_edit',
      renames: [],
      entries: canonicalRosterEntries(manualWithoutRenames.entries),
    })))
    expect(rosterRequestPayloadHash(manual)).not.toBe(rosterRequestPayloadHash(manualWithoutRenames))

    const legacyA = normalizeRosterCommitRequest(rawRequest({
      intent: 'legacy_repair',
      expectedLegacyMarkdown: '旧图谱 A',
    }))
    const legacyB = normalizeRosterCommitRequest(rawRequest({
      intent: 'legacy_repair',
      expectedLegacyMarkdown: '旧图谱 B',
    }))
    expect(rosterRequestPayloadHash(legacyA)).toBe(hashRosterText(JSON.stringify({
      schemaVersion: 1,
      intent: 'legacy_repair',
      expectedLegacyMarkdown: '旧图谱 A',
      entries: canonicalRosterEntries(legacyA.entries),
    })))
    expect(rosterRequestPayloadHash(legacyA)).not.toBe(rosterRequestPayloadHash(legacyB))

    const sourceA = finalizedSource(2, 2)
    const sourceB = finalizedSource(3, 3)
    const progressA = normalizeRosterCommitRequest(rawRequest({
      intent: 'chapter_progress',
      source: sourceA,
      entries: [entry('林舟')],
    }))
    const progressB = normalizeRosterCommitRequest(rawRequest({
      intent: 'chapter_progress',
      source: sourceB,
      entries: [entry('林舟')],
    }))
    expect(rosterRequestPayloadHash(progressA)).toBe(hashRosterText(JSON.stringify({
      schemaVersion: 1,
      intent: 'chapter_progress',
      source: sourceA,
      entries: canonicalRosterEntries(progressA.entries),
    })))
    expect(rosterRequestPayloadHash(progressA)).not.toBe(rosterRequestPayloadHash(progressB))
  })
})
