import type { CharacterRosterEntry } from '../../../../src/shared/character-roster'
import { isOpposedToProtagonist } from '../../../../src/shared/character-stance'
import type { LanguageText } from './context'
import { findEntryByName } from './input'

export function formatRole(role: string, isEn: boolean): string {
  switch (role) {
    case 'protagonist': return isEn ? 'Protagonist' : '主角'
    case 'antagonist': return isEn ? 'Opposed' : '对立'
    case 'supporting': return isEn ? 'Supporting' : '重要配角'
    case 'minor': return isEn ? 'Minor' : '龙套配角'
    default: return isEn ? 'Supporting' : '配角'
  }
}

function formatStance(entry: CharacterRosterEntry, isEn: boolean): string {
  if (isOpposedToProtagonist(entry.role, entry.stance)) return isEn ? 'Opposed' : '对立'
  return isEn ? 'Same side' : '同侧'
}

function pushLabeled(
  lines: string[],
  value: string | undefined,
  zh: string,
  en: string,
  isEn: boolean,
  prefix = '- ',
): void {
  if (!value) return
  lines.push(`${prefix}${isEn ? en : zh}: ${value}`)
}

export function formatSingleCharacter(entry: CharacterRosterEntry, scope: string, isEn: boolean): string {
  const lines: string[] = [`# ${entry.name} [${formatRole(entry.role, isEn)} · ${formatStance(entry, isEn)}]`]

  if (scope === 'all' || scope === 'profile') {
    pushLabeled(lines, entry.gender, '性别', 'Gender', isEn)
    pushLabeled(lines, entry.age, '年龄', 'Age', isEn)
    pushLabeled(lines, entry.appearance, '外貌', 'Appearance', isEn)
    pushLabeled(lines, entry.personality, '性格', 'Personality', isEn)
    pushLabeled(lines, entry.background, '背景', 'Background', isEn)
    pushLabeled(lines, entry.abilities, '能力/功法', 'Abilities', isEn)
    pushLabeled(lines, entry.motivation, '核心动机', 'Motivation', isEn)
    pushLabeled(lines, entry.arc, '人物弧光', 'Arc', isEn)
    pushLabeled(lines, entry.notes, '备忘录', 'Notes', isEn)

    if (entry.relationships && entry.relationships.length > 0) {
      lines.push(isEn ? '### Relationships:' : '### 人际关系网络:')
      for (const relationship of entry.relationships) {
        lines.push(`  - **${relationship.target}**: ${relationship.relation}`)
      }
    }
  }

  if ((scope === 'all' || scope === 'state') && entry.currentState) {
    const state = entry.currentState
    lines.push(
      isEn
        ? `### Current State (Ch. ${state.updatedAtChapter}):`
        : `### 当前动态状态（第 ${state.updatedAtChapter} 章）:`,
    )
    pushLabeled(lines, state.location, '当前位置', 'Location', isEn, '  - ')
    pushLabeled(lines, state.powerLevel, '实力境界', 'Power level', isEn, '  - ')
    pushLabeled(lines, state.physicalState, '生理状态', 'Physical state', isEn, '  - ')
    pushLabeled(lines, state.mentalState, '心理状态', 'Mental state', isEn, '  - ')
    pushLabeled(lines, state.keyItems, '持有道具', 'Key items', isEn, '  - ')
    pushLabeled(lines, state.recentEvents, '近期经历', 'Recent events', isEn, '  - ')
  }

  return lines.join('\n')
}

export function formatRosterListing(
  entries: readonly CharacterRosterEntry[],
  visible: readonly CharacterRosterEntry[],
  text: LanguageText,
  isEn: boolean,
): string {
  const listLines: string[] = [
    text(
      `### 角色名单（共 ${entries.length} 位角色，展示前 ${visible.length} 位）：\n`,
      `### Character Roster (${entries.length} characters, showing top ${visible.length}):\n`,
    ),
  ]

  for (const entry of visible) {
    let line = `- **${entry.name}** [${formatRole(entry.role, isEn)} · ${formatStance(entry, isEn)}]`
    if (entry.gender || entry.age) line += ` (${[entry.gender, entry.age].filter(Boolean).join(', ')})`
    if (entry.background) {
      const preview = entry.background.length > 40
        ? `${entry.background.slice(0, 40)}...`
        : entry.background
      line += ` · 背景: ${preview}`
    }
    if (entry.currentState) {
      line += `\n  - 状态 (第 ${entry.currentState.updatedAtChapter} 章): 位置 [${entry.currentState.location || '未知'}] | 境界 [${entry.currentState.powerLevel || '常规'}] | 身心 [${entry.currentState.physicalState || '良好'}]`
    }
    listLines.push(line)
  }

  return listLines.join('\n')
}

export interface AppearanceTimelineInput {
  characterName: string
  chapters: readonly number[]
  dormantGap: number
}

export function formatAppearanceTimeline(
  input: AppearanceTimelineInput,
  text: LanguageText,
): string {
  const { characterName, chapters, dormantGap } = input
  const firstChapter = chapters[0]
  const latestChapter = chapters[chapters.length - 1]

  let analysis = text(
    `### 角色出场轨迹：${characterName}\n\n- 累计出场章节数：${chapters.length} 章\n- 出场章节列表：${chapters.map(chapter => `第 ${chapter} 章`).join('、')}\n- 首次登场：第 ${firstChapter} 章\n- 最近登场：第 ${latestChapter} 章`,
    `### Appearance Timeline: ${characterName}\n\n- Total chapters: ${chapters.length}\n- Chapters: ${chapters.map(chapter => `Ch. ${chapter}`).join(', ')}\n- First appearance: Ch. ${firstChapter}\n- Latest appearance: Ch. ${latestChapter}`,
  )

  if (dormantGap >= 10) {
    analysis += text(
      `\n- 状态提示：该角色已连续 ${dormantGap} 章未在蓝图中出场，如仍为重要角色，请关注剧情推进中是否需要安排出场。`,
      `\n- Note: This character has not appeared for ${dormantGap} consecutive chapters.`,
    )
  }
  return analysis
}

export interface ChapterCastInput {
  chapterNumber: number
  characterNames: readonly string[]
  rosterEntries: readonly CharacterRosterEntry[]
}

export function formatChapterCast(
  input: ChapterCastInput,
  text: LanguageText,
  isEn: boolean,
): string {
  const { chapterNumber, characterNames, rosterEntries } = input
  const blocks: string[] = [
    text(
      `### 第 ${chapterNumber} 章出场角色阵容（共 ${characterNames.length} 人）：`,
      `### Cast for Chapter ${chapterNumber} (${characterNames.length} characters):`,
    ),
  ]

  for (const name of characterNames) {
    const entry = findEntryByName(rosterEntries, name)
    if (!entry) {
      blocks.push(`- **${name}**（未建档角色）`)
      continue
    }
    let description = `- **${entry.name}** [${formatRole(entry.role, isEn)} · ${formatStance(entry, isEn)}]`
    if (entry.currentState) {
      const state = entry.currentState
      const stateParts: string[] = []
      if (state.location) stateParts.push(text(`位置: ${state.location}`, `Location: ${state.location}`))
      if (state.powerLevel) stateParts.push(text(`境界: ${state.powerLevel}`, `Power: ${state.powerLevel}`))
      if (state.physicalState) stateParts.push(text(`状态: ${state.physicalState}`, `State: ${state.physicalState}`))
      if (state.keyItems) stateParts.push(text(`道具: ${state.keyItems}`, `Items: ${state.keyItems}`))
      if (stateParts.length > 0) {
        description += `\n  - 最新状态（第 ${state.updatedAtChapter} 章）: ${stateParts.join(' | ')}`
      }
    }
    blocks.push(description)
  }

  return blocks.join('\n')
}
