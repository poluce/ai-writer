/**
 * Commit-time policy planning for the roster repository.
 *
 * The planner decides whether a normalized request may touch the current
 * roster, then dispatches to the matching merge/adoption/manual transformation
 * and reports what the transaction must persist. It performs no SQL itself;
 * incremental finalization checks arrive through guards.
 */
import type {
  CharacterRosterCommitIntent,
  CharacterRosterCommitRequest,
  CharacterRosterEntry,
  CharacterRosterMigrationState,
  CharacterRosterStatus,
} from '../../../src/shared/character-roster'
import {
  mergeGeneratedEntriesWithExisting,
  mergeIncrementalEntries,
  resolveManualEntries,
  type IncrementalFinalizationGuards,
} from './roster-merge'
import { isManualEditIntent } from './roster-normalization'

export interface RosterCommitMeta {
  migration_state: CharacterRosterMigrationState
  legacy_markdown: string
}

export interface RosterCommitPlan {
  intent: CharacterRosterCommitIntent
  committedEntries: CharacterRosterEntry[]
  renameByOriginal: Map<string, string>
  isManualEdit: boolean
  isLegacyCardsAdoption: boolean
  preserveCards: boolean
}

export function planRosterCommit(
  request: CharacterRosterCommitRequest,
  meta: RosterCommitMeta,
  existingEntries: CharacterRosterEntry[],
  currentStatus: CharacterRosterStatus,
  guards: IncrementalFinalizationGuards,
): RosterCommitPlan {
  const intent = request.intent ?? 'initialize'
  const maySafelyRegenerate = intent === 'architecture_generation'
  const isLegacyRepair = intent === 'legacy_repair'
  const isLegacyCardsAdoption = intent === 'legacy_cards_adoption'
  const isRosterRepair = intent === 'roster_repair'
  const isManualEdit = isManualEditIntent(intent)
  const isIncremental = intent === 'blueprint_sync' || intent === 'chapter_progress'
  const isNovelImport = intent === 'novel_import'
  if (currentStatus === 'legacy_repair_required' && !isLegacyRepair) {
    throw new Error('检测到旧角色图谱且没有角色卡：当前状态为 legacy_repair_required，角色卡数量为 0。')
  }
  if (currentStatus === 'inconsistent' && !isLegacyCardsAdoption && !isRosterRepair) {
    if (meta.migration_state === 'legacy_cards_preserved') {
      throw new Error('已有角色卡受到保护：migration_state 为 legacy_cards_preserved，当前写入不是 repair。')
    }
    throw new Error('角色名单状态不一致，已拒绝覆盖：当前状态为 inconsistent。')
  }
  if (isRosterRepair && existingEntries.length === 0) {
    throw new Error('当前没有可修复的角色卡：repair 需要至少一张现有角色卡，实际数量为 0。')
  }
  if (isLegacyRepair) {
    if (currentStatus !== 'legacy_repair_required' || existingEntries.length > 0) {
      throw new Error('当前项目不需要旧角色图谱修复，已拒绝覆盖')
    }
    if (request.expectedLegacyMarkdown !== meta.legacy_markdown) {
      throw new Error('旧角色图谱已变更，已拒绝将过期修复结果写入项目')
    }
  } else if (isLegacyCardsAdoption) {
    if (meta.migration_state !== 'legacy_cards_preserved' || existingEntries.length === 0) {
      throw new Error('当前项目没有可安全采用的既有角色卡，已拒绝重建图谱')
    }
    if (request.expectedLegacyMarkdown !== meta.legacy_markdown) {
      throw new Error('旧角色图谱已变更，已拒绝使用过期快照重建图谱')
    }
    const candidateNames = new Set(request.entries.map(entry => entry.name))
    const existingNames = new Set(existingEntries.map(entry => entry.name))
    if (
      candidateNames.size !== existingNames.size
      || [...candidateNames].some(name => !existingNames.has(name))
    ) {
      throw new Error('既有角色卡已变更，已拒绝使用过期快照重建图谱')
    }
  } else if (
    !maySafelyRegenerate
    && !isManualEdit
    && !isIncremental
    && !isNovelImport
    && !isRosterRepair
    && (meta.migration_state !== 'empty' || existingEntries.length > 0)
  ) {
    throw new Error('已有角色数据受到保护；请使用后续的显式迁移或编辑流程')
  }

  let renameByOriginal = new Map<string, string>()
  const committedEntries = isLegacyCardsAdoption || isRosterRepair
    ? existingEntries
    : isManualEdit
      ? (() => {
          const resolved = resolveManualEntries(request, existingEntries)
          renameByOriginal = resolved.renameByOriginal
          return resolved.entries
        })()
      : maySafelyRegenerate || isNovelImport
        ? mergeGeneratedEntriesWithExisting(request.entries, existingEntries)
        : isIncremental
            ? mergeIncrementalEntries(
              request.entries,
              existingEntries,
              intent as Extract<CharacterRosterCommitIntent, 'blueprint_sync' | 'chapter_progress'>,
              request.source,
              guards,
            )
          : request.entries
  return {
    intent,
    committedEntries,
    renameByOriginal,
    isManualEdit,
    isLegacyCardsAdoption,
    preserveCards: isLegacyCardsAdoption || isRosterRepair,
  }
}
