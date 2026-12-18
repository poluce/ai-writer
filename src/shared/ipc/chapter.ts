/**
 * chapter 领域 IPC 频道/类型契约。
 *
 * 由 src/shared/ipc-channels.ts 聚合导出，保持 channel 名、参数与返回值类型不变。
 */
import type { ChapterDeletionOperation, ChapterDeletionResult, DeleteFinalizedChapterRequest } from '../chapter-deletion'

export interface ChapterLifecycleChannels {
  'chapter:delete-finalized': {
    args: [request: DeleteFinalizedChapterRequest, expectedProjectPath: string]
    return: ChapterDeletionResult
  }
  'chapter:retry-deletion': {
    args: [operationId: string, expectedProjectPath: string]
    return: ChapterDeletionResult
  }
  'chapter:confirm-legacy-knowledge-absent': {
    args: [operationId: string, expectedProjectPath: string]
    return: ChapterDeletionResult
  }
  'chapter:list-incomplete-deletions': {
    args: [expectedProjectPath: string]
    return: { success: boolean; operations?: ChapterDeletionOperation[]; error?: string }
  }
}
