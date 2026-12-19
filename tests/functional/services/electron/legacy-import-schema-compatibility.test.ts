import { createRequire } from 'node:module'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

import { closeProjectDatabase, getProjectDb, initProjectDatabase } from '../../../../electron/database'

const require = createRequire(import.meta.url)
const Database = require('better-sqlite3') as typeof import('better-sqlite3')
const roots: string[] = []

const NEW_SCHEMA_IMPORT_TABLES = [
  'import_runs',
  'import_run_chapters',
  'import_run_sources',
  'import_run_source_chapters',
  'import_run_receipts',
  'import_source_chapter_map',
  'import_source_aliases',
  'import_legacy_identity_bridge',
  'import_reference_documents',
  'study_dossiers',
  'finalized_draft_import_operations',
  'import_global_fact_operations',
]

const RETAINED_LEGACY_TABLES = [
  'import_runs',
  'import_run_chapters',
  'import_run_sources',
  'import_run_source_chapters',
  'import_run_receipts',
  'import_source_chapter_map',
  'import_source_aliases',
  'import_legacy_identity_bridge',
  'import_source_identity',
]

afterEach(() => {
  closeProjectDatabase()
  for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true })
})

function tableNames(): string[] {
  return (getProjectDb()!.prepare(
    "SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name",
  ).all() as Array<{ name: string }>).map(row => row.name)
}

function makeLegacyImportProject(): string {
  const projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ai-novel-legacy-import-'))
  roots.push(projectRoot)
  const velaRoot = path.join(projectRoot, '.vela')
  fs.mkdirSync(velaRoot, { recursive: true })
  const db = new Database(path.join(velaRoot, 'vela.db'))
  db.exec(`
    CREATE TABLE import_runs (
      id TEXT PRIMARY KEY,
      purpose TEXT NOT NULL DEFAULT 'reference',
      stage TEXT NOT NULL DEFAULT 'author-commit',
      status TEXT NOT NULL DEFAULT 'failed',
      manifest_chapter_count INTEGER NOT NULL DEFAULT 0,
      manifest_word_count INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE import_run_chapters (
      run_id TEXT NOT NULL,
      chapter_number INTEGER NOT NULL,
      content_snapshot TEXT NOT NULL,
      PRIMARY KEY (run_id, chapter_number)
    );
    CREATE TABLE import_run_sources (
      run_id TEXT NOT NULL,
      source_id TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'completed',
      word_count INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (run_id, source_id)
    );
    CREATE TABLE import_run_source_chapters (
      run_id TEXT NOT NULL,
      source_id TEXT NOT NULL,
      source_chapter_number INTEGER NOT NULL,
      content_snapshot TEXT NOT NULL,
      PRIMARY KEY (run_id, source_id, source_chapter_number)
    );
    CREATE TABLE import_run_receipts (
      run_id TEXT NOT NULL,
      stage TEXT NOT NULL,
      batch_id TEXT NOT NULL,
      payload_json TEXT NOT NULL,
      PRIMARY KEY (run_id, stage, batch_id)
    );
    CREATE TABLE import_source_chapter_map (
      purpose TEXT NOT NULL,
      source_id TEXT NOT NULL,
      source_chapter_number INTEGER NOT NULL,
      chapter_number INTEGER NOT NULL,
      PRIMARY KEY (purpose, source_id, source_chapter_number)
    );
    CREATE TABLE import_source_aliases (
      alias_digest TEXT PRIMARY KEY,
      alias_kind TEXT NOT NULL,
      source_id TEXT NOT NULL
    );
    CREATE TABLE import_legacy_identity_bridge (
      id TEXT PRIMARY KEY,
      ciphertext_hex TEXT NOT NULL,
      iv_hex TEXT NOT NULL,
      auth_tag_hex TEXT NOT NULL
    );
    CREATE TABLE import_source_identity (
      id TEXT PRIMARY KEY,
      salt_hex TEXT NOT NULL
    );
    INSERT INTO import_runs (id, purpose, stage, status, manifest_chapter_count, manifest_word_count)
      VALUES ('legacy-run', 'author-manuscript', 'author-commit', 'failed', 1, 37);
    INSERT INTO import_run_chapters (run_id, chapter_number, content_snapshot)
      VALUES ('legacy-run', 1, '旧版导入冻结正文。');
    INSERT INTO import_run_sources (run_id, source_id, status, word_count)
      VALUES ('legacy-run', 'legacy-source', 'completed', 37);
    INSERT INTO import_run_source_chapters (run_id, source_id, source_chapter_number, content_snapshot)
      VALUES ('legacy-run', 'legacy-source', 1, '旧版导入冻结正文。');
    INSERT INTO import_run_receipts (run_id, stage, batch_id, payload_json)
      VALUES ('legacy-run', 'author-commit', 'chapter:1', '{}');
    INSERT INTO import_source_chapter_map (purpose, source_id, source_chapter_number, chapter_number)
      VALUES ('author-manuscript', 'legacy-source', 1, 1);
    INSERT INTO import_source_aliases (alias_digest, alias_kind, source_id)
      VALUES ('legacy-alias', 'file', 'legacy-source');
    INSERT INTO import_legacy_identity_bridge (id, ciphertext_hex, iv_hex, auth_tag_hex)
      VALUES ('main', 'ciphertext', 'iv', 'tag');
    INSERT INTO import_source_identity (id, salt_hex)
      VALUES ('main', '${'a'.repeat(64)}');
  `)
  db.close()
  return projectRoot
}

describe('import-run schema retirement compatibility', () => {
  it('does not create retired import-run or study tables in a fresh project', () => {
    const projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ai-novel-fresh-schema-'))
    roots.push(projectRoot)
    initProjectDatabase(projectRoot)

    const tables = tableNames()
    for (const retired of NEW_SCHEMA_IMPORT_TABLES) {
      expect(tables).not.toContain(retired)
    }
    expect(tables).toEqual(expect.arrayContaining([
      'drafts',
      'finalization_outbox',
      'idempotency_keys',
      'summary_snapshots',
      'continuity_projection_meta',
    ]))
  })

  it('opens an existing project with legacy import tables without mutating or dropping their data', () => {
    const projectRoot = makeLegacyImportProject()

    expect(() => initProjectDatabase(projectRoot)).not.toThrow()

    const db = getProjectDb()!
    const tables = tableNames()
    for (const retained of RETAINED_LEGACY_TABLES) {
      expect(tables).toContain(retained)
    }
    expect(db.prepare("SELECT stage, status, manifest_word_count FROM import_runs WHERE id = 'legacy-run'").get())
      .toEqual({ stage: 'author-commit', status: 'failed', manifest_word_count: 37 })
    expect(db.prepare("SELECT content_snapshot FROM import_run_chapters WHERE run_id = 'legacy-run'").get())
      .toEqual({ content_snapshot: '旧版导入冻结正文。' })
    expect(db.prepare("SELECT salt_hex FROM import_source_identity WHERE id = 'main'").get())
      .toEqual({ salt_hex: 'a'.repeat(64) })
    expect(db.prepare("SELECT COUNT(*) AS count FROM import_source_aliases").get()).toEqual({ count: 1 })
    expect(db.prepare("SELECT COUNT(*) AS count FROM import_legacy_identity_bridge").get()).toEqual({ count: 1 })
  })
})
