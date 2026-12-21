import type {
  CharacterRosterCharacterState,
  CharacterRosterCommitRequest,
  CharacterRosterEntry,
  CharacterRosterRole,
} from '../../../../../../src/shared/character-roster'
import { defaultCharacterStance } from '../../../../../../src/shared/character-stance'
import type { FinalizedSourceIdentity } from '../../../../../../src/shared/finalized-continuity'

export function state(
  overrides: Partial<CharacterRosterCharacterState> = {},
): CharacterRosterCharacterState {
  return {
    location: '',
    powerLevel: '',
    physicalState: '',
    mentalState: '',
    keyItems: '',
    recentEvents: '',
    updatedAtChapter: 1,
    ...overrides,
  }
}

export function entry(
  name: string,
  overrides: Partial<CharacterRosterEntry> = {},
): CharacterRosterEntry {
  return {
    name,
    role: 'supporting',
    stance: 'aligned',
    gender: '女',
    age: '二十岁',
    appearance: '青衫',
    personality: '冷静',
    background: '游侠',
    abilities: '剑术',
    motivation: '寻亲',
    relationships: [],
    arc: '学会信任',
    notes: '',
    ...overrides,
  }
}

export function roleEntry(name: string, role: CharacterRosterRole, overrides: Partial<CharacterRosterEntry> = {}) {
  return entry(name, { role, stance: defaultCharacterStance(role), ...overrides })
}

export function commitRequest(
  overrides: Partial<CharacterRosterCommitRequest> = {},
): CharacterRosterCommitRequest {
  return {
    operationId: 'roster-commit-001',
    expectedRevision: 0,
    schemaVersion: 1,
    intent: 'initialize',
    entries: [
      entry('林舟', {
        role: 'protagonist',
        gender: '男',
        age: '十八岁',
        appearance: '灰袍少年',
        personality: '克制',
        background: '铁砧镇学徒',
        abilities: '锻造',
        motivation: '守住家人',
        relationships: [{ target: '苏绾', relation: '师徒' }],
        arc: '从学徒成长为守护者',
        notes: '左手有旧伤',
      }),
      entry('苏绾', {
        relationships: [{ target: '林舟', relation: '师徒' }],
      }),
    ],
    ...overrides,
  }
}

export function finalizedSource(draftId = 2, chapterNumber = 2): FinalizedSourceIdentity {
  return {
    draftId,
    finalizationId: `finalization-${draftId}`,
    chapterNumber,
    contentHash: String(draftId).padStart(64, '0'),
  }
}
