import { describe, expect, it } from 'vitest'

import {
  formatAppearanceTimeline,
  formatChapterCast,
  formatRole,
  formatRosterListing,
  formatSingleCharacter,
} from '../../../../../../../electron/pi/tools/manage-characters/format.ts'
import type { LanguageText } from '../../../../../../../electron/pi/tools/manage-characters/context.ts'
import { makeEntry, makeState } from './fixtures'

const zh: LanguageText = zhCN => zhCN
const en: LanguageText = (_zhCN, enUS) => enUS

describe('formatRole', () => {
  it('maps canonical roles to the localized labels with the historical fallback', () => {
    expect(formatRole('protagonist', false)).toBe('主角')
    expect(formatRole('antagonist', false)).toBe('对立')
    expect(formatRole('supporting', false)).toBe('重要配角')
    expect(formatRole('minor', false)).toBe('龙套配角')
    expect(formatRole('unknown', false)).toBe('配角')

    expect(formatRole('protagonist', true)).toBe('Protagonist')
    expect(formatRole('antagonist', true)).toBe('Opposed')
    expect(formatRole('supporting', true)).toBe('Supporting')
    expect(formatRole('minor', true)).toBe('Minor')
    expect(formatRole('unknown', true)).toBe('Supporting')
  })
})

describe('formatSingleCharacter', () => {
  it('renders the full Chinese profile, relationships and state for scope all', () => {
    const body = formatSingleCharacter(makeEntry(), 'all', false)
    expect(body).toBe([
      '# 陆舟 [主角 · 同侧]',
      '- 性别: 男',
      '- 年龄: 20',
      '- 外貌: 身姿挺拔，一袭素白儒衫',
      '- 性格: 沉稳内敛，心志坚毅',
      '- 背景: 前九峰真传，因变故被贬至外门',
      '- 能力/功法: 虚灵剑诀，识微通幽',
      '- 核心动机: 查明师尊失踪真相，重登道巅',
      '- 人物弧光: 从避世自保到肩挑苍生宿命',
      '- 备忘录: 身怀神秘残损铜戒',
      '### 人际关系网络:',
      '  - **苏绾**: 同门师妹，生死托付',
      '  - **顾岩**: 执法堂主，势同水火',
      '### 当前动态状态（第 1 章）:',
      '  - 当前位置: 外门灵药圃',
      '  - 实力境界: 炼气期九层',
      '  - 生理状态: 健康',
      '  - 心理状态: 冷静笃定',
      '  - 持有道具: 锈迹铁剑、半块残缺古玉',
      '  - 近期经历: 在药园击退外门挑衅弟子',
    ].join('\n'))
  })

  it('honors profile and state scopes independently', () => {
    const entry = makeEntry()
    const profile = formatSingleCharacter(entry, 'profile', false)
    expect(profile).toContain('### 人际关系网络:')
    expect(profile).toContain('虚灵剑诀')
    expect(profile).not.toContain('### 当前动态状态')
    expect(profile).not.toContain('外门灵药圃')

    const state = formatSingleCharacter(entry, 'state', false)
    expect(state).toContain('### 当前动态状态（第 1 章）:')
    expect(state).toContain('外门灵药圃')
    expect(state).not.toContain('### 人际关系网络:')
    expect(state).not.toContain('虚灵剑诀')
    expect(state).not.toContain('- 性别:')
  })

  it('renders English labels and omits empty fields', () => {
    const entry = makeEntry({
      gender: '',
      age: '',
      arc: '',
      notes: '',
      currentState: makeState({ mentalState: '', recentEvents: '' }),
    })
    const body = formatSingleCharacter(entry, 'all', true)
    expect(body).toContain('# 陆舟 [Protagonist · Same side]')
    expect(body).toContain('- Appearance: 身姿挺拔，一袭素白儒衫')
    expect(body).toContain('- Abilities: 虚灵剑诀，识微通幽')
    expect(body).not.toContain('- Gender:')
    expect(body).not.toContain('- Age:')
    expect(body).not.toContain('- Arc:')
    expect(body).not.toContain('- Notes:')
    expect(body).toContain('### Relationships:')
    expect(body).toContain('  - **苏绾**: 同门师妹，生死托付')
    expect(body).toContain('### Current State (Ch. 1):')
    expect(body).toContain('  - Location: 外门灵药圃')
    expect(body).toContain('  - Power level: 炼气期九层')
    expect(body).not.toContain('Mental state:')
    expect(body).not.toContain('Recent events:')
  })

  it('renders only the header when scope excludes both profile and state', () => {
    expect(formatSingleCharacter(makeEntry(), 'none', false)).toBe('# 陆舟 [主角 · 同侧]')
  })
})

describe('formatRosterListing', () => {
  it('renders the Chinese roster header, summary lines, background previews and state defaults', () => {
    const longBackground = '甲'.repeat(45)
    const visible = [
      makeEntry({
        background: longBackground,
        currentState: makeState({ location: '', powerLevel: '', physicalState: '' }),
      }),
    ]
    const entries = [
      ...visible,
      makeEntry({ name: '无状态者', role: 'minor', currentState: undefined }),
    ]

    const body = formatRosterListing(entries, visible, zh, false)
    expect(body).toBe([
      '### 角色名单（共 2 位角色，展示前 1 位）：',
      '',
      `- **陆舟** [主角 · 同侧] (男, 20) · 背景: ${'甲'.repeat(40)}...`,
      '  - 状态 (第 1 章): 位置 [未知] | 境界 [常规] | 身心 [良好]',
    ].join('\n'))
    expect(body).not.toContain('甲'.repeat(41))
    expect(body).not.toContain('无状态者')
  })

  it('renders English headers and does not truncate a background of exactly 40 characters', () => {
    const exactBackground = '甲'.repeat(40)
    const entry = makeEntry({
      name: 'Lu Zhou',
      role: 'protagonist',
      gender: '',
      age: '',
      background: exactBackground,
      currentState: undefined,
      relationships: [],
    })
    const body = formatRosterListing([entry], [entry], en, true)
    expect(body).toBe([
      '### Character Roster (1 characters, showing top 1):',
      '',
      `- **Lu Zhou** [Protagonist · Same side] · 背景: ${exactBackground}`,
    ].join('\n'))
    expect(body).not.toContain('...')
  })
})

describe('formatAppearanceTimeline', () => {
  it('renders the Chinese timeline and only adds the dormant note from a ten-chapter gap', () => {
    const base = { characterName: '陆舟', chapters: [1, 2, 5], dormantGap: 0 }
    expect(formatAppearanceTimeline(base, zh)).toBe([
      '### 角色出场轨迹：陆舟',
      '',
      '- 累计出场章节数：3 章',
      '- 出场章节列表：第 1 章、第 2 章、第 5 章',
      '- 首次登场：第 1 章',
      '- 最近登场：第 5 章',
    ].join('\n'))
    expect(formatAppearanceTimeline({ ...base, dormantGap: 9 }, zh)).not.toContain('状态提示')
    expect(formatAppearanceTimeline({ ...base, dormantGap: 10 }, zh)).toContain(
      '- 状态提示：该角色已连续 10 章未在蓝图中出场，如仍为重要角色，请关注剧情推进中是否需要安排出场。',
    )
  })

  it('renders the English timeline and dormant note', () => {
    const body = formatAppearanceTimeline({
      characterName: 'Lu Zhou',
      chapters: [1, 2, 5],
      dormantGap: 12,
    }, en)
    expect(body).toBe([
      '### Appearance Timeline: Lu Zhou',
      '',
      '- Total chapters: 3',
      '- Chapters: Ch. 1, Ch. 2, Ch. 5',
      '- First appearance: Ch. 1',
      '- Latest appearance: Ch. 5',
      '- Note: This character has not appeared for 12 consecutive chapters.',
    ].join('\n'))
  })
})

describe('formatChapterCast', () => {
  it('renders the Chinese chapter cast with known state, missing state and unregistered names', () => {
    const roster = [
      makeEntry({
        currentState: makeState({
          location: '外门灵药圃',
          powerLevel: '炼气期九层',
          physicalState: '健康',
          keyItems: '锈铁剑',
          updatedAtChapter: 2,
        }),
      }),
      makeEntry({
        name: '空白状态',
        role: 'supporting',
        currentState: makeState({
          location: '',
          powerLevel: '',
          physicalState: '',
          mentalState: '',
          keyItems: '',
          recentEvents: '',
          updatedAtChapter: 0,
        }),
      }),
      makeEntry({ name: '无状态者', role: 'minor', currentState: undefined }),
    ]
    const body = formatChapterCast({
      chapterNumber: 2,
      characterNames: ['陆舟', '未建档者', '空白状态', '无状态者'],
      rosterEntries: roster,
    }, zh, false)
    expect(body).toBe([
      '### 第 2 章出场角色阵容（共 4 人）：',
      '- **陆舟** [主角 · 同侧]',
      '  - 最新状态（第 2 章）: 位置: 外门灵药圃 | 境界: 炼气期九层 | 状态: 健康 | 道具: 锈铁剑',
      '- **未建档者**（未建档角色）',
      '- **空白状态** [重要配角 · 同侧]',
      '- **无状态者** [龙套配角 · 同侧]',
    ].join('\n'))
  })

  it('renders English state labels while preserving the historical state-line prefix', () => {
    const entry = makeEntry({
      name: 'Lu Zhou',
      currentState: makeState({
        location: '药园',
        powerLevel: '九层',
        physicalState: '',
        keyItems: '铁剑',
        updatedAtChapter: 2,
      }),
    })
    const body = formatChapterCast({
      chapterNumber: 2,
      characterNames: ['Lu Zhou', 'Ghost'],
      rosterEntries: [entry],
    }, en, true)
    expect(body).toContain('### Cast for Chapter 2 (2 characters):')
    expect(body).toContain('- **Lu Zhou** [Protagonist · Same side]')
    expect(body).toContain('  - 最新状态（第 2 章）: Location: 药园 | Power: 九层 | Items: 铁剑')
    expect(body).not.toContain('State:')
    expect(body).toContain('- **Ghost**（未建档角色）')
  })
})
