/**
 * Roster merge and manual-edit policies.
 *
 * All functions in this module are pure: generation/import manual-wins
 * merging, finalized-state provenance rules, manual rename/delete/relationship
 * transformation, and relationship closure validation. Finalization evidence
 * is injected through a small guard interface so the policy stays independent
 * of SQLite and directly testable.
 */
import {
  CHARACTER_STATE_TEXT_FIELDS,
  characterRosterIdentityKey,
  type CharacterRosterCharacterState,
  type CharacterRosterCommitIntent,
  type CharacterRosterCommitRequest,
  type CharacterRosterEntry,
  type CharacterRosterRelationship,
} from '../../../src/shared/character-roster'
import type { FinalizedSourceIdentity } from '../../../src/shared/finalized-continuity'
import { compareRosterText, hasManualValue } from './roster-values'

/**
 * Finalization evidence checks required by incremental roster merges. The
 * repository supplies SQLite-backed guards; keeping them behind an interface
 * makes the merge policy itself pure and directly testable.
 */
export interface IncrementalFinalizationGuards {
  assertCurrentFinalizedSource(source: FinalizedSourceIdentity): void
  hasFinalizedDraft(chapterNumber: number): boolean
}

export function mergeCurrentStateManualWins(
  existing: CharacterRosterCharacterState | undefined,
  generated: CharacterRosterCharacterState | undefined,
): CharacterRosterCharacterState | undefined {
  if (!existing && !generated) return undefined
  const merged = { ...(generated ?? {}), ...(existing ?? {}) } as CharacterRosterCharacterState
  const fields: Array<keyof CharacterRosterCharacterState> = [
    'location', 'powerLevel', 'physicalState', 'mentalState', 'keyItems', 'recentEvents', 'updatedAtChapter',
  ]
  for (const field of fields) {
    if (!hasManualValue(existing?.[field]) && generated?.[field] !== undefined) {
      Object.assign(merged, { [field]: generated[field] })
    }
  }
  return merged
}

export function mergeExistingEntryManualWins(
  existing: CharacterRosterEntry,
  generated: CharacterRosterEntry,
): CharacterRosterEntry {
  const merged = { ...existing, name: existing.name.trim() }
  const fields: Array<keyof Pick<
    CharacterRosterEntry,
    'role' | 'stance' | 'gender' | 'age' | 'appearance' | 'personality' | 'background' | 'abilities' | 'motivation' | 'arc' | 'notes'
  >> = [
    'role', 'stance', 'gender', 'age', 'appearance', 'personality', 'background', 'abilities', 'motivation', 'arc', 'notes',
  ]
  for (const field of fields) {
    if (!hasManualValue(existing[field]) && hasManualValue(generated[field])) {
      Object.assign(merged, { [field]: generated[field] })
    }
  }
  merged.relationships = existing.legacyRelationshipNotes?.trim() || existing.relationships.length > 0
    ? existing.relationships
    : generated.relationships
  merged.currentState = mergeCurrentStateManualWins(existing.currentState, generated.currentState)
  return merged
}

export function assertRelationshipClosure(entries: readonly CharacterRosterEntry[]): void {
  const names = new Set(entries.map(entry => characterRosterIdentityKey(entry.name)))
  if (names.size !== entries.length || entries.some(entry => !entry.name.trim())) {
    throw new Error('已有角色身份不安全，已拒绝合并')
  }
  for (const entry of entries) {
    const relationshipKeys = new Set<string>()
    for (const relationship of entry.relationships) {
      if (
        !relationship.target.trim()
        || !relationship.relation.trim()
        || characterRosterIdentityKey(relationship.target) === characterRosterIdentityKey(entry.name)
        || !names.has(characterRosterIdentityKey(relationship.target))
      ) {
        throw new Error('已有角色关系不完整，已拒绝合并')
      }
      const key = `${relationship.target}\u0000${relationship.relation}`
      if (relationshipKeys.has(key)) throw new Error('已有角色关系存在重复，已拒绝合并')
      relationshipKeys.add(key)
    }
  }
}

/**
 * 正常架构重新生成延续旧的 manual-wins 安全规则：非空旧字段和未出现在
 * 本轮候选中的旧角色都保留；空字段才由新候选补齐。该策略不猜测字段来源。
 */
export function mergeGeneratedEntriesWithExisting(
  generatedEntries: CharacterRosterEntry[],
  existingEntries: CharacterRosterEntry[],
): CharacterRosterEntry[] {
  const generatedByName = new Map(generatedEntries.map(entry => [characterRosterIdentityKey(entry.name), entry]))
  const mergedExisting = existingEntries.map((existing) => {
    const generated = generatedByName.get(characterRosterIdentityKey(existing.name))
    return generated ? mergeExistingEntryManualWins(existing, generated) : { ...existing }
  })
  const existingNames = new Set(existingEntries.map(entry => characterRosterIdentityKey(entry.name)))
  const additions = generatedEntries.filter(entry => !existingNames.has(characterRosterIdentityKey(entry.name)))
  const merged = [...mergedExisting, ...additions]
  assertRelationshipClosure(merged)
  return merged
}

export function mergeDerivedCurrentState(
  existing: CharacterRosterCharacterState | undefined,
  candidate: CharacterRosterCharacterState,
  source: FinalizedSourceIdentity,
): CharacterRosterCharacterState | undefined {
  const merged: CharacterRosterCharacterState = existing
    ? { ...existing, provenance: { ...existing.provenance } }
    : {
        location: '', powerLevel: '', physicalState: '', mentalState: '',
        keyItems: '', recentEvents: '', updatedAtChapter: source.chapterNumber,
      }
  let changed = false
  for (const field of CHARACTER_STATE_TEXT_FIELDS) {
    const provenance = candidate.provenance?.[field]
    if (provenance?.kind !== 'derived') continue
    if (
      provenance.source.draftId !== source.draftId
      || provenance.source.finalizationId !== source.finalizationId
      || provenance.source.chapterNumber !== source.chapterNumber
      || provenance.source.contentHash !== source.contentHash
    ) throw new Error('角色状态字段与定稿来源不一致')

    const previousSource = existing?.provenance?.[field]
    const previousValue = existing?.[field] ?? ''
    // Unknown legacy and explicit author values are never silently reclassified or overwritten.
    if (previousValue && previousSource?.kind !== 'derived') continue
    if (previousSource?.kind === 'author' || previousSource?.kind === 'legacy') continue
    merged[field] = candidate[field]
    merged.provenance ??= {}
    merged.provenance[field] = provenance
    changed = true
  }
  if (!changed) return existing
  merged.updatedAtChapter = source.chapterNumber
  return merged
}

export function mergeIncrementalEntries(
  candidates: CharacterRosterEntry[],
  existingEntries: CharacterRosterEntry[],
  intent: Extract<CharacterRosterCommitIntent, 'blueprint_sync' | 'chapter_progress'>,
  source: FinalizedSourceIdentity | undefined,
  guards: IncrementalFinalizationGuards,
): CharacterRosterEntry[] {
  if (intent === 'chapter_progress') {
    if (!source) throw new Error('章节状态更新缺少定稿来源收据')
    guards.assertCurrentFinalizedSource(source)
    for (const candidate of candidates) {
      if (
        !candidate.currentState
        || candidate.currentState.updatedAtChapter !== source.chapterNumber
      ) {
        throw new Error(`角色「${candidate.name}」的章节状态尚未定稿，已拒绝后处理写入`)
      }
    }
  }
  const candidateByName = new Map(candidates.map(entry => [characterRosterIdentityKey(entry.name), entry]))
  const mergedExisting = existingEntries.map((existing) => {
    const candidate = candidateByName.get(characterRosterIdentityKey(existing.name))
    if (!candidate) return { ...existing }
    if (
      intent === 'chapter_progress'
      && candidate.currentState
      && existing.currentState
      && candidate.currentState.updatedAtChapter < existing.currentState.updatedAtChapter
      && guards.hasFinalizedDraft(existing.currentState.updatedAtChapter)
    ) {
      throw new Error(`角色「${existing.name}」已由较新章节更新，已拒绝旧章节后处理覆盖`)
    }

    // 蓝图同步只附加结构化关系；章节定稿则以本轮已验证的状态补丁推进
    // currentState。其他资料保留已有事实，避免工作流重写人工档案。
    const merged: CharacterRosterEntry = {
      ...existing,
      relationships: candidate.relationships.length > 0
        ? candidate.relationships
        : existing.relationships,
      ...(intent === 'chapter_progress' && candidate.currentState && source
        ? { currentState: mergeDerivedCurrentState(existing.currentState, candidate.currentState, source) }
        : {}),
    }
    return merged
  })
  const existingNames = new Set(existingEntries.map(entry => characterRosterIdentityKey(entry.name)))
  const additions = candidates.filter(candidate => !existingNames.has(characterRosterIdentityKey(candidate.name)))
  if (intent === 'chapter_progress' && additions.length > 0) {
    throw new Error(`章节定稿后处理不能创建未知角色「${additions[0].name}」`)
  }
  const merged = [...mergedExisting, ...additions]
  assertRelationshipClosure(merged)
  return merged
}

export function mapManualRelationshipTargets(
  entry: CharacterRosterEntry,
  renameByOriginal: ReadonlyMap<string, string>,
  finalNames: ReadonlySet<string>,
): CharacterRosterEntry {
  const seen = new Set<string>()
  const relationships: CharacterRosterRelationship[] = []
  for (const relationship of entry.relationships) {
    const target = renameByOriginal.get(relationship.target) ?? relationship.target
    // Omitted manual entries are deletes. Their structural edges must be
    // removed in this same commit; no stale relationship can survive.
    if (!finalNames.has(target) || target === entry.name) continue
    const key = `${target}\u0000${relationship.relation}`
    if (seen.has(key)) continue
    seen.add(key)
    relationships.push({ target, relation: relationship.relation })
  }
  return {
    ...entry,
    relationships: relationships.sort((left, right) => (
      compareRosterText(left.target, right.target) || compareRosterText(left.relation, right.relation)
    )),
  }
}

export function resolveManualEntries(
  request: CharacterRosterCommitRequest,
  existingEntries: CharacterRosterEntry[],
): { entries: CharacterRosterEntry[]; renameByOriginal: Map<string, string> } {
  const renames = request.renames ?? []
  const existingByName = new Map(existingEntries.map(entry => [entry.name, entry]))
  const finalNames = new Set(request.entries.map(entry => entry.name))
  const renameByOriginal = new Map(renames.map(rename => [rename.originalName, rename.newName]))
  const renameByNew = new Map(renames.map(rename => [rename.newName, rename.originalName]))

  for (const rename of renames) {
    if (!existingByName.has(rename.originalName)) {
      throw new Error(`角色「${rename.originalName}」不存在，无法改名`)
    }
    if (!finalNames.has(rename.newName)) {
      throw new Error(`角色改名「${rename.originalName} → ${rename.newName}」与保存内容不一致`)
    }
  }

  const entries = request.entries.map((candidate) => {
    const originalName = renameByNew.get(candidate.name) ?? candidate.name
    const existing = existingByName.get(originalName)
    const mapped = mapManualRelationshipTargets(candidate, renameByOriginal, finalNames)
    const withLegacyNotes = existing?.legacyRelationshipNotes && !mapped.legacyRelationshipNotes
      ? { ...mapped, legacyRelationshipNotes: existing.legacyRelationshipNotes }
      : mapped
    if (!withLegacyNotes.currentState) return withLegacyNotes
    const provenance = { ...withLegacyNotes.currentState.provenance }
    for (const field of CHARACTER_STATE_TEXT_FIELDS) {
      if ((existing?.currentState?.[field] ?? '') !== withLegacyNotes.currentState[field]) {
        provenance[field] = {
          kind: 'author',
          chapterNumber: withLegacyNotes.currentState.updatedAtChapter,
        }
      } else if (existing?.currentState?.provenance?.[field]) {
        provenance[field] = existing.currentState.provenance[field]
      }
    }
    return {
      ...withLegacyNotes,
      currentState: { ...withLegacyNotes.currentState, provenance },
    }
  })
  assertRelationshipClosure(entries)
  return { entries, renameByOriginal }
}
