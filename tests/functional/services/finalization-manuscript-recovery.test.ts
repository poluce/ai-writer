import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import {
  closeProjectDatabase,
  getProjectDb,
  initProjectDatabase,
} from '../../../electron/database'
import { DraftRepository } from '../../../electron/repositories/draft-repository'
import { FinalizationRepository } from '../../../electron/repositories/finalization-repository'
import { FinalizationService } from '../../../electron/services/finalization-service'
import {
  manuscriptPublisher,
  serializeManuscript,
} from '../../../electron/services/manuscript-publisher'

let projectRoot = ''

beforeEach(() => {
  projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'vela-functional-finalization-'))
  initProjectDatabase(projectRoot)
})

afterEach(() => {
  closeProjectDatabase()
  fs.rmSync(projectRoot, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 })
  projectRoot = ''
})

describe('finalization fact and manuscript projection recovery', () => {
  it('keeps the SQLite finalization committed when the manuscript projection collides, then retries the frozen snapshot after the conflict is removed', async () => {
    const content = '林岚推门而入，车厢里没有司机。'
    const draftId = DraftRepository.create({
      chapterNumber: 1,
      source: 'write',
      content,
      wordCount: 15,
    })
    const finalizationId = 'functional-finalization-1'
    let blockedFileName = ''
    const collidingService = new FinalizationService({
      createFinalizationId: () => finalizationId,
      publisher: {
        async publish(input) {
          blockedFileName = input.targetFileName
          // Simulate another writer placing a different file at the frozen target
          // after the outbox target was resolved but before publication completes.
          fs.writeFileSync(
            path.join(input.projectRoot, input.targetFileName),
            '作者正在编辑的同名文件',
            'utf8',
          )
          await manuscriptPublisher.publish(input)
        },
      },
    })

    const first = await collidingService.finalize({
      projectRoot,
      draftId,
      chapterNumber: 1,
      chapterTitle: '雾中列车',
      content,
      contentRevision: 1,
    })

    expect(first).toMatchObject({
      success: false,
      committed: true,
      finalizationId,
      draftId,
      contentRevision: 1,
      publicationStatus: 'pending',
    })
    expect(first.error).toBeTruthy()
    const blockedPath = path.join(projectRoot, blockedFileName)
    expect(path.dirname(blockedPath)).toBe(projectRoot)
    expect(fs.readFileSync(blockedPath, 'utf8')).toBe('作者正在编辑的同名文件')
    expect(DraftRepository.getFull(draftId)).toMatchObject({
      status: 'finalized',
      content,
    })
    const pending = FinalizationRepository.get(finalizationId)
    expect(pending).toMatchObject({
      finalizationId,
      draftId,
      publicationStatus: 'pending',
      contentSnapshot: content,
      contentRevision: 1,
      targetFileName: blockedFileName,
    })
    expect(pending?.lastError.length).toBeGreaterThan(0)

    // A fresh service instance has no in-memory state to rely on; it retries only
    // from the durable outbox after the conflicting file is removed.
    fs.rmSync(blockedPath)
    const retried = await new FinalizationService().retry({
      projectRoot,
      finalizationId,
    })

    expect(retried).toMatchObject({
      success: true,
      committed: true,
      finalizationId,
      draftId,
      contentRevision: 1,
      publicationStatus: 'published',
    })
    expect(fs.readFileSync(blockedPath, 'utf8')).toBe(serializeManuscript({
      chapterNumber: 1,
      chapterTitle: '雾中列车',
      content,
    }))
    expect(FinalizationRepository.get(finalizationId)).toMatchObject({
      publicationStatus: 'published',
      lastError: '',
      contentSnapshot: content,
    })
    expect(fs.readdirSync(projectRoot).filter(name => name.endsWith('.tmp'))).toEqual([])
  })

  it('publishes nothing and leaves the draft editable when the finalization outbox transaction fails', async () => {
    const content = '提交前的正文'
    const draftId = DraftRepository.create({
      chapterNumber: 1,
      source: 'write',
      content,
      wordCount: 6,
    })
    const finalizationId = 'functional-finalization-failed'
    getProjectDb()!.exec(`
      CREATE TRIGGER reject_functional_outbox
      BEFORE INSERT ON finalization_outbox
      BEGIN
        SELECT RAISE(ABORT, 'functional outbox failure');
      END;
    `)

    const result = await new FinalizationService({
      createFinalizationId: () => finalizationId,
    }).finalize({
      projectRoot,
      draftId,
      chapterNumber: 1,
      chapterTitle: '未提交章节',
      content,
      contentRevision: 1,
    })

    expect(result).toMatchObject({
      success: false,
      committed: false,
      finalizationId,
      draftId,
      contentRevision: 1,
    })
    expect(result.error).toBeTruthy()
    expect(DraftRepository.getFull(draftId)).toMatchObject({
      status: 'draft',
      content,
    })
    expect(FinalizationRepository.get(finalizationId)).toBeNull()
    expect(FinalizationRepository.getByDraftId(draftId)).toBeNull()
    expect(fs.readdirSync(projectRoot)).toEqual(['.vela'])
  })
})
