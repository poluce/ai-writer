/** 叙事线索（伏笔/支线）与剧情树领域 db:* 子注册器。 */
import { isPlotTreeSourceRevision } from '../../../src/shared/plot-tree'
import { NarrativeThreadRepository } from '../../repositories/narrative-thread-repository'
import { PlotTreeRepository } from '../../repositories/plot-tree-repository'
import { assertCurrentProjectPath, type DatabaseHandlerRegistrar } from './shared'

export function registerNarrativeDatabaseHandlers(register: DatabaseHandlerRegistrar): void {
  register('db:narrative-thread-list', async (_event, expectedProjectPath: string) => {
    assertCurrentProjectPath(expectedProjectPath)
    return NarrativeThreadRepository.list()
  })

  register('db:narrative-thread-list-relevant', async (_event, context, expectedProjectPath: string) => {
    assertCurrentProjectPath(expectedProjectPath)
    return NarrativeThreadRepository.listRelevantActive(context)
  })

  register('db:narrative-thread-plan-create', async (_event, input, expectedProjectPath: string) => {
    assertCurrentProjectPath(expectedProjectPath)
    return { success: true, plan: NarrativeThreadRepository.createPlan(input) }
  })

  register('db:narrative-thread-plan-update', async (_event, id: number, input, expectedProjectPath: string) => {
    assertCurrentProjectPath(expectedProjectPath)
    return { success: true, plan: NarrativeThreadRepository.updatePlan(id, input) }
  })

  register('db:narrative-thread-plan-delete', async (_event, id: number, expectedProjectPath: string) => {
    assertCurrentProjectPath(expectedProjectPath)
    NarrativeThreadRepository.deletePlan(id)
    return { success: true }
  })

  register('db:narrative-thread-event-confirm', async (_event, input, expectedProjectPath: string) => {
    assertCurrentProjectPath(expectedProjectPath)
    return { success: true, event: NarrativeThreadRepository.confirmEvent(input) }
  })

  register('db:plot-tree-read', async (_event, expectedProjectPath: string) => {
    assertCurrentProjectPath(expectedProjectPath)
    return PlotTreeRepository.read()
  })

  register('db:plot-tree-save', async (
    _event,
    snapshot,
    expectedSourceRevision: string,
    expectedProjectPath: string,
  ) => {
    try {
      assertCurrentProjectPath(expectedProjectPath)
      if (!isPlotTreeSourceRevision(expectedSourceRevision)) {
        throw new Error('剧情树来源版本无效')
      }
      return {
        success: true,
        snapshot: PlotTreeRepository.save(snapshot, expectedSourceRevision),
      }
    } catch (error) {
      const message = String(error)
      return {
        success: false,
        ...(message.includes('剧情资料在生成期间已更新')
          ? { errorCode: 'sources-changed' as const }
          : {}),
        error: message,
      }
    }
  })

  register('db:plot-tree-clear', async (_event, expectedProjectPath: string) => {
    assertCurrentProjectPath(expectedProjectPath)
    PlotTreeRepository.clear()
    return { success: true }
  })
}
