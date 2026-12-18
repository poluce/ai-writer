/** 项目主台账、清空生成数据与 db:close 生命周期通道子注册器。 */
import { closeActiveProjectDatabase } from '../../database-lifecycle'
import { projectAccess } from '../../services/project-access'
import {
  ProjectCoreRepository,
  type ProjectCoreData,
  type ProjectCoreSynopsisCommitRequest,
} from '../../repositories/project-core-repository'
import { ProjectClearRepository, type ProjectClearOptions } from '../../repositories/project-clear-repository'
import { assertCurrentProjectPath, type DatabaseHandlerRegistrar } from './shared'

export function registerProjectCoreDatabaseHandlers(register: DatabaseHandlerRegistrar): void {
  register('db:close', async (_event, expectedProjectPath: string) => {
    assertCurrentProjectPath(expectedProjectPath)
    closeActiveProjectDatabase()
    projectAccess.invalidateCurrentSession()
    return { success: true }
  })

  register('db:project-core-get', async (_event, expectedProjectPath: string) => {
    assertCurrentProjectPath(expectedProjectPath)
    return ProjectCoreRepository.get()
  })

  register('db:project-core-update', async (
    _event,
    data: Partial<ProjectCoreData>,
    expectedProjectPath: string,
  ) => {
    try {
      assertCurrentProjectPath(expectedProjectPath)
      ProjectCoreRepository.update(data)
      return { success: true }
    } catch (err) {
      console.error('[db:project-core-update] 失败:', err)
      return { success: false, error: String(err) }
    }
  })

  register('db:project-core-synopsis-commit', async (
    _event,
    request: ProjectCoreSynopsisCommitRequest,
    expectedProjectPath: string,
  ) => {
    assertCurrentProjectPath(expectedProjectPath)
    if (!ProjectCoreRepository.commitSynopsis(request)) {
      return { success: false, error: '项目数据已变化，已拒绝覆盖情节大纲' }
    }
    return { success: true }
  })

  register('db:project-clear-generated-data', async (
    _event,
    options: ProjectClearOptions,
    expectedProjectPath: string,
  ) => {
    try {
      assertCurrentProjectPath(expectedProjectPath)
      const result = ProjectClearRepository.clearGeneratedData(options)
      return { success: true, ...result }
    } catch (err) {
      console.error('[db:project-clear-generated-data] 失败:', err)
      return { success: false, error: String(err) }
    }
  })
}
