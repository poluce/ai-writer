import { describe, expect, it } from 'vitest'

import type { CharacterRosterEntry } from '../../../../../../../src/shared/character-roster'
import {
  isNonEmptyBatchList,
  planBatchCreate,
  planCreateEntry,
  planDeleteEntry,
  planRelationshipUpdate,
  planRename,
  planUpdateEntry,
  validateRelationshipInput,
  validateRenameInput,
} from '../../../../../../../electron/pi/tools/manage-characters/plans.ts'
import { makeEntry } from './fixtures'

function makeRoster(): CharacterRosterEntry[] {
  return [
    makeEntry({
      relationships: [
        { target: '苏绾', relation: '同门师妹，生死托付' },
        { target: '顾岩', relation: '执法堂主，势同水火' },
      ],
    }),
    makeEntry({
      name: '苏绾',
      role: 'supporting',
      personality: '聪慧敏锐，外柔内刚',
      background: '天枢峰长者之女',
      abilities: '回春灵术，幻音弄尘',
      motivation: '护得陆舟周全',
      notes: '暗中替陆舟打探内门风声',
      relationships: [
        { target: '陆舟', relation: '并肩知己，暗生情愫' },
        { target: '顾岩', relation: '暗中提防' },
      ],
    }),
    makeEntry({
      name: '顾岩',
      role: 'antagonist',
      currentState: undefined,
      relationships: [{ target: '陆舟', relation: '欲除之而后快的眼中钉' }],
    }),
  ]
}

function makeLatinRoster(): CharacterRosterEntry[] {
  return [
    makeEntry({
      name: 'Lu Zhou',
      relationships: [
        { target: 'Su Wan', relation: '同门师妹' },
        { target: 'Gu Yan', relation: '宿敌' },
      ],
    }),
    makeEntry({
      name: 'Su Wan',
      role: 'supporting',
      relationships: [
        { target: 'Lu Zhou', relation: '并肩知己' },
        { target: 'Gu Yan', relation: '暗中提防' },
      ],
    }),
    makeEntry({
      name: 'Gu Yan',
      role: 'antagonist',
      currentState: undefined,
      relationships: [{ target: 'Lu Zhou', relation: '眼中钉' }],
    }),
  ]
}

describe('rename validation and planning', () => {
  it('rejects missing names before touching the roster and rejects case-insensitive same names', () => {
    expect(validateRenameInput('', '新名')).toEqual({ reason: 'missing_names' })
    expect(validateRenameInput('原名', '')).toEqual({ reason: 'missing_names' })
    expect(validateRenameInput('', '')).toEqual({ reason: 'missing_names' })
    expect(validateRenameInput('陆舟', '陆舟')).toEqual({ reason: 'same_name' })
    expect(validateRenameInput('Lu Zhou', 'lu zhou')).toEqual({ reason: 'same_name' })
    expect(validateRenameInput('陆舟', '陆问天')).toBeNull()
  })

  it('reports missing targets and taken names against the current roster', () => {
    const latin = makeLatinRoster()
    expect(planRename(latin, 'No One', 'Someone')).toEqual({
      ok: false,
      reason: 'not_found',
      originalName: 'No One',
    })
    expect(planRename(latin, 'Lu Zhou', 'su wan')).toEqual({
      ok: false,
      reason: 'name_taken',
      newName: 'su wan',
    })
  })

  it('cascades a rename across the target entry and every relationship target', () => {
    const roster = makeRoster()
    const originalSu = roster[1]
    const plan = planRename(roster, '陆舟', '陆问天')
    if (!plan.ok) throw new Error('expected rename plan to succeed')

    expect(plan.targetEntry).toBe(roster[0])
    expect(plan.entries.map(entry => entry.name)).toEqual(['陆问天', '苏绾', '顾岩'])
    expect(plan.entries[1]?.relationships).toEqual([
      { target: '陆问天', relation: '并肩知己，暗生情愫' },
      { target: '顾岩', relation: '暗中提防' },
    ])
    expect(plan.entries[2]?.relationships).toEqual([
      { target: '陆问天', relation: '欲除之而后快的眼中钉' },
    ])
    expect(plan.entries[0]?.relationships).toEqual([
      { target: '苏绾', relation: '同门师妹，生死托付' },
      { target: '顾岩', relation: '执法堂主，势同水火' },
    ])
    expect(plan.entries[1]?.notes).toBe('暗中替陆舟打探内门风声')

    expect(roster.map(entry => entry.name)).toEqual(['陆舟', '苏绾', '顾岩'])
    expect(roster[0]?.relationships[0]?.target).toBe('苏绾')
    expect(roster[1]).toBe(originalSu)
    expect(originalSu?.relationships[0]?.target).toBe('陆舟')
  })

  it('matches the source and relationship targets case-insensitively while writing the requested new name', () => {
    const roster = makeLatinRoster()
    roster[1]!.relationships[0] = { target: 'lu zhou', relation: '并肩知己' }

    const plan = planRename(roster, 'lu zhou', 'Lu Wentian')
    if (!plan.ok) throw new Error('expected rename plan to succeed')

    expect(plan.targetEntry.name).toBe('Lu Zhou')
    expect(plan.entries.map(entry => entry.name)).toEqual(['Lu Wentian', 'Su Wan', 'Gu Yan'])
    expect(plan.entries[1]?.relationships[0]).toEqual({ target: 'Lu Wentian', relation: '并肩知己' })
    expect(plan.entries[2]?.relationships[0]).toEqual({ target: 'Lu Wentian', relation: '眼中钉' })
  })
})

describe('relationship validation and planning', () => {
  it('rejects missing endpoints and case-insensitive self references before reading the roster', () => {
    expect(validateRelationshipInput('', '顾岩')).toEqual({ reason: 'missing_names' })
    expect(validateRelationshipInput('陆舟', '')).toEqual({ reason: 'missing_names' })
    expect(validateRelationshipInput('', '')).toEqual({ reason: 'missing_names' })
    expect(validateRelationshipInput('Lu Zhou', 'lu zhou')).toEqual({ reason: 'self_reference' })
    expect(validateRelationshipInput('陆舟', '顾岩')).toBeNull()
  })

  it('reports source, target and missing-relation errors in the historical order', () => {
    const roster = makeRoster()
    expect(planRelationshipUpdate(roster, {
      sourceName: '不存在',
      targetName: '也不存在',
      relation: '旧识',
      operation: 'add',
    })).toEqual({ ok: false, reason: 'source_not_found', sourceName: '不存在' })

    expect(planRelationshipUpdate(roster, {
      sourceName: '陆舟',
      targetName: '不存在',
      relation: '旧识',
      operation: 'add',
    })).toEqual({ ok: false, reason: 'target_not_found', targetName: '不存在' })

    expect(planRelationshipUpdate(roster, {
      sourceName: '苏绾',
      targetName: '顾岩',
      relation: '',
      operation: 'add',
    })).toEqual({ ok: false, reason: 'missing_relation' })
  })

  it('updates an existing relationship in place with the canonical target name', () => {
    const roster = makeRoster()
    const originalSource = roster[1]
    const originalRelationships = originalSource?.relationships

    const plan = planRelationshipUpdate(roster, {
      sourceName: '苏绾',
      targetName: '顾岩',
      relation: '宗门死敌，誓为师兄报仇',
      operation: 'add',
    })
    if (!plan.ok) throw new Error('expected relationship plan to succeed')

    expect(plan.sourceEntry).toBe(originalSource)
    expect(plan.targetEntry).toBe(roster[2])
    expect(plan.operation).toBe('add')
    expect(plan.entries[1]?.relationships).toEqual([
      { target: '陆舟', relation: '并肩知己，暗生情愫' },
      { target: '顾岩', relation: '宗门死敌，誓为师兄报仇' },
    ])
    expect(plan.entries[0]).toBe(roster[0])
    expect(plan.entries[2]).toBe(roster[2])
    expect(roster[1]?.relationships).toBe(originalRelationships)
    expect(originalRelationships?.[1]?.relation).toBe('暗中提防')
  })

  it('appends a new relationship and treats any non-remove operation as add/update', () => {
    const roster = makeRoster()
    const added = planRelationshipUpdate(roster, {
      sourceName: '顾岩',
      targetName: '苏绾',
      relation: '惺惺相惜',
      operation: 'add',
    })
    if (!added.ok) throw new Error('expected relationship plan to succeed')
    expect(added.entries[2]?.relationships).toEqual([
      { target: '陆舟', relation: '欲除之而后快的眼中钉' },
      { target: '苏绾', relation: '惺惺相惜' },
    ])

    const customOperation = planRelationshipUpdate(roster, {
      sourceName: '顾岩',
      targetName: '苏绾',
      relation: '自定义操作',
      operation: 'upsert',
    })
    if (!customOperation.ok) throw new Error('expected relationship plan to succeed')
    expect(customOperation.operation).toBe('upsert')
    expect(customOperation.entries[2]?.relationships[1]).toEqual({
      target: '苏绾',
      relation: '自定义操作',
    })
  })

  it('removes matching relationships for a remove operation without requiring a relation', () => {
    const roster = makeRoster()
    const plan = planRelationshipUpdate(roster, {
      sourceName: '陆舟',
      targetName: '顾岩',
      relation: '',
      operation: 'remove',
    })
    if (!plan.ok) throw new Error('expected relationship plan to succeed')
    expect(plan.entries[0]?.relationships).toEqual([
      { target: '苏绾', relation: '同门师妹，生死托付' },
    ])
    expect(plan.entries[1]).toBe(roster[1])
    expect(plan.operation).toBe('remove')
    expect(roster[0]?.relationships).toHaveLength(2)
  })

  it('matches endpoints and targets case-insensitively and stores the canonical target name', () => {
    const roster = makeLatinRoster()
    const plan = planRelationshipUpdate(roster, {
      sourceName: 'su wan',
      targetName: 'GU YAN',
      relation: '新关系',
      operation: 'add',
    })
    if (!plan.ok) throw new Error('expected relationship plan to succeed')
    expect(plan.sourceEntry.name).toBe('Su Wan')
    expect(plan.targetEntry.name).toBe('Gu Yan')
    expect(plan.entries[1]?.relationships).toEqual([
      { target: 'Lu Zhou', relation: '并肩知己' },
      { target: 'Gu Yan', relation: '新关系' },
    ])
  })
})

describe('create validation and planning', () => {
  it('rejects a duplicate name before checking relationship targets', () => {
    const roster = makeRoster()
    expect(planCreateEntry(roster, {
      name: '陆舟',
      relationships: [{ target: '虚无之人', relation: '仇人' }],
    }, '陆舟')).toEqual({ ok: false, reason: 'already_exists', name: '陆舟' })

    expect(planCreateEntry(makeLatinRoster(), { name: 'lu zhou' }, 'lu zhou')).toEqual({
      ok: false,
      reason: 'already_exists',
      name: 'lu zhou',
    })
  })

  it('rejects a relationship target missing from the existing roster', () => {
    expect(planCreateEntry(makeRoster(), {
      name: '新角色',
      relationships: [{ target: ' 虚无之人 ', relation: '仇人' }],
    }, '新角色')).toEqual({
      ok: false,
      reason: 'relationship_target_not_found',
      target: '虚无之人',
    })
  })

  it('normalizes a new character and checks relationship targets against existing names', () => {
    const roster = makeRoster()
    const plan = planCreateEntry(roster, {
      name: ' 白浅浅 ',
      role: 'supporting',
      gender: ' 女 ',
      age: 16,
      abilities: ' 御兽通灵 ',
      relationships: [{ target: ' 陆舟 ', relation: ' 被解救的灵狐族少女 ' }],
      currentState: { location: ' 落日森林 ', updatedAtChapter: 3 },
    }, '白浅浅')
    if (!plan.ok) throw new Error('expected create plan to succeed')

    expect(plan.entry).toMatchObject({
      name: '白浅浅',
      role: 'supporting',
      gender: '女',
      age: '16',
      abilities: '御兽通灵',
      relationships: [{ target: '陆舟', relation: '被解救的灵狐族少女' }],
      currentState: {
        location: '落日森林',
        powerLevel: '',
        physicalState: '',
        mentalState: '',
        keyItems: '',
        recentEvents: '',
        updatedAtChapter: 3,
      },
    })
    expect(roster.map(entry => entry.name)).toEqual(['陆舟', '苏绾', '顾岩'])
  })

  it('accepts an existing relationship target case-insensitively and keeps the trimmed input target', () => {
    const plan = planCreateEntry(makeLatinRoster(), {
      name: 'New Ally',
      relationships: [{ target: ' lu zhou ', relation: ' 盟友 ' }],
    }, 'New Ally')
    if (!plan.ok) throw new Error('expected create plan to succeed')
    expect(plan.entry.relationships).toEqual([{ target: 'lu zhou', relation: '盟友' }])
    expect('currentState' in plan.entry).toBe(false)
  })
})

describe('batch_create validation and planning', () => {
  it('recognizes only non-empty arrays as a batch list', () => {
    expect(isNonEmptyBatchList(undefined)).toBe(false)
    expect(isNonEmptyBatchList(null)).toBe(false)
    expect(isNonEmptyBatchList([])).toBe(false)
    expect(isNonEmptyBatchList('characters')).toBe(false)
    expect(isNonEmptyBatchList({ name: '甲' })).toBe(false)
    expect(isNonEmptyBatchList([{ name: '甲' }])).toBe(true)
  })

  it('rejects empty names and duplicates within the batch or existing roster', () => {
    const roster = makeRoster()
    expect(planBatchCreate(roster, [{ name: '   ' }])).toEqual({ ok: false, reason: 'empty_name' })
    expect(planBatchCreate(roster, [{ name: '甲' }, { name: ' 甲 ' }])).toEqual({
      ok: false,
      reason: 'duplicate_name',
      name: '甲',
    })
    expect(planBatchCreate(roster, [{ name: '陆舟' }])).toEqual({
      ok: false,
      reason: 'duplicate_name',
      name: '陆舟',
    })
    expect(planBatchCreate(makeLatinRoster(), [{ name: 'lu zhou' }])).toEqual({
      ok: false,
      reason: 'duplicate_name',
      name: 'lu zhou',
    })
  })

  it('checks every item name and duplicate before checking relationship closure', () => {
    const plan = planBatchCreate(makeRoster(), [
      { name: '甲', relationships: [{ target: 'Nobody', relation: '仇人' }] },
      { name: '   ' },
    ])
    expect(plan).toEqual({ ok: false, reason: 'empty_name' })
  })

  it('rejects a relationship target outside both the existing roster and the batch', () => {
    expect(planBatchCreate(makeRoster(), [
      { name: ' 新人甲 ', relationships: [{ target: ' 虚无之人 ', relation: ' 仇人 ' }] },
    ])).toEqual({
      ok: false,
      reason: 'relationship_target_not_found',
      entryName: '新人甲',
      target: '虚无之人',
    })
  })

  it('creates a batch with intra-batch and existing-roster relationships in input order', () => {
    const roster = makeRoster()
    const plan = planBatchCreate(roster, [
      {
        name: ' 万剑一 ',
        role: 'supporting',
        background: ' 万剑宗掌门 ',
        relationships: [
          { target: ' 萧晨 ', relation: ' 大弟子 ' },
          { target: ' 陆舟 ', relation: ' 旧识 ' },
        ],
      },
      {
        name: '萧晨',
        role: 'supporting',
        relationships: [{ target: ' 万剑一 ', relation: ' 恩师 ' }],
      },
    ])
    if (!plan.ok) throw new Error('expected batch plan to succeed')

    expect(plan.entries.map(entry => entry.name)).toEqual(['万剑一', '萧晨'])
    expect(plan.entries[0]).toMatchObject({
      name: '万剑一',
      role: 'supporting',
      background: '万剑宗掌门',
      relationships: [
        { target: '萧晨', relation: '大弟子' },
        { target: '陆舟', relation: '旧识' },
      ],
    })
    expect(plan.entries[1]?.relationships).toEqual([{ target: '万剑一', relation: '恩师' }])
    expect(roster).toHaveLength(3)
    expect(roster.some(entry => entry.name === '万剑一')).toBe(false)
  })

  it('accepts existing-roster relationship targets case-insensitively and keeps the trimmed input target', () => {
    const plan = planBatchCreate(makeLatinRoster(), [
      {
        name: 'New Ally',
        relationships: [{ target: ' lu zhou ', relation: ' 盟友 ' }],
      },
    ])
    if (!plan.ok) throw new Error('expected batch plan to succeed')
    expect(plan.entries[0]?.relationships).toEqual([{ target: 'lu zhou', relation: '盟友' }])
  })
})

describe('delete validation and planning', () => {
  it('reports a missing character', () => {
    expect(planDeleteEntry(makeRoster(), '不存在')).toEqual({
      ok: false,
      reason: 'not_found',
      name: '不存在',
    })
  })

  it('removes the character and cleans incoming relationships without mutating the roster', () => {
    const roster = makeRoster()
    const plan = planDeleteEntry(roster, '顾岩')
    if (!plan.ok) throw new Error('expected delete plan to succeed')

    expect(plan.deletedEntry).toBe(roster[2])
    expect(plan.entries.map(entry => entry.name)).toEqual(['陆舟', '苏绾'])
    expect(plan.entries[0]?.relationships).toEqual([
      { target: '苏绾', relation: '同门师妹，生死托付' },
    ])
    expect(plan.entries[1]?.relationships).toEqual([
      { target: '陆舟', relation: '并肩知己，暗生情愫' },
    ])
    expect(roster.map(entry => entry.name)).toEqual(['陆舟', '苏绾', '顾岩'])
    expect(roster[0]?.relationships).toHaveLength(2)
    expect(roster[1]?.relationships).toHaveLength(2)
  })

  it('matches the deleted character and incoming relationship targets case-insensitively', () => {
    const roster = makeLatinRoster()
    roster[0]!.relationships[0] = { target: 'SU WAN', relation: '同门师妹' }
    const plan = planDeleteEntry(roster, 'su wan')
    if (!plan.ok) throw new Error('expected delete plan to succeed')
    expect(plan.deletedEntry.name).toBe('Su Wan')
    expect(plan.entries.map(entry => entry.name)).toEqual(['Lu Zhou', 'Gu Yan'])
    expect(plan.entries[0]?.relationships).toEqual([{ target: 'Gu Yan', relation: '宿敌' }])
    expect(plan.entries[1]?.relationships).toEqual([{ target: 'Lu Zhou', relation: '眼中钉' }])
  })
})

describe('update validation and planning', () => {
  it('reports a missing character with the requested name', () => {
    expect(planUpdateEntry(makeRoster(), { motivation: '新动机' }, '不存在')).toEqual({
      ok: false,
      reason: 'not_found',
      name: '不存在',
    })
  })

  it('plans a partial profile and inherited state update without mutating prior entries', () => {
    const roster = makeRoster()
    const originalTarget = roster[0]
    const originalState = originalTarget?.currentState
    const plan = planUpdateEntry(roster, {
      motivation: ' 新的核心欲望：守护青云宗 ',
      age: 30,
      notes: '   ',
      state_patch: {
        location: ' 黑雾森林深处 ',
        physicalState: ' 左臂受暗器划伤 ',
      },
      chapter_number: 10,
    }, '陆舟')
    if (!plan.ok) throw new Error('expected update plan to succeed')

    expect(plan.previousEntry).toBe(originalTarget)
    expect(plan.previousEntry.motivation).toBe('查明师尊失踪真相，重登道巅')
    expect(plan.previousEntry.currentState).toBe(originalState)
    expect(plan.updatedEntry).toMatchObject({
      name: '陆舟',
      motivation: '新的核心欲望：守护青云宗',
      age: '30',
      notes: '',
      abilities: '虚灵剑诀，识微通幽',
    })
    expect(plan.updatedEntry.currentState).toEqual({
      ...originalState,
      location: '黑雾森林深处',
      physicalState: '左臂受暗器划伤',
      updatedAtChapter: 10,
    })
    expect(plan.entries[0]).toBe(plan.updatedEntry)
    expect(plan.entries[1]).toBe(roster[1])
    expect(plan.entries[2]).toBe(roster[2])
    expect(roster[0]).toBe(originalTarget)
    expect(originalState?.location).toBe('外门灵药圃')
    expect(originalState?.physicalState).toBe('健康')
    expect(originalState?.updatedAtChapter).toBe(1)
  })

  it('finds the target case-insensitively and builds a default state when the character had none', () => {
    const roster = makeLatinRoster()
    const plan = planUpdateEntry(roster, {
      role: 'antagonist',
      state_patch: { location: ' 黑雾森林 ' },
      chapter_number: 6,
    }, 'GU YAN')
    if (!plan.ok) throw new Error('expected update plan to succeed')

    expect(plan.previousEntry.name).toBe('Gu Yan')
    expect(plan.previousEntry.currentState).toBeUndefined()
    expect(plan.updatedEntry.name).toBe('Gu Yan')
    expect(plan.updatedEntry.role).toBe('antagonist')
    expect(plan.updatedEntry.currentState).toEqual({
      location: '黑雾森林',
      powerLevel: '',
      physicalState: '',
      mentalState: '',
      keyItems: '',
      recentEvents: '',
      updatedAtChapter: 6,
    })
    expect(plan.entries[0]).toBe(roster[0])
    expect(plan.entries[1]).toBe(roster[1])
    expect(roster[2]?.currentState).toBeUndefined()
  })
})
