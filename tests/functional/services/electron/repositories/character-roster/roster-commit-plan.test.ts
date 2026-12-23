import { describe, expect, it, vi } from 'vitest'

import { planRosterCommit, type RosterCommitMeta } from '../../../../../../electron/repositories/character-roster/roster-commit-plan'
import type {
  CharacterRosterCommitIntent,
  CharacterRosterCommitRequest,
  CharacterRosterEntry,
  CharacterRosterStatus,
} from '../../../../../../src/shared/character-roster'
import { commitRequest, entry, finalizedSource, state } from './roster-fixtures'

const EMPTY_META: RosterCommitMeta = { migration_state: 'empty', legacy_markdown: '' }
const READY_META: RosterCommitMeta = { migration_state: 'ready', legacy_markdown: '' }
const LEGACY_CARDS_META: RosterCommitMeta = { migration_state: 'legacy_cards_preserved', legacy_markdown: '旧角色图谱原文' }
const LEGACY_MARKDOWN_META: RosterCommitMeta = { migration_state: 'legacy_markdown_pending', legacy_markdown: '旧角色图谱原文' }

function request(
  intent: CharacterRosterCommitIntent,
  overrides: Partial<CharacterRosterCommitRequest> = {},
): CharacterRosterCommitRequest {
  return commitRequest({ intent, ...overrides })
}

function guards() {
  return {
    assertCurrentFinalizedSource: vi.fn(),
    hasFinalizedDraft: vi.fn(() => false),
  }
}

function plan(
  input: CharacterRosterCommitRequest,
  meta: RosterCommitMeta,
  existingEntries: CharacterRosterEntry[],
  currentStatus: CharacterRosterStatus,
  activeGuards = guards(),
) {
  return planRosterCommit(input, meta, existingEntries, currentStatus, activeGuards)
}

describe('character roster commit policy planning', () => {
  it('admits initialize only on a truly empty project and returns the candidates unchanged', () => {
    const activeGuards = guards()
    const input = request('initialize')
    const result = plan(input, EMPTY_META, [], 'empty', activeGuards)

    expect(result).toMatchObject({
      intent: 'initialize',
      isManualEdit: false,
      isLegacyCardsAdoption: false,
    })
    expect(result.committedEntries).toBe(input.entries)
    expect(result.renameByOriginal.size).toBe(0)
    expect(activeGuards.assertCurrentFinalizedSource).not.toHaveBeenCalled()
    expect(activeGuards.hasFinalizedDraft).not.toHaveBeenCalled()

    const withoutIntent: CharacterRosterCommitRequest = { ...request('initialize') }
    delete withoutIntent.intent
    const defaulted = plan(withoutIntent, EMPTY_META, [], 'empty')
    expect(defaulted.intent).toBe('initialize')
    expect(defaulted.committedEntries).toBe(withoutIntent.entries)

    expect(() => plan(input, EMPTY_META, [entry('已有角色')], 'empty')).toThrow(/已有角色数据受到保护/)
    expect(() => plan(input, READY_META, [], 'empty')).toThrow(/已有角色数据受到保护/)
  })

  it('fails closed on inconsistent state with distinct protected-card and damaged-state errors', () => {
    const input = request('initialize')

    expect(() => plan(input, LEGACY_CARDS_META, [entry('手工角色')], 'inconsistent'))
      .toThrow(/legacy_cards_preserved|inconsistent|legacy_repair_required/)
    expect(() => plan(input, READY_META, [entry('手工角色')], 'inconsistent'))
      .toThrow(/legacy_cards_preserved|inconsistent|legacy_repair_required/)
    expect(() => plan(request('manual_edit', { entries: [entry('手工角色')] }), LEGACY_CARDS_META, [entry('手工角色')], 'inconsistent'))
      .toThrow(/legacy_cards_preserved|inconsistent|legacy_repair_required/)
    expect(() => plan(request('architecture_generation'), READY_META, [entry('手工角色')], 'inconsistent'))
      .toThrow(/角色名单状态不一致/)
  })

  it('requires legacy repair only for the explicit legacy-repair intent and exact archived evidence', () => {
    const input = request('legacy_repair', { expectedLegacyMarkdown: '旧角色图谱原文' })
    const activeGuards = guards()
    const result = plan(input, LEGACY_MARKDOWN_META, [], 'legacy_repair_required', activeGuards)

    expect(result).toMatchObject({
      intent: 'legacy_repair',
      isManualEdit: false,
      isLegacyCardsAdoption: false,
    })
    expect(result.committedEntries).toBe(input.entries)
    expect(result.renameByOriginal.size).toBe(0)
    expect(activeGuards.assertCurrentFinalizedSource).not.toHaveBeenCalled()
    expect(activeGuards.hasFinalizedDraft).not.toHaveBeenCalled()

    expect(() => plan(request('initialize'), LEGACY_MARKDOWN_META, [], 'legacy_repair_required'))
      .toThrow(/legacy_cards_preserved|inconsistent|legacy_repair_required/)
    expect(() => plan(
      request('legacy_cards_adoption', { expectedLegacyMarkdown: '旧角色图谱原文' }),
      LEGACY_MARKDOWN_META,
      [],
      'legacy_repair_required',
    )).toThrow(/legacy_repair_required/)
    expect(() => plan(input, READY_META, [], 'ready'))
      .toThrow(/当前项目不需要旧角色图谱修复，已拒绝覆盖/)
    expect(() => plan(input, LEGACY_MARKDOWN_META, [entry('已有角色')], 'legacy_repair_required'))
      .toThrow(/当前项目不需要旧角色图谱修复，已拒绝覆盖/)
    expect(() => plan(
      request('legacy_repair', { expectedLegacyMarkdown: '不同的旧图谱' }),
      LEGACY_MARKDOWN_META,
      [],
      'legacy_repair_required',
    )).toThrow(/旧角色图谱已变更，已拒绝将过期修复结果写入项目/)
  })

  it('adopts existing legacy cards only with matching evidence and an unchanged candidate identity set', () => {
    const existing = [entry('手工主角', { notes: '不可覆盖' })]
    const candidate = entry('手工主角', { notes: '候选试图改写' })
    const input = request('legacy_cards_adoption', {
      entries: [candidate],
      expectedLegacyMarkdown: '旧角色图谱原文',
    })
    const activeGuards = guards()
    const result = plan(input, LEGACY_CARDS_META, existing, 'inconsistent', activeGuards)

    expect(result).toMatchObject({
      intent: 'legacy_cards_adoption',
      isManualEdit: false,
      isLegacyCardsAdoption: true,
    })
    expect(result.committedEntries).toBe(existing)
    expect(result.renameByOriginal.size).toBe(0)
    expect(activeGuards.assertCurrentFinalizedSource).not.toHaveBeenCalled()
    expect(activeGuards.hasFinalizedDraft).not.toHaveBeenCalled()

    expect(() => plan(input, READY_META, existing, 'inconsistent'))
      .toThrow(/当前项目没有可安全采用的既有角色卡，已拒绝重建图谱/)
    expect(() => plan(input, LEGACY_CARDS_META, [], 'inconsistent'))
      .toThrow(/当前项目没有可安全采用的既有角色卡，已拒绝重建图谱/)
    expect(() => plan(
      request('legacy_cards_adoption', { entries: [candidate], expectedLegacyMarkdown: '其他旧图谱' }),
      LEGACY_CARDS_META,
      existing,
      'inconsistent',
    )).toThrow(/旧角色图谱已变更，已拒绝使用过期快照重建图谱/)

    for (const entries of [[entry('别的人')], [entry('手工主角'), entry('新角色')], []]) {
      expect(() => plan(
        request('legacy_cards_adoption', { entries, expectedLegacyMarkdown: '旧角色图谱原文' }),
        LEGACY_CARDS_META,
        existing,
        'inconsistent',
      )).toThrow(/既有角色卡已变更，已拒绝使用过期快照重建图谱/)
    }

    const twoExisting = [entry('甲'), entry('乙')]
    const reordered = plan(
      request('legacy_cards_adoption', {
        entries: [entry('乙'), entry('甲')],
        expectedLegacyMarkdown: '旧角色图谱原文',
      }),
      LEGACY_CARDS_META,
      twoExisting,
      'inconsistent',
    )
    expect(reordered.committedEntries).toBe(twoExisting)
  })

  it.each(['architecture_generation', 'novel_import'] as const)(
    'merges %s candidates with existing manual facts and validates closure',
    (intent) => {
      const activeGuards = guards()
      const existing = [
        entry('林舟', {
          appearance: '作者手写旧斗篷',
          background: '',
          notes: '作者已确认',
          relationships: [],
        }),
      ]
      const input = request(intent, {
        entries: [
          entry(' 林舟 ', {
            appearance: '模型斗篷',
            background: '模型补齐',
            notes: '模型改写',
            relationships: [],
          }),
          entry('顾临', {
            role: 'antagonist',
            relationships: [{ target: '林舟', relation: '旧识' }],
          }),
        ],
      })

      const result = plan(input, READY_META, existing, 'ready', activeGuards)

      expect(result).toMatchObject({
        intent,
        isManualEdit: false,
        isLegacyCardsAdoption: false,
      })
      expect(result.renameByOriginal.size).toBe(0)
      expect(result.committedEntries.map(item => item.name)).toEqual(['林舟', '顾临'])
      expect(result.committedEntries[0]).toMatchObject({
        name: '林舟',
        appearance: '作者手写旧斗篷',
        background: '模型补齐',
        notes: '作者已确认',
      })
      expect(result.committedEntries[1]).toMatchObject({
        name: '顾临',
        role: 'antagonist',
        relationships: [{ target: '林舟', relation: '旧识' }],
      })
      expect(activeGuards.assertCurrentFinalizedSource).not.toHaveBeenCalled()
      expect(activeGuards.hasFinalizedDraft).not.toHaveBeenCalled()

      expect(() => plan(
        request(intent, { entries: [entry('顾临', { relationships: [{ target: '不存在', relation: '旧识' }] })] }),
        READY_META,
        [],
        'ready',
      )).toThrow(/已有角色关系不完整/)
    },
  )

  it('resolves manual_edit snapshots, rename mappings and empty manual rosters', () => {
    const activeGuards = guards()
    const existing = [
      entry('林舟', { notes: '旧备注', relationships: [{ target: '苏绾', relation: '师徒' }] }),
      entry('苏绾', { relationships: [{ target: '林舟', relation: '师徒' }] }),
    ]
    const input = request('manual_edit', {
      renames: [{ originalName: '林舟', newName: '陆舟' }],
      entries: [entry('陆舟', { notes: '新备注', relationships: [{ target: '苏绾', relation: '同门' }] })],
    })

    const result = plan(input, READY_META, existing, 'ready', activeGuards)

    expect(result.intent).toBe('manual_edit')
    expect(result.isManualEdit).toBe(true)
    expect(result.isLegacyCardsAdoption).toBe(false)
    expect([...result.renameByOriginal.entries()]).toEqual([['林舟', '陆舟']])
    expect(result.committedEntries).toHaveLength(1)
    expect(result.committedEntries[0]).toMatchObject({
      name: '陆舟',
      notes: '新备注',
      relationships: [],
    })
    expect(activeGuards.assertCurrentFinalizedSource).not.toHaveBeenCalled()
    expect(activeGuards.hasFinalizedDraft).not.toHaveBeenCalled()

    const emptyManual = plan(request('manual_edit', { entries: [] }), EMPTY_META, [], 'empty')
    expect(emptyManual.committedEntries).toEqual([])
    expect(emptyManual.isManualEdit).toBe(true)
    expect(emptyManual.renameByOriginal.size).toBe(0)
  })

  it('routes blueprint_sync through incremental merge without requiring finalized evidence', () => {
    const activeGuards = guards()
    const existing = [
      entry('林舟', {
        notes: '人工备注',
        relationships: [{ target: '苏绾', relation: '旧识' }],
        currentState: state({ location: '旧港口', updatedAtChapter: 1 }),
      }),
      entry('苏绾', { relationships: [{ target: '林舟', relation: '旧识' }] }),
    ]
    const input = request('blueprint_sync', {
      entries: [
        entry('林舟', {
          notes: '模型备注',
          relationships: [{ target: '苏绾', relation: '师徒' }],
        }),
        entry('顾临', { relationships: [{ target: '林舟', relation: '师徒' }] }),
      ],
    })

    const result = plan(input, READY_META, existing, 'ready', activeGuards)

    expect(result).toMatchObject({
      intent: 'blueprint_sync',
      isManualEdit: false,
      isLegacyCardsAdoption: false,
    })
    expect(result.committedEntries.map(item => item.name)).toEqual(['林舟', '苏绾', '顾临'])
    expect(result.committedEntries[0]).toMatchObject({
      name: '林舟',
      notes: '人工备注',
      relationships: [{ target: '苏绾', relation: '师徒' }],
      currentState: existing[0]?.currentState,
    })
    expect(result.committedEntries[1]).toEqual(existing[1])
    expect(result.committedEntries[2]).toMatchObject({
      name: '顾临',
      relationships: [{ target: '林舟', relation: '师徒' }],
    })
    expect(activeGuards.assertCurrentFinalizedSource).not.toHaveBeenCalled()
    expect(activeGuards.hasFinalizedDraft).not.toHaveBeenCalled()
  })

  it('forwards finalized evidence guards for chapter_progress and merges derived state', () => {
    const source = finalizedSource(2, 2)
    const existing = [
      entry('林舟', {
        notes: '人工档案',
        relationships: [],
        currentState: state({
          location: '作者山庄',
          updatedAtChapter: 1,
          provenance: { location: { kind: 'author', chapterNumber: 1 } },
        }),
      }),
      entry('苏绾', { relationships: [{ target: '林舟', relation: '师徒' }] }),
    ]
    const input = request('chapter_progress', {
      source,
      entries: [entry('林舟', {
        notes: '模型重写',
        relationships: [],
        currentState: state({
          location: '模型码头',
          powerLevel: '炼气',
          updatedAtChapter: 2,
          provenance: {
            location: { kind: 'derived', source },
            powerLevel: { kind: 'derived', source },
          },
        }),
      })],
    })
    const activeGuards = guards()

    const result = plan(input, READY_META, existing, 'ready', activeGuards)

    expect(result).toMatchObject({
      intent: 'chapter_progress',
      isManualEdit: false,
      isLegacyCardsAdoption: false,
    })
    expect(result.renameByOriginal.size).toBe(0)
    expect(activeGuards.assertCurrentFinalizedSource).toHaveBeenCalledExactlyOnceWith(source)
    expect(activeGuards.hasFinalizedDraft).not.toHaveBeenCalled()
    expect(result.committedEntries).toHaveLength(2)
    expect(result.committedEntries[0]).toMatchObject({
      name: '林舟',
      notes: '人工档案',
      relationships: [],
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
    expect(result.committedEntries[1]).toEqual(existing[1])
    expect(existing[0]?.currentState).toMatchObject({ location: '作者山庄', updatedAtChapter: 1 })

    const newerExisting = [entry('林舟', {
      relationships: [],
      currentState: state({ location: '第三章现场', updatedAtChapter: 3 }),
    })]
    const olderInput = request('chapter_progress', {
      source,
      entries: [entry('林舟', {
        relationships: [],
        currentState: state({
          location: '第二章现场',
          updatedAtChapter: 2,
          provenance: { location: { kind: 'derived', source } },
        }),
      })],
    })
    const blockingGuards = {
      assertCurrentFinalizedSource: vi.fn(),
      hasFinalizedDraft: vi.fn(() => true),
    }
    expect(() => plan(olderInput, READY_META, newerExisting, 'ready', blockingGuards))
      .toThrow(/角色「林舟」已由较新章节更新，已拒绝旧章节后处理覆盖/)
    expect(blockingGuards.assertCurrentFinalizedSource).toHaveBeenCalledExactlyOnceWith(source)
    expect(blockingGuards.hasFinalizedDraft).toHaveBeenCalledExactlyOnceWith(3)
  })
})
