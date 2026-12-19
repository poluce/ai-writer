import { createHash } from 'node:crypto'

import { getProjectDb } from '../../../../../electron/database'
import { countDraftUnits } from '../../../../../src/shared/draft-units'
import { resolveManuscriptTarget } from '../../../../../electron/services/manuscript-publisher'
import { FinalizationRepository } from '../../../../../electron/repositories/finalization-repository'

export interface FinalizedDraftSeedChapter {
  chapterNumber: number
  title: string
  content: string
  /** Cached count supplied by existing fixtures; the seed always recomputes it. */
  wordCount?: number
}

export interface FinalizedDraftSeedReceipt {
  chapterNumber: number
  draftId: number
  finalizationId: string
  contentHash: string
  targetFileName: string
  status: 'finalized'
  publicationStatus: 'pending'
}

export interface FinalizedDraftSeedResult {
  drafts: FinalizedDraftSeedReceipt[]
}

function sha256(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex')
}

/**
 * Test-only seam that freezes finalized chapter facts for repository tests.
 * It writes through the production finalization commit instead of the retired
 * author-manuscript import repository.
 */
export function seedFinalizedDrafts(
  projectRoot: string,
  request: { chapters: readonly FinalizedDraftSeedChapter[] },
): FinalizedDraftSeedResult {
  const db = getProjectDb()
  if (!db) throw new Error('项目数据库未打开')
  const drafts: FinalizedDraftSeedReceipt[] = []
  for (const chapter of request.chapters) {
    const contentHash = sha256(chapter.content)
    const contentId = Number(db.prepare('INSERT INTO contents (body) VALUES (?)')
      .run(chapter.content).lastInsertRowid)
    const versionRow = db.prepare(`
      SELECT MAX(version) AS max_version FROM drafts WHERE chapter_number = ?
    `).get(chapter.chapterNumber) as { max_version: number | null }
    const draftId = Number(db.prepare(`
      INSERT INTO drafts (chapter_number, version, status, source, content_id, word_count)
      VALUES (?, ?, 'draft', 'write', ?, ?)
    `).run(
      chapter.chapterNumber,
      (versionRow.max_version ?? 0) + 1,
      contentId,
      countDraftUnits(chapter.content),
    ).lastInsertRowid)
    const finalizationId = `seed-${sha256(`${draftId}:${chapter.chapterNumber}:${contentHash}`).slice(0, 32)}`
    const target = resolveManuscriptTarget({
      projectRoot,
      chapterNumber: chapter.chapterNumber,
      chapterTitle: chapter.title,
      finalizationId,
    })
    FinalizationRepository.commit({
      finalizationId,
      draftId,
      chapterNumber: chapter.chapterNumber,
      chapterTitle: chapter.title,
      content: chapter.content,
      contentHash,
      contentRevision: 1,
      targetFileName: target.fileName,
    })
    drafts.push({
      chapterNumber: chapter.chapterNumber,
      draftId,
      finalizationId,
      contentHash,
      targetFileName: target.fileName,
      status: 'finalized',
      publicationStatus: 'pending',
    })
  }
  return { drafts }
}
