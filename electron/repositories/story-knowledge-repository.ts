import { getProjectDb } from '../database'

export const CHARACTER_KNOWLEDGE_STATES = ['knows', 'suspects', 'unaware', 'misinformed'] as const
export type CharacterKnowledgeState = typeof CHARACTER_KNOWLEDGE_STATES[number]

export interface StoryFactRecord {
  id: number
  factKey: string
  summary: string
  createdAt: string
  updatedAt: string
}

export interface CharacterKnowledgeRecord {
  id: number
  characterName: string
  factId: number
  factKey: string
  factSummary: string
  state: CharacterKnowledgeState
  chapterNumber: number | null
  firstChapterNumber: number | null
  draftId: number | null
  evidence: string
  note: string
  updatedAt: string
}

function requireDb() {
  const db = getProjectDb()
  if (!db) throw new Error('项目数据库未打开')
  return db
}

function normalizeFactKey(value: string): string {
  const key = value.trim()
  if (!key || key.length > 80) throw new Error('事实标识无效')
  return key
}

function normalizeSummary(value: string): string {
  const summary = value.trim()
  if (!summary || summary.length > 500) throw new Error('事实摘要无效')
  return summary
}

export class StoryKnowledgeRepository {
  static upsertFact(factKey: string, summary: string): StoryFactRecord {
    const key = normalizeFactKey(factKey)
    const text = normalizeSummary(summary)
    requireDb().prepare(`
      INSERT INTO story_facts (fact_key, summary, updated_at)
      VALUES (?, ?, datetime('now'))
      ON CONFLICT(fact_key) DO UPDATE SET
        summary = excluded.summary,
        updated_at = datetime('now')
    `).run(key, text)
    return this.getFactByKey(key)!
  }

  static getFactByKey(factKey: string): StoryFactRecord | null {
    const row = requireDb().prepare('SELECT * FROM story_facts WHERE fact_key = ?')
      .get(factKey.trim()) as Record<string, unknown> | undefined
    if (!row) return null
    return {
      id: row.id as number,
      factKey: row.fact_key as string,
      summary: row.summary as string,
      createdAt: row.created_at as string,
      updatedAt: row.updated_at as string,
    }
  }

  static listFacts(): StoryFactRecord[] {
    return (requireDb().prepare('SELECT * FROM story_facts ORDER BY id ASC').all() as Record<string, unknown>[])
      .map(row => ({
        id: row.id as number,
        factKey: row.fact_key as string,
        summary: row.summary as string,
        createdAt: row.created_at as string,
        updatedAt: row.updated_at as string,
      }))
  }

  static upsertKnowledge(input: {
    characterName: string
    factKey: string
    factSummary?: string
    state: CharacterKnowledgeState
    chapterNumber?: number | null
    draftId?: number | null
    evidence?: string
    note?: string
  }): CharacterKnowledgeRecord {
    const characterName = input.characterName.trim()
    if (!characterName) throw new Error('角色名不能为空')
    if (!CHARACTER_KNOWLEDGE_STATES.includes(input.state)) throw new Error('知情状态无效')
    const character = requireDb().prepare('SELECT name FROM characters WHERE name = ?').get(characterName)
    if (!character) throw new Error(`角色「${characterName}」不存在`)

    const existing = this.getFactByKey(input.factKey)
    const fact = existing ?? this.upsertFact(input.factKey, input.factSummary ?? input.factKey)
    if (existing && input.factSummary?.trim()) {
      this.upsertFact(input.factKey, input.factSummary)
    }

    requireDb().prepare(`
      INSERT INTO character_knowledge (
        character_name, fact_id, state, chapter_number, first_chapter_number, draft_id, evidence, note, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
      ON CONFLICT(character_name, fact_id) DO UPDATE SET
        state = excluded.state,
        chapter_number = excluded.chapter_number,
        first_chapter_number = COALESCE(character_knowledge.first_chapter_number, excluded.first_chapter_number),
        draft_id = excluded.draft_id,
        evidence = excluded.evidence,
        note = excluded.note,
        updated_at = datetime('now')
    `).run(
      characterName,
      fact.id,
      input.state,
      input.chapterNumber ?? null,
      input.chapterNumber ?? null,
      input.draftId ?? null,
      (input.evidence ?? '').trim(),
      (input.note ?? '').trim(),
    )
    return this.listKnowledge({ characterName, factKey: fact.factKey })[0]!
  }

  static listKnowledge(filter: { characterName?: string; factKey?: string } = {}): CharacterKnowledgeRecord[] {
    const clauses: string[] = []
    const params: unknown[] = []
    if (filter.characterName?.trim()) {
      clauses.push('character_knowledge.character_name = ?')
      params.push(filter.characterName.trim())
    }
    if (filter.factKey?.trim()) {
      clauses.push('story_facts.fact_key = ?')
      params.push(filter.factKey.trim())
    }
    const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : ''
    return (requireDb().prepare(`
      SELECT character_knowledge.*, story_facts.fact_key, story_facts.summary AS fact_summary
      FROM character_knowledge
      JOIN story_facts ON story_facts.id = character_knowledge.fact_id
      ${where}
      ORDER BY story_facts.id ASC, character_knowledge.character_name ASC
    `).all(...params) as Record<string, unknown>[]).map(row => ({
      id: row.id as number,
      characterName: row.character_name as string,
      factId: row.fact_id as number,
      factKey: row.fact_key as string,
      factSummary: row.fact_summary as string,
      state: row.state as CharacterKnowledgeState,
      chapterNumber: typeof row.chapter_number === 'number' ? row.chapter_number : null,
      firstChapterNumber: typeof row.first_chapter_number === 'number'
        ? row.first_chapter_number
        : (typeof row.chapter_number === 'number' ? row.chapter_number : null),
      draftId: typeof row.draft_id === 'number' ? row.draft_id : null,
      evidence: typeof row.evidence === 'string' ? row.evidence : '',
      note: typeof row.note === 'string' ? row.note : '',
      updatedAt: row.updated_at as string,
    }))
  }

  static renameCharacter(originalName: string, newName: string): void {
    const db = getProjectDb()
    if (!db) return
    db.prepare(`
      UPDATE character_knowledge SET character_name = ?, updated_at = datetime('now')
      WHERE character_name = ?
    `).run(newName, originalName)
  }
}
