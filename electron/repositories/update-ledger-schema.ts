import type BetterSqlite3 from 'better-sqlite3'

/** 测试库或旧连接上补齐更新账本表；正式打开路径仍由 database-schema 创建。 */
export function ensureUpdateLedgerSchema(db: BetterSqlite3.Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS update_resource_revisions (
      resource_key TEXT PRIMARY KEY,
      revision INTEGER NOT NULL DEFAULT 1 CHECK(revision >= 1),
      changed_chapters TEXT NOT NULL DEFAULT '[]',
      deleted INTEGER NOT NULL DEFAULT 0 CHECK(deleted IN (0, 1)),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS project_information_snapshots (
      revision INTEGER PRIMARY KEY CHECK(revision >= 1),
      fields_json TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS update_watch_settings (
      id TEXT PRIMARY KEY CHECK(id = 'main'),
      project_information INTEGER NOT NULL DEFAULT 1 CHECK(project_information IN (0, 1)),
      architecture INTEGER NOT NULL DEFAULT 0 CHECK(architecture IN (0, 1)),
      blueprint INTEGER NOT NULL DEFAULT 0 CHECK(blueprint IN (0, 1)),
      characters INTEGER NOT NULL DEFAULT 0 CHECK(characters IN (0, 1)),
      narrative_threads INTEGER NOT NULL DEFAULT 0 CHECK(narrative_threads IN (0, 1)),
      interface_state INTEGER NOT NULL DEFAULT 1 CHECK(interface_state IN (0, 1)),
      files_json TEXT NOT NULL DEFAULT '[]',
      agents_watch_seeded INTEGER NOT NULL DEFAULT 0 CHECK(agents_watch_seeded IN (0, 1))
    );
    INSERT OR IGNORE INTO update_watch_settings (id) VALUES ('main');
    CREATE TABLE IF NOT EXISTS update_conversation_cursors (
      conversation_id TEXT PRIMARY KEY,
      read_revisions_json TEXT NOT NULL DEFAULT '{}',
      notified_revisions_json TEXT NOT NULL DEFAULT '{}',
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `)
  const watchColumns = db.prepare('PRAGMA table_info(update_watch_settings)').all() as Array<{ name: string }>
  if (!watchColumns.some(column => column.name === 'interface_state')) {
    db.exec('ALTER TABLE update_watch_settings ADD COLUMN interface_state INTEGER NOT NULL DEFAULT 1 CHECK(interface_state IN (0, 1))')
  }
  if (!watchColumns.some(column => column.name === 'agents_watch_seeded')) {
    db.exec('ALTER TABLE update_watch_settings ADD COLUMN agents_watch_seeded INTEGER NOT NULL DEFAULT 0 CHECK(agents_watch_seeded IN (0, 1))')
  }
}
