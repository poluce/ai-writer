/**
 * Deterministic roster projection and card mapping.
 *
 * This module owns the canonical ordering, hashing, Markdown rendering and
 * conversion between persisted character cards and structured roster entries.
 * It never reads or interprets legacy Markdown as roster facts.
 */
import { createHash } from 'node:crypto'

import { CHARACTER_ROLE_LABELS, normalizeCharacterRole } from '../../../src/shared/character-role'
import {
  defaultCharacterStance,
  normalizeCharacterStance,
} from '../../../src/shared/character-stance'
import type {
  CharacterRosterEntry,
  CharacterRosterRelationship,
  CharacterRosterRole,
} from '../../../src/shared/character-roster'
import { DEFAULT_WRITING_LANGUAGE, type WritingLanguage } from '../../../src/shared/writing-language'
import type { CharacterData } from '../character-repository'
import { compareRosterText, isObject } from './roster-values'

const ROLE_ORDER: Record<CharacterRosterRole, number> = {
  protagonist: 0,
  supporting: 1,
  antagonist: 2,
  minor: 3,
}

export function canonicalRosterEntries(entries: CharacterRosterEntry[]): CharacterRosterEntry[] {
  return [...entries]
    .map(entry => ({
      ...entry,
      relationships: [...entry.relationships].sort((left, right) => (
        compareRosterText(left.target, right.target) || compareRosterText(left.relation, right.relation)
      )),
    }))
    .sort((left, right) => compareRosterText(left.name, right.name))
}

export function hashRosterText(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex')
}

function isStructuredRelationships(value: string): value is string {
  try {
    const parsed: unknown = JSON.parse(value)
    return Array.isArray(parsed) && parsed.every(relationship => (
      isObject(relationship)
      && typeof relationship.target === 'string'
      && typeof relationship.relation === 'string'
    ))
  } catch {
    return false
  }
}

export function entryFromCharacter(character: CharacterData): CharacterRosterEntry {
  const hasStructuredRelationships = isStructuredRelationships(character.relationships)
  const relationships = hasStructuredRelationships
    ? JSON.parse(character.relationships) as CharacterRosterRelationship[]
    : []
  return {
    name: character.name,
    role: normalizeCharacterRole(character.role),
    stance: normalizeCharacterStance(character.stance, normalizeCharacterRole(character.role)),
    gender: character.gender,
    age: character.age,
    appearance: character.appearance,
    personality: character.personality,
    background: character.background,
    abilities: character.abilities,
    motivation: character.motivation,
    relationships: [...relationships].sort((left, right) => (
      compareRosterText(left.target, right.target) || compareRosterText(left.relation, right.relation)
    )),
    arc: character.arc,
    notes: character.notes,
    currentState: character.currentState,
    ...(hasStructuredRelationships || !character.relationships
      ? {}
      : { legacyRelationshipNotes: character.relationships }),
  }
}

export function characterFromEntry(entry: CharacterRosterEntry): CharacterData {
  return {
    name: entry.name,
    role: entry.role,
    stance: normalizeCharacterStance(entry.stance, entry.role),
    gender: entry.gender,
    age: entry.age,
    appearance: entry.appearance,
    personality: entry.personality,
    background: entry.background,
    abilities: entry.abilities,
    motivation: entry.motivation,
    // 旧手工卡的自由文本关系尚无安全的字段级迁移；安全重生成时必须原样
    // 保留，不能为了写入新候选而把它静默替换为 JSON。
    relationships: entry.legacyRelationshipNotes?.trim()
      ? entry.legacyRelationshipNotes
      : JSON.stringify(entry.relationships),
    arc: entry.arc,
    notes: entry.notes,
    currentState: entry.currentState,
  }
}

export function rosterFactHash(entries: CharacterRosterEntry[]): string {
  // Old ready projects hashed cards before stance existed. Default stance is
  // omitted so those stored hashes stay valid until a non-default stance is saved.
  return hashRosterText(JSON.stringify(canonicalRosterEntries(entries).map((entry) => {
    const stance = normalizeCharacterStance(entry.stance, entry.role)
    if (stance === defaultCharacterStance(entry.role)) {
      const fact = { ...entry }
      delete fact.stance
      return fact
    }
    return { ...entry, stance }
  })))
}

export function sortedRosterEntries(entries: CharacterRosterEntry[]): CharacterRosterEntry[] {
  return [...entries].sort((left, right) => (
    ROLE_ORDER[left.role] - ROLE_ORDER[right.role] || compareRosterText(left.name, right.name)
  ))
}

/**
 * 只从结构化角色名单生成展示 Markdown。此函数绝不读取或解释旧 Markdown。
 */
export function renderCharacterRosterMarkdown(
  entries: CharacterRosterEntry[],
  writingLanguage: WritingLanguage = DEFAULT_WRITING_LANGUAGE,
): string {
  const canonical = sortedRosterEntries(entries)
  if (canonical.length === 0) return ''
  const english = writingLanguage === 'en-US'

  const blocks = canonical.map(entry => {
    const roleLabel = english
      ? CHARACTER_ROLE_LABELS[entry.role].enUS
      : CHARACTER_ROLE_LABELS[entry.role].zhCN
    const lines = [`## ${roleLabel}${english ? ': ' : '：'}${entry.name}`]
    const fields: Array<[string, string]> = [
      [english ? 'Gender' : '性别', entry.gender],
      [english ? 'Age' : '年龄', entry.age],
      [english ? 'Appearance' : '外貌', entry.appearance],
      [english ? 'Personality' : '性格', entry.personality],
      [english ? 'Background' : '背景', entry.background],
      [english ? 'Abilities' : '能力', entry.abilities],
      [english ? 'Motivation' : '动机', entry.motivation],
      [english ? 'Arc' : '弧光', entry.arc],
      [english ? 'Notes' : '备注', entry.notes],
    ]
    for (const [label, value] of fields) {
      if (value) lines.push(`- ${label}${english ? ': ' : '：'}${value}`)
    }
    for (const relationship of entry.relationships) {
      lines.push(english
        ? `- Relationship: ${relationship.target} (${relationship.relation})`
        : `- 关系：${relationship.target}（${relationship.relation}）`)
    }
    if (entry.legacyRelationshipNotes) {
      lines.push(english
        ? `- Relationship notes: ${entry.legacyRelationshipNotes}`
        : `- 关系备注：${entry.legacyRelationshipNotes}`)
    }
    return lines.join('\n')
  })
  return [english ? '# Character graph' : '# 角色图谱', ...blocks].join('\n\n')
}
