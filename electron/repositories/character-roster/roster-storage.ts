/**
 * SQLite persistence primitives for the structured character roster.
 *
 * Owns the roster meta row, stored projection reads, card upserts, blueprint
 * reference maintenance, and finalized-source evidence checks. Transaction
 * boundaries and the public read/commit guards remain in the facade.
 */
import type BetterSqlite3 from 'better-sqlite3'

import type {
  CharacterRosterEntry,
  CharacterRosterMigrationState,
} from '../../../src/shared/character-roster'
import type { FinalizedSourceIdentity } from '../../../src/shared/finalized-continuity'
import { getProjectDb } from '../../database'
import { CharacterRepository } from '../character-repository'
import { characterFromEntry, entryFromCharacter } from './roster-projection'

export interface CharacterRosterMetaRow {
  schema_version: number
  revision: number
  migration_state: CharacterRosterMigrationState
  legacy_markdown: string
  projection_hash: string
  fact_hash: string
}

export function requireRosterDb(): BetterSqlite3.Database {
  const db = getProjectDb()
  if (!db) throw new Error('项目数据库未打开')
  return db
}

export function readRosterMeta(db: BetterSqlite3.Database): CharacterRosterMetaRow {
  const row = db.prepare(`
    SELECT schema_version, revision, migration_state, legacy_markdown, projection_hash, fact_hash
    FROM character_roster_meta
    WHERE id = 'main'
  `).get() as CharacterRosterMetaRow | undefined
  if (!row) throw new Error('角色名单元数据未初始化')
  return row
}

export function readStoredCharactersArch(db: BetterSqlite3.Database): string {
  return (db.prepare(
    "SELECT COALESCE(characters_arch, '') AS characters_arch FROM project_core WHERE id = 'main'",
  ).get() as { characters_arch?: string } | undefined)?.characters_arch ?? ''
}

export function readProjectedCharactersArch(db: BetterSqlite3.Database): string | undefined {
  const core = db.prepare(
    "SELECT characters_arch FROM project_core WHERE id = 'main'",
  ).get() as { characters_arch?: string } | undefined
  return core?.characters_arch
}

export function readStoredRosterEntries(): CharacterRosterEntry[] {
  return CharacterRepository.getAll().map(entryFromCharacter)
}

export function hasFinalizedDraft(db: BetterSqlite3.Database, chapterNumber: number): boolean {
  return db.prepare(`
    SELECT 1
    FROM drafts
    WHERE chapter_number = ? AND status = 'finalized'
    LIMIT 1
  `).get(chapterNumber) !== undefined
}

export function assertCurrentFinalizedSource(
  db: BetterSqlite3.Database,
  source: FinalizedSourceIdentity,
): void {
  const row = db.prepare(`
    SELECT drafts.chapter_number AS chapterNumber, drafts.status,
           finalization_outbox.finalization_id AS finalizationId,
           finalization_outbox.content_hash AS contentHash
    FROM drafts
    JOIN finalization_outbox ON finalization_outbox.draft_id = drafts.id
    WHERE drafts.id = ?
  `).get(source.draftId) as {
    chapterNumber: number
    status: string
    finalizationId: string
    contentHash: string
  } | undefined
  if (
    !row
    || row.status !== 'finalized'
    || row.chapterNumber !== source.chapterNumber
    || row.finalizationId !== source.finalizationId
    || row.contentHash !== source.contentHash
  ) throw new Error('角色状态来源已失效，已拒绝过期后处理写入')
}

export function upsertRosterCards(entries: readonly CharacterRosterEntry[]): void {
  for (const entry of entries) CharacterRepository.upsert(characterFromEntry(entry))
}

export function replaceManualRosterCards(
  db: BetterSqlite3.Database,
  entries: readonly CharacterRosterEntry[],
): void {
  // 手工保存提交的是完整名单快照。先清空再回填使删除、改名（包括交换）
  // 与资料变更受同一事务保护；transaction 回滚时不会留下半个名单。
  db.prepare('DELETE FROM characters').run()
  for (const entry of entries) {
    CharacterRepository.upsert(characterFromEntry(entry))
  }
}

export function updateBlueprintReferencesForManualEdit(
  db: BetterSqlite3.Database,
  renameByOriginal: ReadonlyMap<string, string>,
  finalNames: ReadonlySet<string>,
): void {
  const blueprints = db.prepare('SELECT chapter_number, characters FROM blueprints').all() as Array<{
    chapter_number: number
    characters: string
  }>
  const updateBlueprint = db.prepare(`
    UPDATE blueprints
    SET characters = ?, updated_at = datetime('now')
    WHERE chapter_number = ?
  `)
  for (const blueprint of blueprints) {
    let rawNames: unknown
    try {
      rawNames = JSON.parse(blueprint.characters)
    } catch {
      throw new Error(`第 ${blueprint.chapter_number} 章蓝图角色列表损坏`)
    }
    if (!Array.isArray(rawNames) || !rawNames.every(name => typeof name === 'string')) {
      throw new Error(`第 ${blueprint.chapter_number} 章蓝图角色列表格式错误`)
    }
    const nextNames = rawNames
      .map(name => renameByOriginal.get(name) ?? name)
      .filter(name => finalNames.has(name))
      .filter((name, index, values) => values.indexOf(name) === index)
    if (JSON.stringify(nextNames) !== JSON.stringify(rawNames)) {
      updateBlueprint.run(JSON.stringify(nextNames), blueprint.chapter_number)
    }
  }
}

export function writeReadyRosterMeta(
  db: BetterSqlite3.Database,
  revision: number,
  projectionHash: string,
  factHash: string,
): void {
  db.prepare(`
    UPDATE character_roster_meta
    SET revision = ?, migration_state = 'ready', projection_hash = ?, fact_hash = ?, updated_at = datetime('now')
    WHERE id = 'main'
  `).run(revision, projectionHash, factHash)
}
