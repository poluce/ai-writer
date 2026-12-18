/** 草稿、批注与定稿导出/绑定领域 db:* 子注册器。 */
import type { DraftAnnotation } from '../../../src/shared/draft-annotation'
import type { DraftSourceDependency } from '../../../src/shared/draft-source-dependency'
import { DraftRepository } from '../../repositories/draft-repository'
import { DraftAnnotationRepository } from '../../repositories/draft-annotation-repository'
import { FinalizationRepository } from '../../repositories/finalization-repository'
import { readAuthoritativeChapterSequence } from '../../repositories/authoritative-chapter-sequence-repository'
import { assertCurrentProjectPath, type DatabaseHandlerRegistrar } from './shared'

export function registerDraftDatabaseHandlers(register: DatabaseHandlerRegistrar): void {
  register('db:draft-create', async (_event, params: {
    chapterNumber: number
    version: number
    source: 'write' | 'rewrite'
    content: string
    wordCount: number
    sourceDependencies?: DraftSourceDependency[]
  }, expectedProjectPath: string) => {
    try {
      assertCurrentProjectPath(expectedProjectPath)
      const id = DraftRepository.create(params)
      return { success: true, id }
    } catch (err) {
      return { success: false, error: String(err) }
    }
  })

  register('db:draft-list', async (_event, chapterNumber: number, expectedProjectPath: string) => {
    assertCurrentProjectPath(expectedProjectPath)
    return DraftRepository.listByChapter(chapterNumber)
  })

  register('db:draft-list-all', async (_event, expectedProjectPath: string) => {
    assertCurrentProjectPath(expectedProjectPath)
    return DraftRepository.listAll()
  })

  register('db:draft-get-meta', async (_event, id: number, expectedProjectPath: string) => {
    assertCurrentProjectPath(expectedProjectPath)
    return DraftRepository.getMeta(id)
  })

  register('db:draft-get-full', async (_event, id: number, expectedProjectPath: string) => {
    assertCurrentProjectPath(expectedProjectPath)
    return DraftRepository.getFull(id)
  })

  register('db:draft-get-latest', async (_event, chapterNumber: number, expectedProjectPath: string) => {
    assertCurrentProjectPath(expectedProjectPath)
    return DraftRepository.getLatestByChapter(chapterNumber)
  })

  register('db:draft-get-finalized', async (_event, chapterNumber: number, expectedProjectPath: string) => {
    assertCurrentProjectPath(expectedProjectPath)
    return DraftRepository.getFinalizedByChapter(chapterNumber)
  })

  register('db:draft-get-max-finalized-chapter', async (_event, expectedProjectPath: string) => {
    assertCurrentProjectPath(expectedProjectPath)
    return DraftRepository.getMaxFinalizedChapter()
  })

  register('db:draft-authority-sequence', async (_event, expectedProjectPath: string) => {
    assertCurrentProjectPath(expectedProjectPath)
    return readAuthoritativeChapterSequence()
  })

  register('db:draft-export-snapshot', async (_event, expectedProjectPath: string) => {
    assertCurrentProjectPath(expectedProjectPath)
    return FinalizationRepository.listAuthoritativeForExport()
  })

  register('db:draft-export-authority-current', async (_event, receipt, expectedProjectPath: string) => {
    assertCurrentProjectPath(expectedProjectPath)
    return FinalizationRepository.matchesAuthoritativeExportReceipt(receipt)
  })

  register('db:draft-next-version', async (_event, chapterNumber: number, expectedProjectPath: string) => {
    assertCurrentProjectPath(expectedProjectPath)
    return DraftRepository.getNextVersion(chapterNumber)
  })

  register('db:draft-update-status', async (_event, id: number, status: string, wordCount: number | undefined, expectedProjectPath: string) => {
    try {
      assertCurrentProjectPath(expectedProjectPath)
      DraftRepository.updateStatus(id, status, wordCount)
      return { success: true }
    } catch (err) {
      return { success: false, error: String(err) }
    }
  })

  register('db:draft-list-annotations', async (_event, draftId: number, expectedProjectPath: string) => {
    assertCurrentProjectPath(expectedProjectPath)
    return DraftAnnotationRepository.list(draftId)
  })

  register('db:draft-replace-annotations', async (_event, draftId: number, annotations: DraftAnnotation[], expectedProjectPath: string) => {
    try {
      assertCurrentProjectPath(expectedProjectPath)
      DraftAnnotationRepository.replace(draftId, annotations)
      return { success: true }
    } catch (err) {
      return { success: false, error: String(err) }
    }
  })

  register('db:draft-update-content', async (_event, id: number, content: string, wordCount: number, expectedProjectPath: string) => {
    try {
      assertCurrentProjectPath(expectedProjectPath)
      const draft = DraftRepository.getMeta(id)
      if (!draft) throw new Error(`草稿不存在：${id}`)
      if (draft.status === 'finalized') {
        throw new Error('已定稿正文为只读内容，不能再修改')
      }
      DraftRepository.updateContent(id, content, wordCount)
      return { success: true }
    } catch (err) {
      return { success: false, error: String(err) }
    }
  })

  register('db:draft-delete', async (_event, id: number, expectedProjectPath: string) => {
    try {
      assertCurrentProjectPath(expectedProjectPath)
      DraftRepository.delete(id)
      return { success: true }
    } catch (err) {
      if (
        err
        && typeof err === 'object'
        && 'code' in err
        && err.code === 'FINALIZED_DRAFT_DELETE_REQUIRED'
      ) {
        return { success: false, errorCode: 'FINALIZED_DRAFT_DELETE_REQUIRED' as const }
      }
      return { success: false, error: String(err) }
    }
  })

  register('db:finalization-link-knowledge-document', async (
    _event,
    draftId: number,
    documentId: string,
    expectedProjectPath: string,
  ) => {
    try {
      assertCurrentProjectPath(expectedProjectPath)
      return {
        success: true,
        finalization: FinalizationRepository.linkKnowledgeDocument(draftId, documentId),
      }
    } catch (err) {
      return { success: false, error: String(err) }
    }
  })
}
