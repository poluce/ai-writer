import { describe, expect, it } from 'vitest'

import {
  applyProfileUpdate,
  applyStatePatch,
  filterRosterEntries,
  findEntryByName,
  findReadTarget,
  namesEqual,
  normalizeCurrentState,
  normalizeEntryPayload,
  normalizeRelationshipList,
} from '../../../../../../../electron/pi/tools/manage-characters/input.ts'
import { makeEntry, makeState } from './fixtures'

describe('names and roster lookups', () => {
  it('compares names case-insensitively without trimming', () => {
    expect(namesEqual('陆舟', '陆舟')).toBe(true)
    expect(namesEqual('Lu Zhou', 'lu zhou')).toBe(true)
    expect(namesEqual('Lu Zhou', ' Lu Zhou')).toBe(false)
    expect(namesEqual('陆舟', '陆问天')).toBe(false)
  })

  it('finds entries by exact case-insensitive name', () => {
    const entries = [makeEntry({ name: 'Lu Zhou' }), makeEntry({ name: '苏绾', role: 'supporting' })]
    expect(findEntryByName(entries, 'lu zhou')?.name).toBe('Lu Zhou')
    expect(findEntryByName(entries, '苏绾')?.name).toBe('苏绾')
    expect(findEntryByName(entries, '不存在')).toBeUndefined()
  })

  it('prefers an exact read match and falls back to the first case-insensitive substring match', () => {
    const entries = [makeEntry({ name: '陆小舟' }), makeEntry({ name: '陆舟' })]
    expect(findReadTarget(entries, '陆舟')?.name).toBe('陆舟')
    expect(findReadTarget(entries, '小舟')?.name).toBe('陆小舟')
    expect(findReadTarget(entries, '舟')?.name).toBe('陆小舟')

    const latin = [makeEntry({ name: 'LuXiaozhou' }), makeEntry({ name: 'Lu Zhou' })]
    expect(findReadTarget(latin, 'lu zhou')?.name).toBe('Lu Zhou')
    expect(findReadTarget(latin, 'zhou')?.name).toBe('LuXiaozhou')
    expect(findReadTarget(latin, 'nobody')).toBeUndefined()
  })
})

describe('normalizeRelationshipList', () => {
  it('returns an empty list for non-array inputs', () => {
    for (const value of [undefined, null, 'text', 42, { target: '苏绾', relation: '同门' }]) {
      expect(normalizeRelationshipList(value)).toEqual([])
    }
  })

  it('trims both fields, stringifies values, and drops relationships with an empty target', () => {
    expect(normalizeRelationshipList([
      { target: ' 苏绾 ', relation: ' 同门师妹 ' },
      { target: '   ', relation: '无目标' },
      { relation: '缺少目标' },
      { target: '顾岩', relation: '   ' },
      { target: 5, relation: '数字目标' },
    ])).toEqual([
      { target: '苏绾', relation: '同门师妹' },
      { target: '顾岩', relation: '' },
      { target: '5', relation: '数字目标' },
    ])
  })
})

describe('normalizeCurrentState', () => {
  it('returns undefined for falsy or non-object values', () => {
    for (const value of [undefined, null, '', 0, false, 'state', 7, true]) {
      expect(normalizeCurrentState(value)).toBeUndefined()
    }
  })

  it('trims text fields and keeps the historical truthiness conversion', () => {
    expect(normalizeCurrentState({
      location: ' 外门灵药圃 ',
      powerLevel: 9,
      physicalState: 0,
      mentalState: true,
      keyItems: '   ',
      updatedAtChapter: 3,
    })).toEqual({
      location: '外门灵药圃',
      powerLevel: '9',
      physicalState: '',
      mentalState: 'true',
      keyItems: '',
      recentEvents: '',
      updatedAtChapter: 3,
    })
  })

  it.each([
    [undefined, 0],
    [null, 0],
    ['3', 0],
    [1.5, 0],
    [Number.NaN, 0],
    [Number.POSITIVE_INFINITY, 0],
    [Number.MAX_SAFE_INTEGER + 1, 0],
    [0, 0],
    [5, 5],
    [-2, -2],
  ])('coerces updatedAtChapter %j to %s', (updatedAtChapter, expected) => {
    expect(normalizeCurrentState({ updatedAtChapter })?.updatedAtChapter).toBe(expected)
  })
})

describe('normalizeEntryPayload', () => {
  it('fills trimmed defaults and omits currentState when none was supplied', () => {
    const entry = normalizeEntryPayload({ name: '  白浅浅  ' })
    expect(entry).toEqual({
      name: '白浅浅',
      role: 'supporting',
      stance: 'aligned',
      gender: '',
      age: '',
      appearance: '',
      personality: '',
      background: '',
      abilities: '',
      motivation: '',
      arc: '',
      notes: '',
      relationships: [],
    })
    expect('currentState' in entry).toBe(false)
  })

  it('normalizes every profile field, role aliases, numeric ages, relationships and state', () => {
    const entry = normalizeEntryPayload({
      name: ' 白浅浅 ',
      role: '反派',
      gender: ' 女 ',
      age: 16,
      appearance: ' 白衣 ',
      personality: ' 灵动 ',
      background: ' 灵狐族 ',
      abilities: ' 御兽通灵 ',
      motivation: ' 寻亲 ',
      arc: ' 成长 ',
      notes: ' 伏笔 ',
      relationships: [
        { target: ' 陆舟 ', relation: ' 被解救的灵狐族少女 ' },
        { target: '  ', relation: '忽略' },
      ],
      currentState: {
        location: ' 落日森林 ',
        powerLevel: ' 炼气四层 ',
        physicalState: ' 轻伤 ',
        mentalState: ' 警惕 ',
        keyItems: ' 灵笛 ',
        recentEvents: ' 初遇陆舟 ',
        updatedAtChapter: 3,
      },
    })
    expect(entry).toEqual({
      name: '白浅浅',
      role: 'antagonist',
      stance: 'opposed',
      gender: '女',
      age: '16',
      appearance: '白衣',
      personality: '灵动',
      background: '灵狐族',
      abilities: '御兽通灵',
      motivation: '寻亲',
      arc: '成长',
      notes: '伏笔',
      relationships: [{ target: '陆舟', relation: '被解救的灵狐族少女' }],
      currentState: {
        location: '落日森林',
        powerLevel: '炼气四层',
        physicalState: '轻伤',
        mentalState: '警惕',
        keyItems: '灵笛',
        recentEvents: '初遇陆舟',
        updatedAtChapter: 3,
      },
    })
  })

  it('keeps an explicit empty state object but skips null or non-object state values', () => {
    const emptyState = normalizeEntryPayload({ name: '甲', currentState: {} })
    expect(emptyState.currentState).toEqual({
      location: '',
      powerLevel: '',
      physicalState: '',
      mentalState: '',
      keyItems: '',
      recentEvents: '',
      updatedAtChapter: 0,
    })

    for (const currentState of [null, undefined, '', 'state', 3]) {
      const entry = normalizeEntryPayload({ name: '甲', currentState })
      expect('currentState' in entry).toBe(false)
    }
  })
})

describe('applyStatePatch', () => {
  it('inherits every unmentioned field, trims provided fields and applies chapter_number', () => {
    const existingState = makeState({
      provenance: { location: { kind: 'author', chapterNumber: 1 } },
    })
    const nextState = applyStatePatch(existingState, {
      location: ' 黑雾森林深处 ',
      physicalState: ' 左臂受暗器划伤 ',
    }, 10)

    expect(nextState).toEqual({
      ...existingState,
      location: '黑雾森林深处',
      physicalState: '左臂受暗器划伤',
      updatedAtChapter: 10,
    })
    expect(nextState).not.toBe(existingState)
    expect(nextState.provenance).toEqual(existingState.provenance)
    expect(existingState.location).toBe('外门灵药圃')
    expect(existingState.physicalState).toBe('健康')
    expect(existingState.updatedAtChapter).toBe(1)
  })

  it('applies chapter precedence: patch.updatedAtChapter > chapter_number > previous chapter', () => {
    const existingState = makeState({ updatedAtChapter: 2 })
    expect(applyStatePatch(existingState, { location: '甲', updatedAtChapter: 7 }, 10).updatedAtChapter).toBe(7)
    expect(applyStatePatch(existingState, { location: '甲' }, 10).updatedAtChapter).toBe(10)
    expect(applyStatePatch(existingState, { location: '甲' }).updatedAtChapter).toBe(2)
    expect(applyStatePatch(existingState, { updatedAtChapter: 0 }, 10).updatedAtChapter).toBe(0)
  })

  it('builds a default empty state when the character had none', () => {
    expect(applyStatePatch(undefined, {
      mentalState: ' 动摇 ',
      physicalState: 5,
    }, 4)).toEqual({
      location: '',
      powerLevel: '',
      physicalState: '5',
      mentalState: '动摇',
      keyItems: '',
      recentEvents: '',
      updatedAtChapter: 4,
    })
  })

  it('clears a field when the patch explicitly supplies an empty or whitespace value', () => {
    const existingState = makeState()
    const nextState = applyStatePatch(existingState, { location: '   ', keyItems: '' })
    expect(nextState.location).toBe('')
    expect(nextState.keyItems).toBe('')
    expect(nextState.powerLevel).toBe('炼气期九层')
  })
})

describe('applyProfileUpdate', () => {
  it('applies a partial update, trims values and leaves unspecified fields and the original entry untouched', () => {
    const existing = makeEntry({
      relationships: [{ target: '苏绾', relation: '同门师妹' }],
    })
    const originalRelationships = existing.relationships
    const originalState = existing.currentState

    const updated = applyProfileUpdate(existing, {
      motivation: '  新的核心欲望：守护青云宗  ',
      age: 21,
      notes: '   ',
      relationships: [
        { target: ' 苏绾 ', relation: ' 并肩知己 ' },
        { target: ' 顾岩 ', relation: ' 宿敌 ' },
      ],
    })

    expect(updated.motivation).toBe('新的核心欲望：守护青云宗')
    expect(updated.age).toBe('21')
    expect(updated.notes).toBe('')
    expect(updated.abilities).toBe(existing.abilities)
    expect(updated.role).toBe(existing.role)
    expect(updated.relationships).toEqual([
      { target: '苏绾', relation: '并肩知己' },
      { target: '顾岩', relation: '宿敌' },
    ])
    expect(updated.currentState).toEqual(originalState)
    expect(updated).not.toBe(existing)

    expect(existing.motivation).toBe('查明师尊失踪真相，重登道巅')
    expect(existing.age).toBe('20')
    expect(existing.notes).toBe('身怀神秘残损铜戒')
    expect(existing.relationships).toBe(originalRelationships)
    expect(originalRelationships).toEqual([{ target: '苏绾', relation: '同门师妹' }])
  })

  it('normalizes a truthy role and ignores a falsy role', () => {
    const existing = makeEntry({ role: 'supporting' })
    expect(applyProfileUpdate(existing, { role: 'villain' }).role).toBe('antagonist')
    expect(applyProfileUpdate(existing, { role: ' 主角 ' }).role).toBe('protagonist')
    expect(applyProfileUpdate(existing, { role: '未知定位' }).role).toBe('supporting')
    expect(applyProfileUpdate(existing, { role: '' }).role).toBe('supporting')
    expect(applyProfileUpdate(existing, { role: undefined }).role).toBe('supporting')
  })

  it('trims and applies every profile string field', () => {
    const updated = applyProfileUpdate(makeEntry(), {
      gender: ' 女 ',
      age: ' 18 ',
      appearance: ' 新外貌 ',
      personality: ' 新性格 ',
      background: ' 新背景 ',
      abilities: ' 新能力 ',
      motivation: ' 新动机 ',
      arc: ' 新弧光 ',
      notes: ' 新备忘 ',
    })
    expect(updated).toMatchObject({
      gender: '女',
      age: '18',
      appearance: '新外貌',
      personality: '新性格',
      background: '新背景',
      abilities: '新能力',
      motivation: '新动机',
      arc: '新弧光',
      notes: '新备忘',
    })
  })

  it('inherits state through state_patch and chapter_number without mutating the original state', () => {
    const existing = makeEntry()
    const originalState = existing.currentState
    const updated = applyProfileUpdate(existing, {
      state_patch: {
        location: ' 黑雾森林 ',
        physicalState: ' 左臂受伤 ',
      },
      chapter_number: 10,
    })

    expect(updated.currentState).toEqual({
      ...originalState,
      location: '黑雾森林',
      physicalState: '左臂受伤',
      updatedAtChapter: 10,
    })
    expect(updated.currentState).not.toBe(originalState)
    expect(originalState).toEqual(makeState())
  })

  it('uses currentState as the patch fallback and prefers state_patch when both are present', () => {
    const existing = makeEntry()

    const fallback = applyProfileUpdate(existing, {
      currentState: { mentalState: ' 动摇 ' },
      chapter_number: 4,
    })
    expect(fallback.currentState?.mentalState).toBe('动摇')
    expect(fallback.currentState?.location).toBe('外门灵药圃')
    expect(fallback.currentState?.updatedAtChapter).toBe(4)

    const preferred = applyProfileUpdate(existing, {
      state_patch: { location: ' 新地点 ', updatedAtChapter: 7 },
      currentState: { location: ' 被忽略 ' },
      chapter_number: 4,
    })
    expect(preferred.currentState?.location).toBe('新地点')
    expect(preferred.currentState?.updatedAtChapter).toBe(7)

    const emptyPatch = applyProfileUpdate(existing, {
      state_patch: {},
      currentState: { location: ' 被忽略 ' },
      chapter_number: 5,
    })
    expect(emptyPatch.currentState?.location).toBe('外门灵药圃')
    expect(emptyPatch.currentState?.updatedAtChapter).toBe(5)
  })
})

describe('filterRosterEntries', () => {
  const roster = [
    makeEntry(),
    makeEntry({
      name: '苏绾',
      role: 'supporting',
      personality: '聪慧敏锐，外柔内刚',
      background: '天枢峰长者之女',
      abilities: '回春灵术，幻音弄尘',
      motivation: '护得陆舟周全',
      notes: '暗中替陆舟打探内门风声',
      relationships: [],
    }),
    makeEntry({
      name: '顾岩',
      role: 'antagonist',
      personality: '狠辣专横，城府极深',
      background: '宗门执法堂首席长老',
      abilities: '幽冥血爪，化血神功',
      motivation: '斩草除根',
      notes: '怀疑秘境惨案与他有关',
      relationships: [],
    }),
  ]

  it('filters by a normalized role alias or canonical role', () => {
    expect(filterRosterEntries(roster, { role: '反派' }).map(entry => entry.name)).toEqual(['顾岩'])
    expect(filterRosterEntries(roster, { role: 'antagonist' }).map(entry => entry.name)).toEqual(['顾岩'])
    expect(filterRosterEntries(roster, { role: 'supporting' }).map(entry => entry.name)).toEqual(['苏绾'])
    expect(filterRosterEntries(roster, { role: 'minor' })).toEqual([])
  })

  it('filters by stance relative to the protagonist', () => {
    const withOpposedSupport = [
      ...roster,
      makeEntry({ name: '沈青', role: 'supporting', stance: 'opposed' }),
    ]
    expect(filterRosterEntries(withOpposedSupport, { stance: 'opposed' }).map(entry => entry.name))
      .toEqual(['顾岩', '沈青'])
    expect(filterRosterEntries(withOpposedSupport, { stance: '同侧' }).map(entry => entry.name))
      .toEqual(['陆舟', '苏绾'])
  })

  it('searches keyword across name, personality, background, abilities, motivation and notes only', () => {
    expect(filterRosterEntries(roster, { keyword: '执法堂' }).map(entry => entry.name)).toEqual(['顾岩'])
    expect(filterRosterEntries(roster, { keyword: '回春' }).map(entry => entry.name)).toEqual(['苏绾'])
    expect(filterRosterEntries(roster, { keyword: '铜戒' }).map(entry => entry.name)).toEqual(['陆舟'])
    expect(filterRosterEntries(roster, { keyword: '心志' }).map(entry => entry.name)).toEqual(['陆舟'])
    expect(filterRosterEntries(roster, { keyword: '重登' }).map(entry => entry.name)).toEqual(['陆舟'])
    expect(filterRosterEntries(roster, { keyword: ' 苏 ' }).map(entry => entry.name)).toEqual(['苏绾'])
    // Relationship text is not part of keyword search, but a motivation that
    // mentions another character is.
    expect(filterRosterEntries(roster, { keyword: '陆舟' }).map(entry => entry.name)).toEqual(['陆舟', '苏绾'])
    expect(filterRosterEntries(roster, { keyword: '执法堂主' })).toEqual([])
  })

  it('combines role and keyword filters and returns a fresh array when unfiltered', () => {
    expect(filterRosterEntries(roster, { role: 'antagonist', keyword: '回春' })).toEqual([])
    expect(filterRosterEntries(roster, { role: 'supporting', keyword: '回春' }).map(entry => entry.name)).toEqual(['苏绾'])

    const unfiltered = filterRosterEntries(roster, {})
    expect(unfiltered).toEqual(roster)
    expect(unfiltered).not.toBe(roster)
    // Whitespace keyword is truthy and normalizes to an empty substring match.
    expect(filterRosterEntries(roster, { keyword: '   ' })).toHaveLength(3)
  })
})
