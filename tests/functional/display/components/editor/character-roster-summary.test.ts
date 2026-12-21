import { describe, expect, it } from 'vitest'

import { buildCharacterRosterSummary } from '../../../../../src/components/editor/character-roster-summary'
import type { CharacterRosterEntry } from '../../../../../src/shared/character-roster'

function entry(
  name: string,
  overrides: Partial<CharacterRosterEntry> = {},
): CharacterRosterEntry {
  return {
    name,
    role: 'supporting',
    stance: 'aligned',
    gender: '',
    age: '',
    appearance: '很长的外貌描写不应出现在总结里',
    personality: '',
    background: '很长的背景故事不应整段出现在总结里',
    abilities: '',
    motivation: '守住山门',
    relationships: [],
    arc: '',
    notes: '',
    ...overrides,
  }
}

describe('故事架构人物总结只保留格局', () => {
  it('按角色定位分组，并用动机作为一句定位，不展开完整档案', () => {
    const summary = buildCharacterRosterSummary([
      entry('林照', { role: 'protagonist', motivation: '查明师门旧案' }),
      entry('沈砚', { role: 'antagonist', motivation: '', background: '外门执事，暗中夺权' }),
    ])

    expect(summary.total).toBe(2)
    expect(summary.counts).toEqual({
      protagonist: 1,
      supporting: 0,
      antagonist: 1,
      minor: 0,
    })
    expect(summary.groups.map(group => group.role)).toEqual(['protagonist', 'antagonist'])
    expect(summary.groups[0]?.people[0]).toMatchObject({
      name: '林照',
      positioning: '查明师门旧案',
    })
    expect(summary.groups[1]?.people[0]?.positioning).toBe('外门执事，暗中夺权')
    expect(JSON.stringify(summary)).not.toContain('很长的外貌描写')
  })

  it('总结不收录人物关系名单', () => {
    const summary = buildCharacterRosterSummary([
      entry('顾晨', {
        role: 'protagonist',
        relationships: [
          { target: '唐晓峰', relation: '互利共赢的创业合伙人' },
          { target: '唐晓峰', relation: '合伙人共赴中关村采买硬件' },
          { target: '高远', relation: '同寝兄弟' },
        ],
      }),
    ])

    expect(summary.groups[0]?.people[0]).toEqual({
      name: '顾晨',
      role: 'protagonist',
      positioning: '守住山门',
    })
    expect(JSON.stringify(summary)).not.toContain('唐晓峰')
    expect(JSON.stringify(summary)).not.toContain('高远')
  })
})
