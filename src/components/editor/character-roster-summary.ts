import {
  CHARACTER_ROLE_LABELS,
  type CharacterRole,
} from '../../shared/character-role'
import type {
  CharacterRosterEntry,
  CharacterRosterRole,
} from '../../shared/character-roster'

const ROLE_ORDER: readonly CharacterRosterRole[] = [
  'protagonist',
  'supporting',
  'antagonist',
  'minor',
]

const POSITIONING_LIMIT = 48

export interface CharacterRosterSummaryPerson {
  name: string
  role: CharacterRosterRole
  positioning: string
}

export interface CharacterRosterSummaryGroup {
  role: CharacterRosterRole
  people: CharacterRosterSummaryPerson[]
}

export interface CharacterRosterSummaryModel {
  total: number
  counts: Record<CharacterRosterRole, number>
  groups: CharacterRosterSummaryGroup[]
}

function shortenPositioning(value: string): string {
  const trimmed = value.trim()
  if (trimmed.length <= POSITIONING_LIMIT) return trimmed
  return `${trimmed.slice(0, POSITIONING_LIMIT)}…`
}

function positioningOf(entry: CharacterRosterEntry): string {
  return shortenPositioning(entry.motivation || entry.background || entry.personality)
}

export function buildCharacterRosterSummary(
  entries: readonly CharacterRosterEntry[],
): CharacterRosterSummaryModel {
  const counts: Record<CharacterRosterRole, number> = {
    protagonist: 0,
    supporting: 0,
    antagonist: 0,
    minor: 0,
  }
  const grouped = new Map<CharacterRosterRole, CharacterRosterSummaryPerson[]>()
  for (const role of ROLE_ORDER) grouped.set(role, [])

  for (const entry of entries) {
    counts[entry.role] += 1
    grouped.get(entry.role)?.push({
      name: entry.name,
      role: entry.role,
      positioning: positioningOf(entry),
    })
  }

  return {
    total: entries.length,
    counts,
    groups: ROLE_ORDER
      .map(role => ({ role, people: grouped.get(role) ?? [] }))
      .filter(group => group.people.length > 0),
  }
}

export function characterRosterRoleLabel(
  role: CharacterRole,
  english: boolean,
): string {
  return english ? CHARACTER_ROLE_LABELS[role].enUS : CHARACTER_ROLE_LABELS[role].zhCN
}
