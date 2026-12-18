import type { CharacterRosterEntry } from '../../../../src/shared/character-roster'
import {
  applyProfileUpdate,
  findEntryByName,
  namesEqual,
  normalizeEntryPayload,
  type CharacterProfileUpdateInput,
} from './input'
import type { CharacterBatchItem, ManageCharactersParams } from './schema'

export type RenameInputError =
  | { reason: 'missing_names' }
  | { reason: 'same_name' }

/** Cheap rename validation that must run before reading the roster snapshot. */
export function validateRenameInput(originalName: string, newName: string): RenameInputError | null {
  if (!originalName || !newName) return { reason: 'missing_names' }
  if (namesEqual(originalName, newName)) return { reason: 'same_name' }
  return null
}

export type RenamePlan =
  | { ok: true; entries: CharacterRosterEntry[]; targetEntry: CharacterRosterEntry }
  | { ok: false; reason: 'not_found'; originalName: string }
  | { ok: false; reason: 'name_taken'; newName: string }

/** Validate and plan a project-wide cascade rename against the current roster. */
export function planRename(
  entries: readonly CharacterRosterEntry[],
  originalName: string,
  newName: string,
): RenamePlan {
  const targetEntry = findEntryByName(entries, originalName)
  if (!targetEntry) {
    return { ok: false, reason: 'not_found', originalName }
  }
  if (findEntryByName(entries, newName)) {
    return { ok: false, reason: 'name_taken', newName }
  }

  const updatedEntries = entries.map((entry) => ({
    ...entry,
    name: namesEqual(entry.name, originalName) ? newName : entry.name,
    relationships: entry.relationships.map((relationship) => (
      namesEqual(relationship.target, originalName)
        ? { ...relationship, target: newName }
        : relationship
    )),
  }))

  return { ok: true, entries: updatedEntries, targetEntry }
}

export type RelationshipInputError =
  | { reason: 'missing_names' }
  | { reason: 'self_reference' }

/** Cheap relationship validation that must run before reading the roster snapshot. */
export function validateRelationshipInput(
  sourceName: string,
  targetName: string,
): RelationshipInputError | null {
  if (!sourceName || !targetName) return { reason: 'missing_names' }
  if (namesEqual(sourceName, targetName)) return { reason: 'self_reference' }
  return null
}

export interface RelationshipUpdateInput {
  sourceName: string
  targetName: string
  relation: string
  operation: string
}

export type RelationshipPlan =
  | {
      ok: true
      entries: CharacterRosterEntry[]
      sourceEntry: CharacterRosterEntry
      targetEntry: CharacterRosterEntry
      operation: string
    }
  | { ok: false; reason: 'source_not_found'; sourceName: string }
  | { ok: false; reason: 'target_not_found'; targetName: string }
  | { ok: false; reason: 'missing_relation' }

/** Validate endpoints and plan one directed relationship add/update/remove. */
export function planRelationshipUpdate(
  entries: readonly CharacterRosterEntry[],
  input: RelationshipUpdateInput,
): RelationshipPlan {
  const sourceEntry = findEntryByName(entries, input.sourceName)
  if (!sourceEntry) {
    return { ok: false, reason: 'source_not_found', sourceName: input.sourceName }
  }
  const targetEntry = findEntryByName(entries, input.targetName)
  if (!targetEntry) {
    return { ok: false, reason: 'target_not_found', targetName: input.targetName }
  }

  let nextRelationships = [...sourceEntry.relationships]
  if (input.operation === 'remove') {
    nextRelationships = nextRelationships.filter(
      (relationship) => !namesEqual(relationship.target, input.targetName),
    )
  } else {
    if (!input.relation) return { ok: false, reason: 'missing_relation' }
    const existingIndex = nextRelationships.findIndex(
      (relationship) => namesEqual(relationship.target, input.targetName),
    )
    if (existingIndex >= 0) {
      nextRelationships[existingIndex] = { target: targetEntry.name, relation: input.relation }
    } else {
      nextRelationships.push({ target: targetEntry.name, relation: input.relation })
    }
  }

  const updatedEntries = entries.map((entry) => (
    namesEqual(entry.name, sourceEntry.name)
      ? { ...entry, relationships: nextRelationships }
      : entry
  ))
  return { ok: true, entries: updatedEntries, sourceEntry, targetEntry, operation: input.operation }
}

export type CreatePlan =
  | { ok: true; entry: CharacterRosterEntry }
  | { ok: false; reason: 'already_exists'; name: string }
  | { ok: false; reason: 'relationship_target_not_found'; target: string }

/** Validate duplicate/relationship closure and normalize one new character. */
export function planCreateEntry(
  entries: readonly CharacterRosterEntry[],
  params: ManageCharactersParams,
  name: string,
): CreatePlan {
  if (findEntryByName(entries, name)) {
    return { ok: false, reason: 'already_exists', name }
  }

  const newEntry = normalizeEntryPayload({ ...params, name })
  for (const relationship of newEntry.relationships) {
    if (!findEntryByName(entries, relationship.target)) {
      return { ok: false, reason: 'relationship_target_not_found', target: relationship.target }
    }
  }
  return { ok: true, entry: newEntry }
}

/** Pure presence check for the batch_create list, run before any repository read. */
export function isNonEmptyBatchList(value: unknown): value is readonly CharacterBatchItem[] {
  return Array.isArray(value) && value.length > 0
}

export type BatchCreatePlan =
  | { ok: true; entries: CharacterRosterEntry[] }
  | { ok: false; reason: 'empty_name' }
  | { ok: false; reason: 'duplicate_name'; name: string }
  | { ok: false; reason: 'relationship_target_not_found'; entryName: string; target: string }

/**
 * Validate a batch in input order: duplicate names first, then relation closure
 * against the existing roster plus the whole batch. Intra-batch targets pass.
 */
export function planBatchCreate(
  entries: readonly CharacterRosterEntry[],
  characters: readonly CharacterBatchItem[],
): BatchCreatePlan {
  const existingNames = new Set(entries.map((entry) => entry.name.toLowerCase()))
  const newEntries: CharacterRosterEntry[] = []
  const currentBatchNames = new Set<string>()

  for (const item of characters) {
    const name = (item.name || '').trim()
    if (!name) return { ok: false, reason: 'empty_name' }
    const lowerName = name.toLowerCase()
    if (existingNames.has(lowerName) || currentBatchNames.has(lowerName)) {
      return { ok: false, reason: 'duplicate_name', name }
    }
    currentBatchNames.add(lowerName)
    newEntries.push(normalizeEntryPayload(item as Record<string, unknown>))
  }

  const allAvailableNames = new Set([...existingNames, ...currentBatchNames])
  for (const entry of newEntries) {
    for (const relationship of entry.relationships) {
      if (!allAvailableNames.has(relationship.target.toLowerCase())) {
        return {
          ok: false,
          reason: 'relationship_target_not_found',
          entryName: entry.name,
          target: relationship.target,
        }
      }
    }
  }

  return { ok: true, entries: newEntries }
}

export type DeletePlan =
  | { ok: true; entries: CharacterRosterEntry[]; deletedEntry: CharacterRosterEntry }
  | { ok: false; reason: 'not_found'; name: string }

/** Plan deletion of one character and cleanup of every relationship pointing at it. */
export function planDeleteEntry(
  entries: readonly CharacterRosterEntry[],
  charName: string,
): DeletePlan {
  const deletedEntry = findEntryByName(entries, charName)
  if (!deletedEntry) return { ok: false, reason: 'not_found', name: charName }

  const updatedEntries = entries
    .filter((entry) => !namesEqual(entry.name, charName))
    .map((entry) => ({
      ...entry,
      relationships: entry.relationships.filter(
        (relationship) => !namesEqual(relationship.target, charName),
      ),
    }))
  return { ok: true, entries: updatedEntries, deletedEntry }
}

export type UpdatePlan =
  | {
      ok: true
      entries: CharacterRosterEntry[]
      previousEntry: CharacterRosterEntry
      updatedEntry: CharacterRosterEntry
    }
  | { ok: false; reason: 'not_found'; name: string }

/** Locate a character case-insensitively and plan its partial profile/state update. */
export function planUpdateEntry(
  entries: readonly CharacterRosterEntry[],
  params: CharacterProfileUpdateInput,
  charName: string,
): UpdatePlan {
  const targetIndex = entries.findIndex((entry) => namesEqual(entry.name, charName))
  if (targetIndex === -1) return { ok: false, reason: 'not_found', name: charName }

  const previousEntry = entries[targetIndex]
  const updatedEntry = applyProfileUpdate(previousEntry, params)
  const nextEntries = [...entries]
  nextEntries[targetIndex] = updatedEntry
  return { ok: true, entries: nextEntries, previousEntry, updatedEntry }
}
