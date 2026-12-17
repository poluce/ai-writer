import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { closeProjectDatabase, getProjectDb, initProjectDatabase } from '../../database'
import { ImportRunRepository } from '../import-run-repository'
import { FinalizedDraftImportRepository } from '../finalized-draft-import-repository'
import type { ImportRunPrepareRequest } from '../../../src/shared/import-run'
import { countDraftUnits } from '../../../src/shared/draft-units'
import { createHash } from 'node:crypto'

let root = ''

function chapter(number: number, content = `author-${number}`) {
  return {
    number,
    title: `Chapter ${number}`,
    content,
    contentFingerprint: createHash('sha256').update(content).digest('hex'),
    contentSize: Buffer.byteLength(content, 'utf8'),
  }
}

function finalized(chapters: ReturnType<typeof chapter>[]) {
  return chapters.map(item => ({
    chapterNumber: item.number,
    title: item.title,
    content: item.content,
    wordCount: countDraftUnits(item.content),
  }))
}

function authorRequest(
  chapters = [chapter(1)],
  overrides: Partial<ImportRunPrepareRequest> = {},
): ImportRunPrepareRequest {
  const preview = FinalizedDraftImportRepository.preview(finalized(chapters))
  return {
    runId: 'leased-run',
    purpose: 'author-manuscript',
    sourceFingerprint: 'a'.repeat(64),
    sourceDisplay: [{ displayName: 'manuscript.txt', mediaType: 'text/plain', size: 42 }],
    locale: 'en-US',
    chapters,
    authorityFingerprint: preview.authorityFingerprint,
    expectedManifestFingerprint: preview.manifestFingerprint,
    ...overrides,
  }
}

function commitAuthorReceipt(
  runId: string,
  execution: ReturnType<typeof ImportRunRepository.startOrResume>['execution'],
  chapters = [chapter(1)],
) {
  const preview = FinalizedDraftImportRepository.preview(finalized(chapters))
  ImportRunRepository.prepareEffectReceipt({
    runId,
    stage: 'author-commit',
    batchId: 'done',
    effectKey: 'author-finalized-batch',
    kind: 'author-finalized-batch',
    payload: {
      operationId: `author-import:${runId}`,
      runId,
      authorityFingerprint: preview.authorityFingerprint,
      manifestFingerprint: preview.manifestFingerprint,
    },
  }, execution)
  return ImportRunRepository.commitEffectReceipt(runId, 'author-commit', 'done', execution)
}

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'ai-novel-import-lease-'))
  initProjectDatabase(root)
  ImportRunRepository.prepare(authorRequest())
})

afterEach(() => {
  closeProjectDatabase()
  fs.rmSync(root, { recursive: true, force: true })
})

describe('import execution lease', () => {
  it('keeps main-process authority stable across heartbeat expiry updates and fences it on takeover', () => {
    const first = ImportRunRepository.startOrResume('leased-run', 'renderer-a', 1_000, 100)
    const authority = { owner: first.execution.owner, epoch: first.execution.epoch }

    expect(() => ImportRunRepository.assertExecutionAuthority('leased-run', authority, 1_050)).not.toThrow()
    ImportRunRepository.renewExecution('leased-run', first.execution, 1_050, 100)
    expect(() => ImportRunRepository.assertExecutionAuthority('leased-run', authority, 1_149)).not.toThrow()

    ImportRunRepository.startOrResume('leased-run', 'renderer-b', 1_151, 100)
    expect(() => ImportRunRepository.assertExecutionAuthority('leased-run', authority, 1_151))
      .toThrow(/执行租约/)
  })

  it('rejects a direct publish checkpoint while the run still waits for the author commit receipt', () => {
    const started = ImportRunRepository.startOrResume('leased-run', 'renderer-a')
    expect(() => ImportRunRepository.completeBatch(
      'leased-run', 'author-publish', 'chapter:1', started.execution,
    )).toThrow(/阶段不匹配/)
    expect(ImportRunRepository.get('leased-run')).toMatchObject({
      stage: 'author-commit', status: 'running', completedBatches: {},
    })
  })

  it('rejects a concurrent owner, allows expiry takeover, and rejects every stale mutation', () => {
    const first = ImportRunRepository.startOrResume('leased-run', 'renderer-a', 1_000, 100)
    expect(() => ImportRunRepository.startOrResume('leased-run', 'renderer-b', 1_050, 100))
      .toThrow(/正在由另一执行器运行/)

    const takeover = ImportRunRepository.startOrResume('leased-run', 'renderer-b', 1_101, 100)
    expect(takeover.execution.epoch).toBe(first.execution.epoch + 1)

    expect(() => ImportRunRepository.completeBatch('leased-run', 'refresh', 'done', first.execution)).toThrow(/执行租约/)
    expect(() => ImportRunRepository.advanceStage('leased-run', 'author-commit', 'author-publish', first.execution)).toThrow(/执行租约/)
    expect(() => ImportRunRepository.fail('leased-run', 'author-commit', 'late', first.execution)).toThrow(/执行租约/)
    expect(() => ImportRunRepository.cancelAtBoundary('leased-run', first.execution)).toThrow(/执行租约/)
    expect(() => ImportRunRepository.complete('leased-run', first.execution)).toThrow(/执行租约/)
  })

  it('releases and fences the execution lease on failure so another owner can resume immediately', () => {
    const base = Date.now()
    const first = ImportRunRepository.startOrResume('leased-run', 'renderer-a', base, 60_000)

    expect(ImportRunRepository.fail(
      'leased-run', 'author-commit', 'provider unavailable', first.execution,
    )).toMatchObject({ status: 'failed' })

    const resumed = ImportRunRepository.startOrResume('leased-run', 'renderer-b', base + 1, 60_000)
    expect(resumed.execution.epoch).toBeGreaterThan(first.execution.epoch)
    expect(() => ImportRunRepository.completeBatch(
      'leased-run', 'author-publish', 'chapter:1', first.execution,
    )).toThrow(/执行租约/)
  })

  it('releases and fences cancellation and completion terminal boundaries', () => {
    const base = Date.now()
    const first = ImportRunRepository.startOrResume('leased-run', 'renderer-a', base, 60_000)
    commitAuthorReceipt('leased-run', first.execution)
    ImportRunRepository.advanceStage('leased-run', 'author-commit', 'author-publish', first.execution)
    ImportRunRepository.requestCancel('leased-run', first.execution)
    expect(ImportRunRepository.completeBatch(
      'leased-run', 'author-publish', 'chapter:1', first.execution,
    )).toMatchObject({ cancelApplied: true, run: { status: 'cancelled' } })

    const resumed = ImportRunRepository.startOrResume('leased-run', 'renderer-b', base + 1, 60_000)
    expect(resumed.execution.epoch).toBeGreaterThan(first.execution.epoch)
    expect(() => ImportRunRepository.cancelAtBoundary('leased-run', first.execution)).toThrow(/执行租约/)

    getProjectDb()!.prepare(`
      UPDATE import_runs
      SET stage = 'refresh', completed_batches_json = '{"refresh":["done"]}'
      WHERE id = 'leased-run'
    `).run()
    expect(ImportRunRepository.complete('leased-run', resumed.execution))
      .toMatchObject({ status: 'completed', resumable: false })
    expect(() => ImportRunRepository.startOrResume('leased-run', 'renderer-c', base + 2, 60_000))
      .toThrow(/不可启动/)
    expect(() => ImportRunRepository.fail(
      'leased-run', 'author-commit', 'late-after-complete', resumed.execution,
    )).toThrow(/执行租约/)
  })

  it('fences a running lease when the project database reopens and allows immediate takeover', () => {
    const base = Date.now()
    const first = ImportRunRepository.startOrResume('leased-run', 'renderer-a', base, 60_000)

    closeProjectDatabase()
    initProjectDatabase(root)

    const resumed = ImportRunRepository.startOrResume('leased-run', 'renderer-b', base + 1, 60_000)
    expect(resumed.execution.epoch).toBeGreaterThan(first.execution.epoch)
    expect(() => ImportRunRepository.fail(
      'leased-run', 'author-commit', 'stale process', first.execution,
    )).toThrow(/执行租约/)
  })

  it('serializes execution across different import runs in the same project and allows expiry takeover', () => {
    ImportRunRepository.prepare(authorRequest([chapter(1)], {
      runId: 'second-run',
      sourceFingerprint: 'c'.repeat(64),
    }))
    const first = ImportRunRepository.startOrResume('leased-run', 'renderer-a', 1_000, 100)

    expect(() => ImportRunRepository.startOrResume('second-run', 'renderer-b', 1_050, 100))
      .toThrow(/项目.*导入|另一.*导入|正在运行/)

    expect(ImportRunRepository.startOrResume('second-run', 'renderer-b', 1_101, 100))
      .toMatchObject({ run: { id: 'second-run', status: 'running' } })
    expect(() => ImportRunRepository.startOrResume('leased-run', 'renderer-c', 1_102, 100))
      .toThrow(/项目.*导入|另一.*导入|正在运行/)
    expect(() => ImportRunRepository.renewExecution('leased-run', first.execution, 1_102, 100))
      .toThrow(/执行租约/)
  })

  it('rejects a tampered frozen snapshot at the paged-read seam after reopen', () => {
    ImportRunRepository.startOrResume('leased-run', 'renderer-a', 1_000, 100)
    getProjectDb()!.prepare(`
      UPDATE import_run_chapters SET content_snapshot = 'y' WHERE run_id = 'leased-run'
    `).run()

    closeProjectDatabase()
    initProjectDatabase(root)
    ImportRunRepository.startOrResume('leased-run', 'renderer-b', 1_050, 100)

    expect(() => ImportRunRepository.listChapterBatch(
      'leased-run', { afterChapterNumber: 0, limit: 10 },
    )).toThrow(/冻结.*快照|快照.*损坏/)
  })

  it('checks UTF-8 byte size independently of a matching snapshot fingerprint', () => {
    const content = 'é'
    getProjectDb()!.prepare(`
      UPDATE import_run_chapters
      SET content_snapshot = ?, content_fingerprint = ?
      WHERE run_id = 'leased-run'
    `).run(content, createHash('sha256').update(content).digest('hex'))

    expect(() => ImportRunRepository.listChapterBatch(
      'leased-run', { afterChapterNumber: 0, limit: 10 },
    )).toThrow(/冻结.*快照|快照.*损坏/)
  })
})
