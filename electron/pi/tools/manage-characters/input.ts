import { normalizeCharacterRole } from '../../../../src/shared/character-role'
import { normalizeCharacterStance, parseCharacterStance } from '../../../../src/shared/character-stance'
import {
  CHARACTER_STATE_TEXT_FIELDS,
  type CharacterRosterCharacterState,
  type CharacterRosterEntry,
  type CharacterRosterRelationship,
} from '../../../../src/shared/character-roster'

/** Case-insensitive character identity comparison used by the tool layer. */
export function namesEqual(left: string, right: string): boolean {
  return left.toLowerCase() === right.toLowerCase()
}

export function findEntryByName(
  entries: readonly CharacterRosterEntry[],
  name: string,
): CharacterRosterEntry | undefined {
  return entries.find((entry) => namesEqual(entry.name, name))
}

export function normalizeRelationshipList(raw: unknown): CharacterRosterRelationship[] {
  const rawRelationships = Array.isArray(raw) ? raw : []
  return rawRelationships.map((rawRelationship) => {
    const relationship = rawRelationship as Record<string, unknown>
    return {
      target: String(relationship.target || '').trim(),
      relation: String(relationship.relation || '').trim(),
    }
  }).filter((relationship) => Boolean(relationship.target))
}

export function normalizeCurrentState(value: unknown): CharacterRosterCharacterState | undefined {
  if (!value || typeof value !== 'object') return undefined
  const rawState = value as Record<string, unknown>
  const currentState: CharacterRosterCharacterState = {
    location: '',
    powerLevel: '',
    physicalState: '',
    mentalState: '',
    keyItems: '',
    recentEvents: '',
    updatedAtChapter: Number.isSafeInteger(rawState.updatedAtChapter) ? Number(rawState.updatedAtChapter) : 0,
  }
  for (const field of CHARACTER_STATE_TEXT_FIELDS) {
    currentState[field] = String(rawState[field] || '').trim()
  }
  return currentState
}

/** Normalize a create payload into a complete roster entry with trimmed defaults. */
export function normalizeEntryPayload(payload: Record<string, unknown>): CharacterRosterEntry {
  const name = String(payload.name || '').trim()
  const role = normalizeCharacterRole(String(payload.role || 'supporting'))
  const relationships = normalizeRelationshipList(payload.relationships)
  const currentState = normalizeCurrentState(payload.currentState)

  return {
    name,
    role,
    stance: normalizeCharacterStance(payload.stance, role),
    gender: String(payload.gender || '').trim(),
    age: String(payload.age || '').trim(),
    appearance: String(payload.appearance || '').trim(),
    personality: String(payload.personality || '').trim(),
    background: String(payload.background || '').trim(),
    abilities: String(payload.abilities || '').trim(),
    motivation: String(payload.motivation || '').trim(),
    arc: String(payload.arc || '').trim(),
    notes: String(payload.notes || '').trim(),
    relationships,
    ...(currentState ? { currentState } : {}),
  }
}

export interface CharacterStatePatchInput {
  location?: unknown
  powerLevel?: unknown
  physicalState?: unknown
  mentalState?: unknown
  keyItems?: unknown
  recentEvents?: unknown
  updatedAtChapter?: number
}

export interface CharacterProfileUpdateInput {
  role?: unknown
  stance?: unknown
  gender?: unknown
  age?: unknown
  appearance?: unknown
  personality?: unknown
  background?: unknown
  abilities?: unknown
  motivation?: unknown
  arc?: unknown
  notes?: unknown
  relationships?: ReadonlyArray<{ target: string; relation: string }>
  state_patch?: CharacterStatePatchInput | null
  currentState?: CharacterStatePatchInput | null
  chapter_number?: number
}

/**
 * Build the next state by inheriting every field the patch does not mention.
 * Chapter precedence stays: patch.updatedAtChapter > chapter_number > previous chapter.
 */
export function applyStatePatch(
  existingState: CharacterRosterCharacterState | undefined,
  patch: CharacterStatePatchInput,
  chapterNumber?: number,
): CharacterRosterCharacterState {
  const oldState: CharacterRosterCharacterState = existingState ?? {
    location: '',
    powerLevel: '',
    physicalState: '',
    mentalState: '',
    keyItems: '',
    recentEvents: '',
    updatedAtChapter: 0,
  }
  let nextChapter = oldState.updatedAtChapter
  if (patch.updatedAtChapter !== undefined) {
    nextChapter = patch.updatedAtChapter
  } else if (chapterNumber !== undefined) {
    nextChapter = chapterNumber
  }
  const nextState: CharacterRosterCharacterState = { ...oldState, updatedAtChapter: nextChapter }
  for (const field of CHARACTER_STATE_TEXT_FIELDS) {
    if (patch[field] !== undefined) {
      nextState[field] = String(patch[field]).trim()
    }
  }
  return nextState
}

/** Apply a partial profile/state update without mutating the existing entry. */
export function applyProfileUpdate(
  existing: CharacterRosterEntry,
  input: CharacterProfileUpdateInput,
): CharacterRosterEntry {
  const updated: CharacterRosterEntry = { ...existing }

  if (input.role) updated.role = normalizeCharacterRole(input.role)
  if (input.stance !== undefined || input.role) {
    updated.stance = normalizeCharacterStance(
      input.stance !== undefined ? input.stance : updated.stance,
      updated.role,
    )
  }
  if (input.gender !== undefined) updated.gender = String(input.gender).trim()
  if (input.age !== undefined) updated.age = String(input.age).trim()
  if (input.appearance !== undefined) updated.appearance = String(input.appearance).trim()
  if (input.personality !== undefined) updated.personality = String(input.personality).trim()
  if (input.background !== undefined) updated.background = String(input.background).trim()
  if (input.abilities !== undefined) updated.abilities = String(input.abilities).trim()
  if (input.motivation !== undefined) updated.motivation = String(input.motivation).trim()
  if (input.arc !== undefined) updated.arc = String(input.arc).trim()
  if (input.notes !== undefined) updated.notes = String(input.notes).trim()
  if (input.relationships !== undefined) {
    updated.relationships = input.relationships.map((relationship) => ({
      target: relationship.target.trim(),
      relation: relationship.relation.trim(),
    }))
  }

  const patch = input.state_patch || input.currentState
  if (patch) {
    updated.currentState = applyStatePatch(existing.currentState, patch, input.chapter_number)
  }
  return updated
}

export interface RosterReadFilter {
  role?: unknown
  stance?: unknown
  keyword?: string
}

/** Pure role/keyword filtering used by `read` list and single lookups. */
export function filterRosterEntries(
  entries: readonly CharacterRosterEntry[],
  filter: RosterReadFilter,
): CharacterRosterEntry[] {
  let filtered: CharacterRosterEntry[] = [...entries]

  if (filter.role) {
    const role = normalizeCharacterRole(filter.role)
    filtered = filtered.filter((entry) => entry.role === role)
  }
  if (filter.stance) {
    const stance = parseCharacterStance(filter.stance)
    if (stance) {
      filtered = filtered.filter((entry) => normalizeCharacterStance(entry.stance, entry.role) === stance)
    }
  }

  if (filter.keyword) {
    const keyword = filter.keyword.trim().toLowerCase()
    filtered = filtered.filter((entry) =>
      entry.name.toLowerCase().includes(keyword)
      || entry.personality.toLowerCase().includes(keyword)
      || entry.background.toLowerCase().includes(keyword)
      || entry.abilities.toLowerCase().includes(keyword)
      || entry.motivation.toLowerCase().includes(keyword)
      || entry.notes.toLowerCase().includes(keyword),
    )
  }

  return filtered
}

/** Resolve a read target by exact case-insensitive name first, then unique substring match. */
export function findReadTarget(
  entries: readonly CharacterRosterEntry[],
  targetName: string,
): CharacterRosterEntry | undefined {
  const lowerTarget = targetName.toLowerCase()
  return findEntryByName(entries, targetName)
    || entries.find((entry) => entry.name.toLowerCase().includes(lowerTarget))
}
