import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { closeProjectDatabase, getProjectDb, initProjectDatabase } from '../../../../../electron/database'
import { countDraftUnits } from '../../../../../src/shared/draft-units'
import { readAuthoritativeChapterSequence } from '../../../../../electron/repositories/authoritative-chapter-sequence-repository'
import { seedFinalizedDrafts } from './finalized-draft-seed'

let projectRoot = ''

beforeEach(() => {
  projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ai-novel-authority-sequence-'))
  initProjectDatabase(projectRoot)
})

afterEach(() => {
  closeProjectDatabase()
  fs.rmSync(projectRoot, { recursive: true, force: true })
})

function chapter(chapterNumber: number, content: string) {
  return {
    chapterNumber,
    title: `第${chapterNumber}章`,
    content,
    wordCount: countDraftUnits(content),
  }
}

describe('authoritative chapter sequence', () => {
  it('reports an empty authority as ready for chapter one', () => {
    expect(readAuthoritativeChapterSequence()).toEqual({
      status: 'empty',
      lastChapterNumber: 0,
      nextChapterNumber: 1,
      duplicateChapterNumbers: [],
      authorityFingerprint: expect.any(String),
    })
  })

  it('reports continuous finalized chapters and the next chapter number', () => {
    seedFinalizedDrafts(projectRoot, {
      chapters: [chapter(1, '第一章正文。'), chapter(2, '第二章正文。')],
    })

    expect(readAuthoritativeChapterSequence()).toMatchObject({
      status: 'continuous',
      lastChapterNumber: 2,
      nextChapterNumber: 3,
      duplicateChapterNumbers: [],
    })
  })

  it('reports the first authority gap without inventing missing chapters', () => {
    seedFinalizedDrafts(projectRoot, {
      chapters: [chapter(1, '第一章正文。'), chapter(3, '第三章正文。')],
    })

    expect(readAuthoritativeChapterSequence()).toMatchObject({
      status: 'invalid',
      lastChapterNumber: 3,
      firstGapChapterNumber: 2,
      duplicateChapterNumbers: [],
    })
  })

  it('reports duplicate finalized authority for the same chapter', () => {
    seedFinalizedDrafts(projectRoot, { chapters: [chapter(1, '第一章正文。')] })
    const db = getProjectDb()!
    const contentId = Number(db.prepare('INSERT INTO contents (body) VALUES (?)')
      .run('重复的第一章正文。').lastInsertRowid)
    db.prepare(`
      INSERT INTO drafts (chapter_number, version, status, source, content_id, word_count)
      VALUES (1, 2, 'finalized', 'write', ?, ?)
    `).run(contentId, countDraftUnits('重复的第一章正文。'))

    expect(readAuthoritativeChapterSequence()).toMatchObject({
      status: 'invalid',
      lastChapterNumber: 1,
      duplicateChapterNumbers: [1],
    })
  })
})
