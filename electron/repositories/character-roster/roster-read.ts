/**
 * Read model for the structured character roster.
 *
 * Builds the deterministic snapshot from persisted meta, cards and the stored
 * projection, classifies its fail-closed status, and verifies the read-back of
 * a committed transaction.
 */
import type BetterSqlite3 from 'better-sqlite3'

import {
  CHARACTER_ROSTER_SCHEMA_VERSION,
  type CharacterRosterEntry,
  type CharacterRosterSnapshot,
  type CharacterRosterStatus,
} from '../../../src/shared/character-roster'
import { DEFAULT_WRITING_LANGUAGE, type WritingLanguage } from '../../../src/shared/writing-language'
import { ProjectCoreRepository } from '../project-core-repository'
import {
  canonicalRosterEntries,
  hashRosterText,
  renderCharacterRosterMarkdown,
  sortedRosterEntries,
} from './roster-projection'
import { deriveRosterStatus } from './roster-status'
import {
  readProjectedCharactersArch,
  readRosterMeta,
  readStoredCharactersArch,
  readStoredRosterEntries,
} from './roster-storage'

export function readRosterWritingLanguage(): WritingLanguage {
  return ProjectCoreRepository.get()?.writingLanguage ?? DEFAULT_WRITING_LANGUAGE
}

export function readRosterSnapshot(db: BetterSqlite3.Database): CharacterRosterSnapshot {
  const meta = readRosterMeta(db)
  const entries = sortedRosterEntries(readStoredRosterEntries())
  const writingLanguage = readRosterWritingLanguage()
  const currentProjection = readStoredCharactersArch(db)
  const localizedProjection = renderCharacterRosterMarkdown(entries, writingLanguage)
  const previousLanguageProjection = renderCharacterRosterMarkdown(
    entries,
    writingLanguage === 'en-US' ? 'zh-CN' : 'en-US',
  )
  // A project may change writing language after a ready roster was committed.
  // Keep that exact historical projection readable; the next roster commit
  // rewrites it in the current project language without changing facts.
  const renderedMarkdown = (
    meta.migration_state === 'ready'
    && currentProjection === previousLanguageProjection
    && meta.projection_hash === hashRosterText(previousLanguageProjection)
  ) ? previousLanguageProjection : localizedProjection
  const projectionHash = hashRosterText(renderedMarkdown)
  return {
    schemaVersion: CHARACTER_ROSTER_SCHEMA_VERSION,
    revision: meta.revision,
    migrationState: meta.migration_state,
    status: deriveRosterStatus(meta, entries, renderedMarkdown, currentProjection),
    entries,
    renderedMarkdown,
    projectionHash,
    factHash: meta.fact_hash,
    ...(meta.legacy_markdown ? { legacyMarkdown: meta.legacy_markdown } : {}),
  }
}

export function assertRosterReadBack(
  db: BetterSqlite3.Database,
  expectedRevision: number,
  expectedEntries: CharacterRosterEntry[],
  expectedProjection: string,
  expectedProjectionHash: string,
  expectedFactHash: string,
): CharacterRosterSnapshot {
  const snapshot = readRosterSnapshot(db)
  const expectedStatus: CharacterRosterStatus = expectedEntries.length > 0 ? 'ready' : 'empty'
  if (
    snapshot.revision !== expectedRevision
    || snapshot.migrationState !== 'ready'
    || snapshot.status !== expectedStatus
    || snapshot.projectionHash !== expectedProjectionHash
    || snapshot.factHash !== expectedFactHash
    || snapshot.renderedMarkdown !== expectedProjection
    || JSON.stringify(canonicalRosterEntries(snapshot.entries)) !== JSON.stringify(canonicalRosterEntries(expectedEntries))
  ) {
    throw new Error('角色名单提交回读校验失败')
  }
  if (readProjectedCharactersArch(db) !== expectedProjection) {
    throw new Error('角色图谱投影回读校验失败')
  }
  return snapshot
}
