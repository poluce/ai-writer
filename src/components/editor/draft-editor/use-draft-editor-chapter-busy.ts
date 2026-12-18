import { useWorkflowStore } from '../../../stores/workflow-store'
import { hasActiveChapterFinalizeRun } from './draft-editor-model'

/**
 * 当前章是否有运行中的定稿工作流。
 * 只订阅 activeRuns，不订阅 globalLogs 等高频更新字段。
 */
export function useDraftEditorChapterBusy(projectKey: string, chapterNumber: number | undefined): boolean {
  const activeRuns = useWorkflowStore(s => s.activeRuns)
  return hasActiveChapterFinalizeRun(activeRuns, projectKey, chapterNumber)
}
