import { afterEach, describe, expect, it, vi } from 'vitest'

import type {
  ImportRunChapterSnapshot,
  ImportRunEffectReceipt,
  ImportRunSnapshot,
  ImportRunStage,
} from '../../../shared/import-run'
import type { FinalizedDraftImportReceipt } from '../../../shared/finalized-draft-import'
import {
  AuthorManuscriptImportOrchestrator,
  type AuthorManuscriptImportOrchestratorDependencies,
} from '../author-manuscript-import-orchestrator'

function runSnapshot(overrides: Partial<ImportRunSnapshot> = {}): ImportRunSnapshot {
  return {
    id: 'run-1', purpose: 'author-manuscript', rootRunId: 'run-1', effectNamespace: 'import:author-manuscript:run-1',
    authorityFingerprint: 'c'.repeat(64), manifestFingerprint: 'd'.repeat(64),
    sourceDisplay: [{ displayName: 'manuscript.txt', mediaType: 'text/plain', size: 1 }],
    locale: 'en-US', stage: 'author-commit', status: 'running', completedBatches: {},
    lastError: '', resumable: true, cancelRequested: false, totalChapters: 25,
    totalContentSize: 100, manifestChapterCount: 25, manifestContentSize: 100,
    manifestWordCount: 100, completedChapters: 0,
    createdAt: '2026-01-01', updatedAt: '2026-01-01',
    ...overrides,
  }
}

function chapter(number: number): ImportRunChapterSnapshot {
  return {
    number, title: `Chapter ${number}`, content: `reference ${number}`,
    contentFingerprint: number.toString(16).padStart(64, '0'), contentSize: 11,
  }
}

function harness(total = 25, overrides: Partial<ImportRunSnapshot> = {}) {
  let run = runSnapshot({ totalChapters: total, ...overrides })
  const chapters = Array.from({ length: total }, (_, index) => chapter(index + 1))
  const calls: number[] = []
  const limits: number[] = []
  const execution = { owner: 'test-runner', epoch: 1, expiresAt: Number.MAX_SAFE_INTEGER }
  const receipts = new Map<string, ImportRunEffectReceipt>()
  const receiptKey = (stage: ImportRunStage, batchId: string) => `${stage}:${batchId}`
  const deps: AuthorManuscriptImportOrchestratorDependencies = {
    commitAuthorManuscript: vi.fn(),
    getAuthorCommitReceipt: vi.fn(async () => null),
    publishAuthorChapter: vi.fn(),
    postprocessAuthorChapter: vi.fn(),
    getRun: vi.fn(async () => run),
    startOrResume: vi.fn(async () => ({ run, execution })),
    renewExecution: vi.fn(async () => execution),
    getEffectReceipt: vi.fn(async (_runId, stage, checkpoint) => receipts.get(receiptKey(stage, checkpoint)) ?? null),
    prepareEffectReceipt: vi.fn(async request => {
      const receipt: ImportRunEffectReceipt = {
        schemaVersion: 1,
        runId: request.runId,
        effectNamespace: run.effectNamespace,
        effectKey: request.effectKey,
        stage: request.stage,
        batchId: request.batchId,
        kind: request.kind,
        payloadHash: 'f'.repeat(64),
        state: 'prepared',
        payload: request.payload,
        createdAt: '2026-01-01',
        updatedAt: '2026-01-01',
      }
      receipts.set(receiptKey(request.stage, request.batchId), receipt)
      return receipt
    }),
    commitEffectReceipt: vi.fn(async (_runId: string, stage: ImportRunStage, checkpoint: string) => {
      const receipt = receipts.get(receiptKey(stage, checkpoint))!
      const committed = { ...receipt, state: 'committed' as const, effectReceipt: { committed: true } }
      receipts.set(receiptKey(stage, checkpoint), committed)
      const values = run.completedBatches[stage] ?? []
      if (!values.includes(checkpoint)) {
        run = { ...run, completedBatches: { ...run.completedBatches, [stage]: [...values, checkpoint] } }
      }
      return { receipt: committed, run, cancelApplied: false }
    }),
    replayCommittedEffect: vi.fn(),
    listChapters: vi.fn(async (_runId, after, limit) => {
      limits.push(limit)
      return chapters.filter(item => item.number > after).slice(0, limit)
    }),
    refresh: vi.fn(),
    completeBatch: vi.fn(async (_runId: string, stage: ImportRunStage, batchId: string) => {
      const values = run.completedBatches[stage] ?? []
      run = { ...run, completedBatches: { ...run.completedBatches, [stage]: [...values, batchId] } }
      return { cancelApplied: false, run }
    }),
    advanceStage: vi.fn(async (_runId, _stage, nextStage) => {
      run = { ...run, stage: nextStage }
      return run
    }),
    fail: vi.fn(async (_runId, stage, error) => {
      run = { ...run, stage, status: 'failed', lastError: error }
      return run
    }),
    cancelAtBoundary: vi.fn(async () => {
      run = { ...run, status: 'cancelled', cancelRequested: true }
      return run
    }),
    complete: vi.fn(async () => {
      run = { ...run, stage: 'completed', status: 'completed', resumable: false }
      return run
    }),
  }
  return { deps, calls, limits, receipts, getRun: () => run }
}

const callbacks = { log: vi.fn(), setProgress: vi.fn(), appendText: vi.fn() }

afterEach(() => {
  vi.useRealTimers()
})

describe('AuthorManuscriptImportOrchestrator', () => {
  it('runs author manuscripts through commit, publication, and postprocess', async () => {
    const { deps, getRun } = harness(2, {
      purpose: 'author-manuscript',
      effectNamespace: 'import:author-manuscript:run-1',
      authorityFingerprint: 'c'.repeat(64),
      manifestFingerprint: 'd'.repeat(64),
      stage: 'author-commit',
    })
    const receipt: FinalizedDraftImportReceipt = {
      operationId: 'author-import:run-1',
      payloadHash: 'e'.repeat(64),
      chapterNumbers: [1, 2],
      drafts: [1, 2].map(chapterNumber => ({
        chapterNumber,
        draftId: chapterNumber,
        finalizationId: `final-${chapterNumber}`,
        contentHash: 'f'.repeat(64),
        targetFileName: `Chapter ${chapterNumber}.txt`,
        status: 'finalized' as const,
        publicationStatus: 'pending' as const,
      })),
      idempotent: false,
    }
    deps.commitAuthorManuscript = vi.fn(async (_run, commit) => { await commit({
      operationId: 'author-import:run-1', runId: 'run-1',
      authorityFingerprint: 'c'.repeat(64), manifestFingerprint: 'd'.repeat(64),
    }) })
    deps.getAuthorCommitReceipt = vi.fn(async () => receipt)
    deps.publishAuthorChapter = vi.fn(async () => undefined)
    deps.postprocessAuthorChapter = vi.fn(async () => undefined)
    const orchestrator = new AuthorManuscriptImportOrchestrator(deps)

    await orchestrator.executeStage('run-1', 'author-commit', 'test-runner', { cancelled: false }, callbacks)
    await orchestrator.executeStage('run-1', 'author-publish', 'test-runner', { cancelled: false }, callbacks)
    await orchestrator.executeStage('run-1', 'author-postprocess', 'test-runner', { cancelled: false }, callbacks)
    await orchestrator.executeStage('run-1', 'refresh', 'test-runner', { cancelled: false }, callbacks)

    expect(deps.commitAuthorManuscript).toHaveBeenCalledTimes(1)
    expect(deps.publishAuthorChapter).toHaveBeenCalledTimes(2)
    expect(deps.postprocessAuthorChapter).toHaveBeenCalledTimes(2)
    expect(getRun()).toMatchObject({ stage: 'completed', status: 'completed' })
  })

  it('resumes a partially published author manuscript without publishing a completed chapter twice', async () => {
    const { deps, getRun } = harness(3, {
      purpose: 'author-manuscript',
      effectNamespace: 'import:author-manuscript:run-1',
      authorityFingerprint: 'c'.repeat(64),
      stage: 'author-publish',
    })
    const receipt: FinalizedDraftImportReceipt = {
      operationId: 'author-import:run-1', payloadHash: 'e'.repeat(64), chapterNumbers: [1, 2, 3],
      drafts: [1, 2, 3].map(chapterNumber => ({
        chapterNumber, draftId: chapterNumber, finalizationId: `final-${chapterNumber}`,
        contentHash: 'f'.repeat(64), targetFileName: `Chapter ${chapterNumber}.txt`,
        status: 'finalized' as const, publicationStatus: 'pending' as const,
      })),
      idempotent: false,
    }
    deps.getAuthorCommitReceipt = vi.fn(async () => receipt)
    const published: number[] = []
    let failOnce = true
    deps.publishAuthorChapter = vi.fn(async chapter => {
      published.push(chapter.number)
      if (chapter.number === 2 && failOnce) {
        failOnce = false
        throw new Error('publication unavailable')
      }
    })
    const orchestrator = new AuthorManuscriptImportOrchestrator(deps)

    await expect(orchestrator.executeStage(
      'run-1', 'author-publish', 'test-runner', { cancelled: false }, callbacks,
    )).rejects.toThrow('publication unavailable')
    expect(getRun().completedBatches['author-publish']).toEqual(['chapter:1'])

    await orchestrator.executeStage(
      'run-1', 'author-publish', 'test-runner', { cancelled: false }, callbacks,
    )
    expect(published.filter(number => number === 1)).toHaveLength(1)
    expect(published.filter(number => number === 2)).toHaveLength(2)
    expect(published.filter(number => number === 3)).toHaveLength(1)
    expect(getRun().stage).toBe('author-postprocess')
  })

  it('resumes failed author postprocess from its durable chapter checkpoint without repeating completed work', async () => {
    const { deps, getRun } = harness(3, {
      purpose: 'author-manuscript',
      effectNamespace: 'import:author-manuscript:run-1',
      authorityFingerprint: 'c'.repeat(64),
      stage: 'author-postprocess',
      completedBatches: {
        'author-commit': ['done'],
        'author-publish': ['chapter:1', 'chapter:2', 'chapter:3'],
      },
    })
    const receipt: FinalizedDraftImportReceipt = {
      operationId: 'author-import:run-1', payloadHash: 'e'.repeat(64), chapterNumbers: [1, 2, 3],
      drafts: [1, 2, 3].map(chapterNumber => ({
        chapterNumber, draftId: chapterNumber, finalizationId: `final-${chapterNumber}`,
        contentHash: 'f'.repeat(64), targetFileName: `Chapter ${chapterNumber}.txt`,
        status: 'finalized' as const, publicationStatus: 'pending' as const,
      })),
      idempotent: false,
    }
    deps.getAuthorCommitReceipt = vi.fn(async () => receipt)
    const postprocessed: number[] = []
    let failOnce = true
    deps.postprocessAuthorChapter = vi.fn(async chapter => {
      postprocessed.push(chapter.number)
      if (chapter.number === 2 && failOnce) {
        failOnce = false
        throw new Error('postprocess unavailable')
      }
    })
    const orchestrator = new AuthorManuscriptImportOrchestrator(deps)

    await expect(orchestrator.executeStage(
      'run-1', 'author-postprocess', 'test-runner', { cancelled: false }, callbacks,
    )).rejects.toThrow('postprocess unavailable')
    expect(getRun()).toMatchObject({
      stage: 'author-postprocess', status: 'failed',
      completedBatches: { 'author-postprocess': ['chapter:1'] },
    })

    await orchestrator.executeStage(
      'run-1', 'author-postprocess', 'test-runner', { cancelled: false }, callbacks,
    )
    expect(postprocessed.filter(number => number === 1)).toHaveLength(1)
    expect(postprocessed.filter(number => number === 2)).toHaveLength(2)
    expect(postprocessed.filter(number => number === 3)).toHaveLength(1)
    expect(getRun().stage).toBe('refresh')
  })
})
