import { describe, expect, it } from 'vitest'

import { decodeBlueprintSemanticPayload } from '../../../../src/shared/blueprint-semantic-contract'
import {
  characterCardFromRosterEntry,
  characterRosterEntryFromCard,
} from '../../../../src/services/character-roster-client'
import { normalizeCharacterStance } from '../../../../src/shared/character-stance'
import type { CharacterData } from '../../../../src/shared/contracts/character'

function supportingCard(stance: CharacterData['stance']): CharacterData {
  return {
    name: '沈青',
    role: 'supporting',
    stance,
    gender: '',
    age: '',
    appearance: '',
    personality: '',
    background: '',
    abilities: '',
    motivation: '',
    relationships: '[]',
    arc: '',
    notes: '',
  }
}

describe('角色定位与立场在蓝图候选、名册读写和界面卡片之间共用同一套规则', () => {
  it('配角标成对立后，名册条目和角色卡来回转换仍保持对立', () => {
    const entry = characterRosterEntryFromCard(supportingCard('opposed'))
    expect(entry.stance).toBe('opposed')
    expect(characterCardFromRosterEntry(entry).stance).toBe('opposed')
  })

  it('蓝图里新提出的对立配角，确认后仍按同一立场规则归一', () => {
    const [blueprint] = decodeBlueprintSemanticPayload({
      blueprints: [{
        chapterNumber: 1,
        title: '夜探',
        role: '推进',
        purpose: '引出对立配角',
        keyEvents: '沈青现身',
        characters: ['沈青'],
        relationships: [],
        suspenseHook: '他站在哪一边',
        newCharacterCandidates: [{ name: '沈青', role: 'supporting', stance: '对立' }],
      }],
    }, [1])
    expect(blueprint.newCharacterCandidates).toEqual([
      { name: '沈青', role: 'supporting', stance: 'opposed' },
    ])
    expect(normalizeCharacterStance(blueprint.newCharacterCandidates[0]?.stance, 'supporting')).toBe('opposed')
  })
})
