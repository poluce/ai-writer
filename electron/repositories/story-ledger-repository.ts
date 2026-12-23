import { getProjectDb } from '../database'

export const STORY_LEDGER_CATEGORIES = [
  'hardware',
  'milestone',
  'organization',
  'money',
  'timeline',
  'other',
] as const
export type StoryLedgerCategory = typeof STORY_LEDGER_CATEGORIES[number]

export interface StoryLedgerEntry {
  id: number
  category: StoryLedgerCategory
  entryKey: string
  title: string
  currentValue: string
  chapterNumber: number | null
  draftId: number | null
  evidence: string
  note: string
  createdAt: string
  updatedAt: string
}

export interface StoryLedgerHistoryRow {
  id: number
  entryId: number
  value: string
  chapterNumber: number | null
  draftId: number | null
  evidence: string
  note: string
  createdAt: string
}

export interface ChapterRollup {
  chapterNumber: number
  summary: string
  draftId: number | null
  updatedAt: string
}

function requireDb() {
  const db = getProjectDb()
  if (!db) throw new Error('项目数据库未打开')
  return db
}

function asCategory(value: string): StoryLedgerCategory {
  if ((STORY_LEDGER_CATEGORIES as readonly string[]).includes(value)) {
    return value as StoryLedgerCategory
  }
  throw new Error('登记分类无效')
}

function rowToEntry(row: Record<string, unknown>): StoryLedgerEntry {
  return {
    id: row.id as number,
    category: row.category as StoryLedgerCategory,
    entryKey: row.entry_key as string,
    title: row.title as string,
    currentValue: row.current_value as string,
    chapterNumber: typeof row.chapter_number === 'number' ? row.chapter_number : null,
    draftId: typeof row.draft_id === 'number' ? row.draft_id : null,
    evidence: typeof row.evidence === 'string' ? row.evidence : '',
    note: typeof row.note === 'string' ? row.note : '',
    createdAt: row.created_at as string,
    updatedAt: row.updated_at as string,
  }
}

export class StoryLedgerRepository {
  static list(filter: { category?: string; query?: string } = {}): StoryLedgerEntry[] {
    const clauses: string[] = []
    const params: unknown[] = []
    if (filter.category?.trim()) {
      clauses.push('category = ?')
      params.push(asCategory(filter.category.trim()))
    }
    if (filter.query?.trim()) {
      clauses.push('(entry_key LIKE ? OR title LIKE ? OR current_value LIKE ?)')
      const needle = `%${filter.query.trim()}%`
      params.push(needle, needle, needle)
    }
    const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : ''
    return (requireDb().prepare(`
      SELECT * FROM story_ledger_entries ${where}
      ORDER BY category ASC, entry_key ASC
    `).all(...params) as Record<string, unknown>[]).map(rowToEntry)
  }

  static getByKey(entryKey: string): StoryLedgerEntry | null {
    const row = requireDb().prepare('SELECT * FROM story_ledger_entries WHERE entry_key = ?')
      .get(entryKey.trim()) as Record<string, unknown> | undefined
    return row ? rowToEntry(row) : null
  }

  static listHistory(entryKey: string): StoryLedgerHistoryRow[] {
    const entry = this.getByKey(entryKey)
    if (!entry) return []
    return (requireDb().prepare(`
      SELECT * FROM story_ledger_history WHERE entry_id = ? ORDER BY id ASC
    `).all(entry.id) as Record<string, unknown>[]).map(row => ({
      id: row.id as number,
      entryId: row.entry_id as number,
      value: row.value as string,
      chapterNumber: typeof row.chapter_number === 'number' ? row.chapter_number : null,
      draftId: typeof row.draft_id === 'number' ? row.draft_id : null,
      evidence: typeof row.evidence === 'string' ? row.evidence : '',
      note: typeof row.note === 'string' ? row.note : '',
      createdAt: row.created_at as string,
    }))
  }

  static append(input: {
    category: string
    entryKey: string
    title: string
    value: string
    chapterNumber?: number | null
    draftId?: number | null
    evidence?: string
    note?: string
  }): StoryLedgerEntry {
    const category = asCategory(input.category.trim())
    const entryKey = input.entryKey.trim()
    const title = input.title.trim()
    const value = input.value.trim()
    if (!entryKey || entryKey.length > 80) throw new Error('登记标识无效')
    if (!title || title.length > 120) throw new Error('登记标题无效')
    if (!value || value.length > 500) throw new Error('登记值无效')

    const db = requireDb()
    const tx = db.transaction(() => {
      const existing = this.getByKey(entryKey)
      if (!existing) {
        const created = db.prepare(`
          INSERT INTO story_ledger_entries (
            category, entry_key, title, current_value, chapter_number, draft_id, evidence, note
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          category,
          entryKey,
          title,
          value,
          input.chapterNumber ?? null,
          input.draftId ?? null,
          (input.evidence ?? '').trim(),
          (input.note ?? '').trim(),
        )
        db.prepare(`
          INSERT INTO story_ledger_history (
            entry_id, value, chapter_number, draft_id, evidence, note
          ) VALUES (?, ?, ?, ?, ?, ?)
        `).run(
          Number(created.lastInsertRowid),
          value,
          input.chapterNumber ?? null,
          input.draftId ?? null,
          (input.evidence ?? '').trim(),
          (input.note ?? '').trim(),
        )
        return
      }

      db.prepare(`
        UPDATE story_ledger_entries
        SET category = ?, title = ?, current_value = ?, chapter_number = ?, draft_id = ?,
            evidence = ?, note = ?, updated_at = datetime('now')
        WHERE id = ?
      `).run(
        category,
        title,
        value,
        input.chapterNumber ?? existing.chapterNumber,
        input.draftId ?? existing.draftId,
        (input.evidence ?? '').trim(),
        (input.note ?? '').trim(),
        existing.id,
      )
      db.prepare(`
        INSERT INTO story_ledger_history (
          entry_id, value, chapter_number, draft_id, evidence, note
        ) VALUES (?, ?, ?, ?, ?, ?)
      `).run(
        existing.id,
        value,
        input.chapterNumber ?? null,
        input.draftId ?? null,
        (input.evidence ?? '').trim(),
        (input.note ?? '').trim(),
      )
    })
    tx()
    return this.getByKey(entryKey)!
  }

  static upsertRollup(input: {
    chapterNumber: number
    summary: string
    draftId?: number | null
  }): ChapterRollup {
    const summary = input.summary.trim()
    if (!Number.isInteger(input.chapterNumber) || input.chapterNumber < 1) {
      throw new Error('章节号无效')
    }
    if (!summary || summary.length > 800) throw new Error('章节摘要无效')
    requireDb().prepare(`
      INSERT INTO chapter_rollups (chapter_number, summary, draft_id, updated_at)
      VALUES (?, ?, ?, datetime('now'))
      ON CONFLICT(chapter_number) DO UPDATE SET
        summary = excluded.summary,
        draft_id = excluded.draft_id,
        updated_at = datetime('now')
    `).run(input.chapterNumber, summary, input.draftId ?? null)
    return this.getRollup(input.chapterNumber)!
  }

  static getRollup(chapterNumber: number): ChapterRollup | null {
    const row = requireDb().prepare('SELECT * FROM chapter_rollups WHERE chapter_number = ?')
      .get(chapterNumber) as Record<string, unknown> | undefined
    if (!row) return null
    return {
      chapterNumber: row.chapter_number as number,
      summary: row.summary as string,
      draftId: typeof row.draft_id === 'number' ? row.draft_id : null,
      updatedAt: row.updated_at as string,
    }
  }

  static listRollups(): ChapterRollup[] {
    return (requireDb().prepare('SELECT * FROM chapter_rollups ORDER BY chapter_number ASC')
      .all() as Record<string, unknown>[]).map(row => ({
      chapterNumber: row.chapter_number as number,
      summary: row.summary as string,
      draftId: typeof row.draft_id === 'number' ? row.draft_id : null,
      updatedAt: row.updated_at as string,
    }))
  }
}
