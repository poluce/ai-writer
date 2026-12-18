/** 恢复候选、后处理跑批、LLM 历史统计与摘要快照领域 db:* 子注册器。 */
import type { RecoveryCandidateRecordInput } from '../../../src/shared/recovery-candidate'
import { LLMHistoryRepository } from '../../repositories/llm-repository'
import { PostProcessRepository } from '../../repositories/post-process-repository'
import { RecoveryCandidateRepository } from '../../repositories/recovery-candidate-repository'
import { SummaryRepository } from '../../repositories/summary-repository'
import { projectAccess } from '../../services/project-access'
import { assertCurrentProjectPath, type DatabaseHandlerRegistrar } from './shared'

export function registerWorkflowRecordsDatabaseHandlers(register: DatabaseHandlerRegistrar): void {
  register('db:recovery-candidate-record', async (
    _event,
    request: RecoveryCandidateRecordInput,
    expectedProjectPath: string,
  ) => {
    try {
      assertCurrentProjectPath(expectedProjectPath)
      const active = projectAccess.captureCurrentSession()
      if (!active) throw new Error('缺少当前项目会话，已拒绝保存恢复候选')
      const candidate = RecoveryCandidateRepository.record({ ...request, projectId: active.projectId })
      return { success: true, candidate }
    } catch (error) {
      return { success: false, error: String(error) }
    }
  })

  register('db:recovery-candidate-list', async (_event, expectedProjectPath: string) => {
    assertCurrentProjectPath(expectedProjectPath)
    return RecoveryCandidateRepository.listPending()
  })

  register('db:recovery-candidate-update', async (
    _event,
    candidateId: string,
    visibleText: string,
    expectedProjectPath: string,
  ) => {
    try {
      assertCurrentProjectPath(expectedProjectPath)
      const candidate = RecoveryCandidateRepository.updatePending(candidateId, visibleText)
      return { success: true, candidate }
    } catch (error) {
      return { success: false, error: String(error) }
    }
  })

  register('db:recovery-candidate-resolve', async (
    _event,
    candidateId: string,
    status: 'continued' | 'discarded',
    expectedProjectPath: string,
  ) => {
    try {
      assertCurrentProjectPath(expectedProjectPath)
      RecoveryCandidateRepository.resolve(candidateId, status)
      return { success: true }
    } catch (error) {
      return { success: false, error: String(error) }
    }
  })

  register('db:post-process-create-run', async (
    _event,
    params: {
      triggerSourceType: string
      triggerSourceId: string
      sourceLabel: string
      steps: Array<{ key: string; label: string; critical: boolean }>
    },
    expectedProjectPath: string,
  ) => {
    try {
      assertCurrentProjectPath(expectedProjectPath)
      const id = PostProcessRepository.createRun(params)
      return { success: true, id }
    } catch (err) {
      return { success: false, error: String(err) }
    }
  })

  register('db:post-process-get-latest-run', async (_event, sourceType: string, sourceId: string, expectedProjectPath: string) => {
    assertCurrentProjectPath(expectedProjectPath)
    return PostProcessRepository.getLatestRun(sourceType, sourceId)
  })

  register('db:post-process-get-steps', async (_event, runId: string, expectedProjectPath: string) => {
    assertCurrentProjectPath(expectedProjectPath)
    return PostProcessRepository.getSteps(runId)
  })

  register('db:post-process-mark-step-ok', async (_event, runId: string, stepKey: string, expectedProjectPath: string) => {
    try {
      assertCurrentProjectPath(expectedProjectPath)
      PostProcessRepository.markStepOk(runId, stepKey)
      return { success: true }
    } catch (err) {
      return { success: false, error: String(err) }
    }
  })

  register('db:post-process-mark-step-failed', async (_event, runId: string, stepKey: string, errorMsg: string, expectedProjectPath: string) => {
    try {
      assertCurrentProjectPath(expectedProjectPath)
      PostProcessRepository.markStepFailed(runId, stepKey, errorMsg)
      return { success: true }
    } catch (err) {
      return { success: false, error: String(err) }
    }
  })

  register('db:post-process-is-all-passed', async (_event, sourceType: string, sourceId: string, expectedProjectPath: string) => {
    assertCurrentProjectPath(expectedProjectPath)
    return PostProcessRepository.isAllCriticalPassed(sourceType, sourceId)
  })

  register('db:get-llm-stats', async (_event, expectedProjectPath: string) => {
    assertCurrentProjectPath(expectedProjectPath)
    return LLMHistoryRepository.getStats()
  })

  register('db:get-llm-history', async (_event, limit: number | undefined, expectedProjectPath: string) => {
    assertCurrentProjectPath(expectedProjectPath)
    return LLMHistoryRepository.getHistory(limit ?? 50)
  })

  register('db:llm-calls-clear', async (_event, expectedProjectPath: string) => {
    assertCurrentProjectPath(expectedProjectPath)
    return { success: true, deleted: LLMHistoryRepository.clearAll() }
  })

  register('db:save-summary-snapshot', async (_event, chapterNumber: number, characterStates: string, expectedProjectPath: string) => {
    assertCurrentProjectPath(expectedProjectPath)
    SummaryRepository.saveSnapshot(chapterNumber, characterStates)
    return { success: true }
  })
}
