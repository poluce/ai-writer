import type BetterSqlite3 from 'better-sqlite3'

import {
  DRAFT_UNIT_ALGORITHM_VERSION,
  countDraftUnits,
} from '../../src/shared/draft-units'

const METRIC_KEY = 'draft-units'

export interface DraftUnitMigrationStats {
  drafts: number
  revisions: number
}

function tableExists(db: BetterSqlite3.Database, tableName: string): boolean {
  return Boolean(db.prepare(`
    SELECT 1 AS value
    FROM sqlite_master
    WHERE type = 'table' AND name = ?
  `).get(tableName))
}

function metricVersion(db: BetterSqlite3.Database): number {
  const row = db.prepare(`
    SELECT version FROM text_metric_versions WHERE metric = ?
  `).get(METRIC_KEY) as { version: number } | undefined
  return row?.version ?? 0
}

function migrateContentBackedCounts(
  db: BetterSqlite3.Database,
  tableName: 'drafts' | 'revisions',
): number {
  if (!tableExists(db, tableName) || !tableExists(db, 'contents')) return 0
  const rows = db.prepare(`
    SELECT records.id, records.word_count, contents.body
    FROM ${tableName} AS records
    JOIN contents ON contents.id = records.content_id
  `).all() as Array<{ id: number; word_count: number; body: string }>
  const update = db.prepare(`UPDATE ${tableName} SET word_count = ? WHERE id = ?`)
  let changed = 0
  for (const row of rows) {
    const wordCount = countDraftUnits(row.body)
    if (row.word_count === wordCount) continue
    update.run(wordCount, row.id)
    changed += 1
  }
  return changed
}

/**
 * Recalculate every reconstructable cached prose count exactly once per
 * algorithm version. The migration is transactional and fail-closed: the
 * version marker is written only after all count updates succeed.
 */
export function migrateDraftUnitCounts(db: BetterSqlite3.Database): DraftUnitMigrationStats {
  db.exec(`
    CREATE TABLE IF NOT EXISTS text_metric_versions (
      metric TEXT PRIMARY KEY,
      version INTEGER NOT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    )
  `)

  if (metricVersion(db) >= DRAFT_UNIT_ALGORITHM_VERSION) {
    return { drafts: 0, revisions: 0 }
  }

  return db.transaction(() => {
    const stats: DraftUnitMigrationStats = {
      drafts: migrateContentBackedCounts(db, 'drafts'),
      revisions: migrateContentBackedCounts(db, 'revisions'),
    }
    db.prepare(`
      INSERT INTO text_metric_versions (metric, version, updated_at)
      VALUES (?, ?, datetime('now'))
      ON CONFLICT(metric) DO UPDATE SET
        version = excluded.version,
        updated_at = excluded.updated_at
    `).run(METRIC_KEY, DRAFT_UNIT_ALGORITHM_VERSION)
    return stats
  })()
}
