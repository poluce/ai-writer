/**
 * Pure normalization and validation for untrusted roster commit requests.
 *
 * Every field-level error message and ordering rule here is part of the
 * repository boundary contract: malformed candidates fail closed before any
 * SQLite transaction starts. The module has no database or Electron imports.
 */
import {
  CHARACTER_ROSTER_ROLES,
  CHARACTER_ROSTER_SCHEMA_VERSION,
  CHARACTER_STATE_TEXT_FIELDS,
  characterRosterIdentityKey,
  type CharacterRosterCharacterState,
  type CharacterRosterCommitIntent,
  type CharacterRosterCommitRequest,
  type CharacterRosterEntry,
  type CharacterRosterRename,
  type CharacterRosterRelationship,
  type CharacterRosterRole,
  type CharacterStateFieldProvenance,
} from '../../../src/shared/character-roster'
import {
  normalizeCharacterStance,
  parseCharacterStance,
} from '../../../src/shared/character-stance'
import type { FinalizedSourceIdentity } from '../../../src/shared/finalized-continuity'
import { canonicalRosterEntries, hashRosterText } from './roster-projection'
import {
  compareRosterText,
  isObject,
  requiredText,
  requiredTextOrFiniteNumber,
} from './roster-values'

function isRosterRole(value: unknown): value is CharacterRosterRole {
  return typeof value === 'string'
    && (CHARACTER_ROSTER_ROLES as readonly string[]).includes(value)
}

export function normalizeFinalizedSource(value: unknown): FinalizedSourceIdentity {
  if (!isObject(value)) throw new Error('定稿来源收据格式无效')
  const finalizationId = requiredText(value.finalizationId, '定稿来源 ID')
  const contentHash = requiredText(value.contentHash, '定稿正文哈希')
  if (
    !Number.isSafeInteger(value.draftId) || (value.draftId as number) < 1
    || !Number.isSafeInteger(value.chapterNumber) || (value.chapterNumber as number) < 1
    || !finalizationId
    || !/^[a-f0-9]{64}$/u.test(contentHash)
  ) throw new Error('定稿来源收据格式无效')
  return {
    draftId: value.draftId as number,
    finalizationId,
    chapterNumber: value.chapterNumber as number,
    contentHash,
  }
}

function normalizeFieldProvenance(value: unknown): CharacterStateFieldProvenance {
  if (!isObject(value)) throw new Error('角色状态来源格式无效')
  if (value.kind === 'legacy') return { kind: 'legacy' }
  if (value.kind === 'author') {
    if (!Number.isSafeInteger(value.chapterNumber) || (value.chapterNumber as number) < 0) {
      throw new Error('作者角色状态章节无效')
    }
    return { kind: 'author', chapterNumber: value.chapterNumber as number }
  }
  if (value.kind === 'derived') {
    return { kind: 'derived', source: normalizeFinalizedSource(value.source) }
  }
  throw new Error('角色状态来源类型无效')
}

function normalizeState(value: unknown): CharacterRosterCharacterState | undefined {
  if (value === undefined) return undefined
  if (!isObject(value)) throw new Error('角色动态状态格式无效')
  const updatedAtChapter = value.updatedAtChapter
  if (!Number.isSafeInteger(updatedAtChapter) || (updatedAtChapter as number) < 0) {
    throw new Error('角色动态状态章节号无效')
  }
  const rawProvenance = value.provenance === undefined ? {} : value.provenance
  if (!isObject(rawProvenance)) throw new Error('角色状态来源格式无效')
  const provenance: NonNullable<CharacterRosterCharacterState['provenance']> = {}
  for (const field of CHARACTER_STATE_TEXT_FIELDS) {
    const normalizedValue = requiredText(value[field], `角色状态 ${field}`)
    if (Object.hasOwn(rawProvenance, field)) {
      provenance[field] = normalizeFieldProvenance(rawProvenance[field])
    } else if (normalizedValue) {
      // Pre-v2 and non-manual generation values stay visible but never become author facts.
      provenance[field] = { kind: 'legacy' }
    }
  }
  return {
    location: requiredText(value.location, '角色当前位置'),
    powerLevel: requiredText(value.powerLevel, '角色修为境界'),
    physicalState: requiredText(value.physicalState, '角色身体状态'),
    mentalState: requiredText(value.mentalState, '角色心理状态'),
    keyItems: requiredText(value.keyItems, '角色关键道具'),
    recentEvents: requiredText(value.recentEvents, '角色最近事件'),
    updatedAtChapter: updatedAtChapter as number,
    ...(Object.keys(provenance).length > 0 ? { provenance } : {}),
  }
}

export function isCommitIntent(value: unknown): value is CharacterRosterCommitIntent {
  return value === 'initialize'
    || value === 'architecture_generation'
    || value === 'legacy_repair'
    || value === 'legacy_cards_adoption'
    || value === 'roster_repair'
    || value === 'manual_edit'
    || value === 'novel_import'
    || value === 'blueprint_sync'
    || value === 'chapter_progress'
}

export function isManualEditIntent(intent: CharacterRosterCommitIntent): boolean {
  return intent === 'manual_edit'
}

export function isLegacyEvidenceIntent(intent: CharacterRosterCommitIntent): boolean {
  return intent === 'legacy_repair' || intent === 'legacy_cards_adoption'
}

function normalizeRelationships(value: unknown, ownerName: string): CharacterRosterRelationship[] {
  if (!Array.isArray(value)) throw new Error(`角色「${ownerName}」的关系必须是列表`)
  const seen = new Set<string>()
  return value.map((relationship, index) => {
    if (!isObject(relationship)) {
      throw new Error(`角色「${ownerName}」的第 ${index + 1} 条关系格式无效`)
    }
    const target = requiredText(relationship.target, `角色「${ownerName}」的关系目标`)
    const relation = requiredText(relationship.relation, `角色「${ownerName}」的关系说明`)
    if (!target) throw new Error(`角色「${ownerName}」的关系目标不能为空`)
    if (!relation) throw new Error(`角色「${ownerName}」的关系说明不能为空`)
    if (target === ownerName) throw new Error(`角色「${ownerName}」不能建立自指关系`)
    const key = `${target}\u0000${relation}`
    if (seen.has(key)) throw new Error(`角色「${ownerName}」存在重复关系`)
    seen.add(key)
    return { target, relation }
  }).sort((left, right) => (
    compareRosterText(left.target, right.target) || compareRosterText(left.relation, right.relation)
  ))
}

function normalizeEntry(
  value: unknown,
  allowLegacyRelationshipNotes: boolean,
): CharacterRosterEntry {
  if (!isObject(value)) throw new Error('角色名单条目格式无效')
  const name = requiredText(value.name, '角色名')
  if (!name) throw new Error('角色名不能为空')
  if (!isRosterRole(value.role)) throw new Error(`角色「${name}」的定位无效`)
  if (value.stance !== undefined && value.stance !== null && value.stance !== '') {
    if (typeof value.stance !== 'string' || parseCharacterStance(value.stance) === null) {
      throw new Error(`角色「${name}」的立场无效`)
    }
  }

  if (Object.hasOwn(value, 'legacyRelationshipNotes') && !allowLegacyRelationshipNotes) {
    throw new Error('只有手工角色管理可以提交自由文本关系')
  }
  const legacyRelationshipNotes = allowLegacyRelationshipNotes && typeof value.legacyRelationshipNotes === 'string'
    ? value.legacyRelationshipNotes.trim()
    : undefined
  return {
    name,
    role: value.role,
    stance: normalizeCharacterStance(value.stance, value.role),
    gender: requiredText(value.gender, `角色「${name}」的性别`),
    age: requiredTextOrFiniteNumber(value.age, `角色「${name}」的年龄`),
    appearance: requiredText(value.appearance, `角色「${name}」的外貌`),
    personality: requiredText(value.personality, `角色「${name}」的性格`),
    background: requiredText(value.background, `角色「${name}」的背景`),
    abilities: requiredText(value.abilities, `角色「${name}」的能力`),
    motivation: requiredText(value.motivation, `角色「${name}」的动机`),
    relationships: normalizeRelationships(value.relationships, name),
    arc: requiredText(value.arc, `角色「${name}」的弧光`),
    notes: requiredText(value.notes, `角色「${name}」的备注`),
    currentState: normalizeState(value.currentState),
    ...(legacyRelationshipNotes ? { legacyRelationshipNotes } : {}),
  }
}

function normalizeRenames(value: unknown, intent: CharacterRosterCommitIntent): CharacterRosterRename[] | undefined {
  if (value === undefined) return undefined
  if (!isManualEditIntent(intent)) {
    throw new Error('只有手工角色管理可以提交角色改名映射')
  }
  if (!Array.isArray(value)) throw new Error('角色改名映射必须是列表')
  const renames = value.map((raw) => {
    if (!isObject(raw)) throw new Error('角色改名映射格式无效')
    const originalName = requiredText(raw.originalName, '角色改名原名')
    const newName = requiredText(raw.newName, '角色改名新名')
    if (!originalName || !newName) throw new Error('角色改名原名和新名不能为空')
    if (originalName === newName) throw new Error('角色改名必须产生新的身份')
    return { originalName, newName }
  })
  if (
    new Set(renames.map(rename => rename.originalName)).size !== renames.length
    || new Set(renames.map(rename => rename.newName)).size !== renames.length
  ) throw new Error('角色改名原名和目标名必须唯一')
  return renames
}

export function normalizeRosterCommitRequest(value: unknown): CharacterRosterCommitRequest {
  if (!isObject(value)) throw new Error('角色名单提交请求格式无效')
  const operationId = requiredText(value.operationId, '操作 ID')
  if (!operationId) throw new Error('操作 ID 不能为空')
  if (value.schemaVersion !== CHARACTER_ROSTER_SCHEMA_VERSION) {
    throw new Error('角色名单 schema 版本不受支持')
  }
  if (!Number.isSafeInteger(value.expectedRevision) || (value.expectedRevision as number) < 0) {
    throw new Error('角色名单 revision 无效')
  }
  const intent = value.intent === undefined ? 'initialize' : value.intent
  if (!isCommitIntent(intent)) throw new Error('角色名单提交意图无效')
  if (!Array.isArray(value.entries) || (value.entries.length === 0 && !isManualEditIntent(intent))) {
    throw new Error('角色名单不能为空')
  }

  const source = value.source === undefined ? undefined : normalizeFinalizedSource(value.source)
  if (intent === 'chapter_progress' && !source) throw new Error('章节状态更新缺少定稿来源收据')
  if (intent !== 'chapter_progress' && source) throw new Error('只有章节状态更新可携带定稿来源收据')
  const entries = value.entries.map(entry => normalizeEntry(entry, isManualEditIntent(intent)))
  const names = new Set(entries.map(entry => characterRosterIdentityKey(entry.name)))
  if (names.size !== entries.length) throw new Error('角色名必须唯一')
  // 批量生成/导入/蓝图/定稿的增量候选可以引用“本次没有变化”的既有角色；
  // 手工候选还可能带着改名前或刚删除的目标。它们都必须先由深 module 与
  // 当前事实合并/转换，再用完整名单校验闭包。只有空项目初始化和旧图谱
  // 修复需要在候选本身上直接闭合。
  if (intent === 'initialize' || intent === 'legacy_repair') {
    for (const entry of entries) {
      for (const relationship of entry.relationships) {
        if (!names.has(characterRosterIdentityKey(relationship.target))) {
          throw new Error(`角色「${entry.name}」引用了不存在的关系目标「${relationship.target}」`)
        }
      }
    }
  }
  const renames = normalizeRenames(value.renames, intent)
  let expectedLegacyMarkdown: string | undefined
  if (isLegacyEvidenceIntent(intent)) {
    if (typeof value.expectedLegacyMarkdown !== 'string') {
      throw new Error('旧角色图谱证据缺失，已拒绝修复')
    }
    expectedLegacyMarkdown = value.expectedLegacyMarkdown
  }

  return {
    operationId,
    expectedRevision: value.expectedRevision as number,
    schemaVersion: CHARACTER_ROSTER_SCHEMA_VERSION,
    entries,
    ...(source ? { source } : {}),
    intent,
    ...(renames?.length ? { renames } : {}),
    ...(isLegacyEvidenceIntent(intent)
      ? { expectedLegacyMarkdown }
      : {}),
  }
}

/**
 * Idempotency fingerprint of a normalized commit request. Canonical entry
 * ordering keeps equivalent payloads stable across callers and map insertion
 * order; intent-specific evidence only participates where the intent uses it.
 */
export function rosterRequestPayloadHash(request: CharacterRosterCommitRequest): string {
  return hashRosterText(JSON.stringify({
    schemaVersion: request.schemaVersion,
    intent: request.intent ?? 'initialize',
    ...(isLegacyEvidenceIntent(request.intent ?? 'initialize')
      ? { expectedLegacyMarkdown: request.expectedLegacyMarkdown }
      : {}),
    ...(request.intent === 'manual_edit' ? { renames: request.renames ?? [] } : {}),
    ...(request.source ? { source: request.source } : {}),
    entries: canonicalRosterEntries(request.entries),
  }))
}
