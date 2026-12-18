/** 审稿报告与修稿记录领域 db:* 子注册器。 */
import type { ExpectedDraftSource } from '../../../src/shared/ipc-channels'
import {
  isSourceDraftChangedError,
  SOURCE_DRAFT_CHANGED,
} from '../../repositories/draft-source-guard'
import { RevisionRepository } from '../../repositories/revision-repository'
import { ReviewRepository } from '../../repositories/review-repository'
import { assertCurrentProjectPath, type DatabaseHandlerRegistrar } from './shared'

export function registerReviewDatabaseHandlers(register: DatabaseHandlerRegistrar): void {
  register('db:revision-replace-pending', async (_event, params: {
    baseDraftId: number
    revisionType: 'refine' | 'review-fix'
    userPrompt?: string
    reviewSourceId?: number
    content: string
    wordCount: number
    expectedSource?: ExpectedDraftSource
  }, expectedProjectPath: string) => {
    try {
      assertCurrentProjectPath(expectedProjectPath)
      const created = RevisionRepository.replacePending(params)
      return { success: true, id: created.id, revisionIndex: created.revisionIndex }
    } catch (err) {
      return {
        success: false,
        ...(isSourceDraftChangedError(err) ? { errorCode: SOURCE_DRAFT_CHANGED } : {}),
        error: String(err),
      }
    }
  })

  register('db:revision-list', async (_event, baseDraftId: number, expectedProjectPath: string) => {
    assertCurrentProjectPath(expectedProjectPath)
    return RevisionRepository.listByDraft(baseDraftId)
  })

  register('db:revision-get-pending', async (_event, baseDraftId: number, expectedProjectPath: string) => {
    assertCurrentProjectPath(expectedProjectPath)
    return RevisionRepository.getPending(baseDraftId)
  })

  register('db:revision-get-full', async (_event, id: number, expectedProjectPath: string) => {
    assertCurrentProjectPath(expectedProjectPath)
    return RevisionRepository.getFull(id)
  })

  register('db:revision-merge', async (_event, request: Parameters<typeof RevisionRepository.mergeIntoDraft>[0], expectedProjectPath: string) => {
    try {
      assertCurrentProjectPath(expectedProjectPath)
      return { success: true, receipt: RevisionRepository.mergeIntoDraft(request) }
    } catch (err) {
      return { success: false, error: String(err) }
    }
  })

  register('db:review-create', async (_event, params: {
    baseDraftId: number
    reviewIndex?: number
    content: string
    expectedSource?: ExpectedDraftSource
  }, expectedProjectPath: string) => {
    try {
      assertCurrentProjectPath(expectedProjectPath)
      const created = ReviewRepository.create(params)
      return { success: true, id: created.id, reviewIndex: created.reviewIndex }
    } catch (err) {
      return {
        success: false,
        ...(isSourceDraftChangedError(err) ? { errorCode: SOURCE_DRAFT_CHANGED } : {}),
        error: String(err),
      }
    }
  })

  register('db:review-list', async (_event, baseDraftId: number, expectedProjectPath: string) => {
    assertCurrentProjectPath(expectedProjectPath)
    return ReviewRepository.listByDraft(baseDraftId)
  })

  register('db:review-get-latest', async (_event, baseDraftId: number, expectedProjectPath: string) => {
    assertCurrentProjectPath(expectedProjectPath)
    return ReviewRepository.getLatestByDraft(baseDraftId)
  })

  register('db:review-get-full', async (_event, id: number, expectedProjectPath: string) => {
    assertCurrentProjectPath(expectedProjectPath)
    return ReviewRepository.getFull(id)
  })

  register('db:review-next-index', async (_event, baseDraftId: number, expectedProjectPath: string) => {
    assertCurrentProjectPath(expectedProjectPath)
    return ReviewRepository.getNextIndex(baseDraftId)
  })

  register('db:review-delete', async (_event, reviewId: number, expectedProjectPath: string) => {
    try {
      assertCurrentProjectPath(expectedProjectPath)
      return ReviewRepository.deleteById(reviewId)
    } catch (err) {
      console.error('[db:review-delete] 失败:', err)
      return { success: false, error: String(err) }
    }
  })
}
