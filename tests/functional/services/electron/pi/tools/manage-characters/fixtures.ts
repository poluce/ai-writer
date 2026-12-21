import type {
  CharacterRosterCharacterState,
  CharacterRosterEntry,
} from '../../../../../../../src/shared/character-roster'

export function makeState(
  overrides: Partial<CharacterRosterCharacterState> = {},
): CharacterRosterCharacterState {
  return {
    location: '外门灵药圃',
    powerLevel: '炼气期九层',
    physicalState: '健康',
    mentalState: '冷静笃定',
    keyItems: '锈迹铁剑、半块残缺古玉',
    recentEvents: '在药园击退外门挑衅弟子',
    updatedAtChapter: 1,
    ...overrides,
  }
}

export function makeEntry(
  overrides: Partial<CharacterRosterEntry> = {},
): CharacterRosterEntry {
  return {
    name: '陆舟',
    role: 'protagonist',
    stance: 'aligned',
    gender: '男',
    age: '20',
    appearance: '身姿挺拔，一袭素白儒衫',
    personality: '沉稳内敛，心志坚毅',
    background: '前九峰真传，因变故被贬至外门',
    abilities: '虚灵剑诀，识微通幽',
    motivation: '查明师尊失踪真相，重登道巅',
    arc: '从避世自保到肩挑苍生宿命',
    notes: '身怀神秘残损铜戒',
    relationships: [
      { target: '苏绾', relation: '同门师妹，生死托付' },
      { target: '顾岩', relation: '执法堂主，势同水火' },
    ],
    currentState: makeState(),
    ...overrides,
  }
}
