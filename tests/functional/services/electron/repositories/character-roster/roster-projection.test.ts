import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'

import type { CharacterData } from '../../../../../../electron/repositories/character-repository'
import {
  canonicalRosterEntries,
  characterFromEntry,
  entryFromCharacter,
  hashRosterText,
  renderCharacterRosterMarkdown,
  rosterFactHash,
  sortedRosterEntries,
} from '../../../../../../electron/repositories/character-roster/roster-projection'
import { entry, roleEntry, state } from './roster-fixtures'

function character(overrides: Partial<CharacterData> = {}): CharacterData {
  return {
    name: '林舟',
    role: 'protagonist',
    gender: '',
    age: '',
    appearance: '',
    personality: '',
    background: '',
    abilities: '',
    motivation: '',
    relationships: '',
    arc: '',
    notes: '',
    ...overrides,
  }
}

describe('character roster projection helpers', () => {
  it('canonicalizes entry, relationship and name ordering without mutating inputs', () => {
    const first = entry('Bravo', {
      notes: 'keep',
      relationships: [
        { target: 'Zed', relation: 'r2' },
        { target: 'Alpha', relation: 'r2' },
        { target: 'Alpha', relation: 'r1' },
      ],
    })
    const second = entry('Alpha')
    const originalRelationships = [...first.relationships]
    const input = [first, second]

    const canonical = canonicalRosterEntries(input)

    expect(canonical.map(item => item.name)).toEqual(['Alpha', 'Bravo'])
    expect(canonical[0]).not.toBe(second)
    expect(canonical[1]).toMatchObject({
      name: 'Bravo',
      notes: 'keep',
      relationships: [
        { target: 'Alpha', relation: 'r1' },
        { target: 'Alpha', relation: 'r2' },
        { target: 'Zed', relation: 'r2' },
      ],
    })
    expect(input).toEqual([first, second])
    expect(first.relationships).toEqual(originalRelationships)
    expect(canonical[1]?.relationships).not.toBe(first.relationships)
  })

  it('按 UTF-8 编码文本并计算 SHA-256 哈希，生成不受条目顺序影响的事实摘要', () => {
    expect(hashRosterText('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad')
    expect(hashRosterText('角色图谱')).toBe(
      createHash('sha256').update('角色图谱', 'utf8').digest('hex'),
    )

    const first = entry('Alpha', {
      relationships: [{ target: 'Bravo', relation: '同伴' }],
      currentState: state({ location: '港口', updatedAtChapter: 2 }),
    })
    const second = entry('Bravo', {
      relationships: [{ target: 'Alpha', relation: '同伴' }],
    })
    const expected = createHash('sha256')
      .update(JSON.stringify(canonicalRosterEntries([first, second]).map(({ stance: _stance, ...entry }) => entry)), 'utf8')
      .digest('hex')

    expect(rosterFactHash([first, second])).toBe(expected)
    expect(rosterFactHash([second, first])).toBe(expected)
    expect(rosterFactHash([
      { ...first, relationships: [...first.relationships].reverse() },
      { ...second, relationships: [...second.relationships].reverse() },
    ])).toBe(expected)
    expect(rosterFactHash([{ ...first, currentState: state({ location: '山庄', updatedAtChapter: 2 }) }, second]))
      .not.toBe(expected)
    expect(rosterFactHash([{ ...first, currentState: state({ location: '港口', updatedAtChapter: 2, provenance: { location: { kind: 'author', chapterNumber: 2 } } }) }, second]))
      .not.toBe(expected)
    expect(rosterFactHash([{ ...first, stance: 'opposed' }, second])).not.toBe(expected)
  })

  it('orders snapshot entries by role then name without mutating the input', () => {
    const entries = [
      roleEntry('Extra B', 'minor'),
      roleEntry('Hero', 'protagonist'),
      roleEntry('Rival', 'antagonist'),
      roleEntry('Ally', 'supporting'),
      roleEntry('Extra A', 'minor'),
    ]
    const original = entries.map(item => item.name)

    expect(sortedRosterEntries(entries).map(item => item.name))
      .toEqual(['Hero', 'Ally', 'Rival', 'Extra A', 'Extra B'])
    expect(entries.map(item => item.name)).toEqual(original)
    expect(sortedRosterEntries([])).toEqual([])
  })

  it('maps structured character cards to normalized roster entries', () => {
    const currentState = state({ location: '码头', updatedAtChapter: 3 })
    const mapped = entryFromCharacter(character({
      role: 'villain' as never,
      gender: '男',
      age: '18',
      relationships: JSON.stringify([
        { target: 'Zed', relation: 'r2' },
        { target: 'Alpha', relation: 'r1' },
        { target: 'Alpha', relation: 'r2' },
      ]),
      currentState,
    }))

    expect(mapped).toEqual({
      name: '林舟',
      role: 'antagonist',
      stance: 'opposed',
      gender: '男',
      age: '18',
      appearance: '',
      personality: '',
      background: '',
      abilities: '',
      motivation: '',
      relationships: [
        { target: 'Alpha', relation: 'r1' },
        { target: 'Alpha', relation: 'r2' },
        { target: 'Zed', relation: 'r2' },
      ],
      arc: '',
      notes: '',
      currentState,
    })
    expect(mapped).not.toHaveProperty('legacyRelationshipNotes')
  })

  it('keeps only genuinely free-text or malformed relationships as legacy notes', () => {
    const freeText = entryFromCharacter(character({ relationships: '师徒：林舟与苏绾' }))
    expect(freeText.relationships).toEqual([])
    expect(freeText.legacyRelationshipNotes).toBe('师徒：林舟与苏绾')
    expect(freeText.role).toBe('protagonist')

    const malformed = entryFromCharacter(character({
      role: 'unknown-role' as never,
      relationships: '[{"target":"Ally","relation":"同伴"}, "oops"]',
    }))
    expect(malformed.role).toBe('supporting')
    expect(malformed.relationships).toEqual([])
    expect(malformed.legacyRelationshipNotes).toBe('[{"target":"Ally","relation":"同伴"}, "oops"]')

    for (const structured of ['', '[]', JSON.stringify([{ target: 'Ally', relation: '同伴' }])]) {
      const mapped = entryFromCharacter(character({ relationships: structured }))
      expect(mapped).not.toHaveProperty('legacyRelationshipNotes')
    }
  })

  it('maps roster entries back to persisted character cards while preserving legacy relationship evidence', () => {
    const structured = entry('林舟', {
      role: 'protagonist',
      relationships: [{ target: '苏绾', relation: '师徒' }],
      currentState: state({ location: '港口', updatedAtChapter: 2 }),
    })
    expect(characterFromEntry(structured)).toEqual({
      name: '林舟',
      role: 'protagonist',
      stance: 'aligned',
      gender: '女',
      age: '二十岁',
      appearance: '青衫',
      personality: '冷静',
      background: '游侠',
      abilities: '剑术',
      motivation: '寻亲',
      relationships: '[{"target":"苏绾","relation":"师徒"}]',
      arc: '学会信任',
      notes: '',
      currentState: structured.currentState,
    })

    const legacy = entry('林舟', {
      relationships: [{ target: '苏绾', relation: '师徒' }],
      legacyRelationshipNotes: '  作者手写的旧关系备注  ',
    })
    expect(characterFromEntry(legacy).relationships).toBe('  作者手写的旧关系备注  ')

    const whitespaceOnly = entry('林舟', {
      relationships: [{ target: '苏绾', relation: '师徒' }],
      legacyRelationshipNotes: '   ',
    })
    expect(characterFromEntry(whitespaceOnly).relationships).toBe('[{"target":"苏绾","relation":"师徒"}]')
  })

  it('renders deterministic localized Markdown from structured entries only', () => {
    expect(renderCharacterRosterMarkdown([])).toBe('')

    const entries = [
      roleEntry('苏绾', 'supporting', {
        gender: '女', age: '二十六岁', appearance: '青衣', personality: '冷静',
        background: '游侠', abilities: '剑术', motivation: '还债', arc: '学会托付',
        notes: '', relationships: [{ target: '林舟', relation: '师徒' }],
      }),
      roleEntry('林舟', 'protagonist', {
        gender: '男', age: '十八岁', appearance: '灰袍', personality: '克制',
        background: '学徒', abilities: '锻造', motivation: '守家', arc: '成长',
        notes: '旧伤', legacyRelationshipNotes: '手写关系备注',
      }),
    ]

    expect(renderCharacterRosterMarkdown(entries)).toBe([
      '# 角色图谱',
      '',
      '## 主角：林舟',
      '- 性别：男',
      '- 年龄：十八岁',
      '- 外貌：灰袍',
      '- 性格：克制',
      '- 背景：学徒',
      '- 能力：锻造',
      '- 动机：守家',
      '- 弧光：成长',
      '- 备注：旧伤',
      '- 关系备注：手写关系备注',
      '',
      '## 配角：苏绾',
      '- 性别：女',
      '- 年龄：二十六岁',
      '- 外貌：青衣',
      '- 性格：冷静',
      '- 背景：游侠',
      '- 能力：剑术',
      '- 动机：还债',
      '- 弧光：学会托付',
      '- 关系：林舟（师徒）',
    ].join('\n'))

    const english = renderCharacterRosterMarkdown([
      roleEntry('Lin Zhou', 'minor', {
        gender: 'male',
        age: '18',
        appearance: 'plain clothes',
        personality: 'calm',
        background: 'harbor investigator',
        abilities: 'investigation',
        motivation: 'find the truth',
        arc: 'learns to trust',
        relationships: [{ target: 'Su Wan', relation: 'trusted ally' }],
        legacyRelationshipNotes: 'handwritten notes',
      }),
    ], 'en-US')
    expect(english).toContain('# Character graph')
    expect(english).toContain('## Minor character: Lin Zhou')
    expect(english).toContain('- Gender: male')
    expect(english).toContain('- Relationship: Su Wan (trusted ally)')
    expect(english).toContain('- Relationship notes: handwritten notes')
    expect(english).toContain('- Personality: calm')
    expect(english).not.toContain('# 角色图谱')
    expect(english).not.toMatch(/[\u3400-\u9fff]/u)
  })
})
