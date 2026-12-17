import { createHash } from 'node:crypto'

import { getProjectDb } from '../database'

export type AuthoritativeChapterSequenceStatus = 'empty' | 'continuous' | 'invalid'

export interface AuthoritativeChapterSequence {
  status: AuthoritativeChapterSequenceStatus
  lastChapterNumber: number
  nextChapterNumber?: number
  firstGapChapterNumber?: number
  duplicateChapterNumbers: number[]
  authorityFingerprint: string
}

interface AuthorityRow {
  draft_id: number
  chapter_number: number
  version: number
  title: string | null
  body: string
}

function sha256(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex')
}

function authorityRows(): AuthorityRow[] {
  const current = getProjectDb()
  if (!current) throw new Error('项目数据库未打开')
  return current.prepare(`
    SELECT drafts.id AS draft_id, drafts.chapter_number, drafts.version,
           contents.body,
           (SELECT chapter_title FROM finalization_outbox WHERE draft_id = drafts.id) AS title
    FROM drafts
    JOIN contents ON contents.id = drafts.content_id
    WHERE drafts.status = 'finalized'
    ORDER BY drafts.chapter_number ASC, drafts.version ASC, drafts.id ASC
  `).all() as AuthorityRow[]
}

function authorityFingerprint(rows: AuthorityRow[]): string {
  return sha256(JSON.stringify(rows.map(row => ({
    draftId: row.draft_id,
    chapterNumber: row.chapter_number,
    version: row.version,
    bodyHash: sha256(row.body),
  }))))
}

function sequenceFromRows(rows: AuthorityRow[]): AuthoritativeChapterSequence {
  const fingerprint = authorityFingerprint(rows)
  if (rows.length === 0) {
    return {
      status: 'empty',
      lastChapterNumber: 0,
      nextChapterNumber: 1,
      duplicateChapterNumbers: [],
      authorityFingerprint: fingerprint,
    }
  }
  const counts = new Map<number, number>()
  for (const row of rows) counts.set(row.chapter_number, (counts.get(row.chapter_number) ?? 0) + 1)
  const duplicateChapterNumbers = [...counts]
    .filter(([, count]) => count > 1)
    .map(([chapterNumber]) => chapterNumber)
  const maxChapter = Math.max(...rows.map(row => row.chapter_number))
  let firstGapChapterNumber: number | undefined
  for (let chapterNumber = 1; chapterNumber <= maxChapter; chapterNumber += 1) {
    if (!counts.has(chapterNumber)) {
      firstGapChapterNumber = chapterNumber
      break
    }
  }
  if (duplicateChapterNumbers.length > 0 || firstGapChapterNumber !== undefined) {
    return {
      status: 'invalid',
      lastChapterNumber: maxChapter,
      ...(firstGapChapterNumber === undefined ? {} : { firstGapChapterNumber }),
      duplicateChapterNumbers,
      authorityFingerprint: fingerprint,
    }
  }
  return {
    status: 'continuous',
    lastChapterNumber: maxChapter,
    nextChapterNumber: maxChapter + 1,
    duplicateChapterNumbers: [],
    authorityFingerprint: fingerprint,
  }
}

/** Read the finalized-draft authority sequence used to place the next chapter safely. */
export function readAuthoritativeChapterSequence(): AuthoritativeChapterSequence {
  return sequenceFromRows(authorityRows())
}
