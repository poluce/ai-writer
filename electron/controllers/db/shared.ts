import { ipcMain } from 'electron'
import { isProjectSessionContext } from '../../../src/shared/project-session-context'
import { getActiveProjectPath } from '../../database-lifecycle'
import { projectAccess } from '../../services/project-access'
import { assertRequiredExpectedProjectPath } from '../../utils/project-context'

/**
 * db:* 通道的统一包装层：解析会话上下文、校验当前项目会话，并按 mutation
 * 集合把写通道异常转换为 `{ success: false, error }` 结构化结果。
 */
export type ProjectDatabaseHandler = (event: unknown, ...args: never[]) => unknown
export type DatabaseHandlerRegistrar = (channel: string, handler: ProjectDatabaseHandler) => void

/**
 * 会修改项目数据或生命周期状态的 db:* 通道。仅有这些通道的会话校验/执行异常
 * 会被包装成结构化失败结果；只读通道继续抛出，由调用方感知拒绝。
 */
export const MUTATING_DATABASE_CHANNELS: ReadonlySet<string> = new Set([
  'db:close',
  'db:project-core-update',
  'db:project-core-synopsis-commit',
  'db:project-clear-generated-data',
  'db:blueprint-upsert',
  'db:blueprint-upsert-many',
  'db:blueprint-commit-range',
  'db:blueprint-character-sync-complete',
  'db:blueprint-update-notes',
  'db:blueprint-delete',
  'db:blueprint-clear-all',
  'db:character-roster-commit',
  'db:draft-create',
  'db:draft-update-status',
  'db:draft-update-content',
  'db:draft-replace-annotations',
  'db:draft-delete',
  'db:recovery-candidate-record',
  'db:recovery-candidate-update',
  'db:recovery-candidate-resolve',
  'db:finalization-link-knowledge-document',
  'db:revision-replace-pending',
  'db:review-create',
  'db:review-delete',
  'db:consistency-exemption-save',
  'db:consistency-exemption-revoke',
  'db:post-process-create-run',
  'db:post-process-mark-step-ok',
  'db:post-process-mark-step-failed',
  'db:save-summary-snapshot',
  'db:llm-calls-clear',
  'db:narrative-thread-plan-create',
  'db:narrative-thread-plan-update',
  'db:narrative-thread-plan-delete',
  'db:narrative-thread-event-confirm',
  'db:plot-tree-save',
  'db:plot-tree-clear',
])

/** 每个 db:* handler 都必须显式携带活跃项目根；只比对主进程活动数据库根。 */
export function assertCurrentProjectPath(expectedProjectPath: string): void {
  assertRequiredExpectedProjectPath(getActiveProjectPath(), expectedProjectPath)
}

/** 注册一个受统一项目会话门禁与 mutation guard 保护的 db:* handler。 */
export function registerProjectDatabaseHandler(channel: string, handler: ProjectDatabaseHandler): void {
  ipcMain.handle(channel, async (event, ...args: unknown[]) => {
    const candidate = args.at(-1)
    const context = isProjectSessionContext(candidate) ? candidate : undefined
    if (context) args.pop()
    try {
      projectAccess.assertCurrentProjectContext(context, getActiveProjectPath())
      return await (handler as (event: unknown, ...handlerArgs: unknown[]) => unknown)(event, ...args)
    } catch (error) {
      if (MUTATING_DATABASE_CHANNELS.has(channel)) {
        return { success: false, error: String(error) }
      }
      throw error
    }
  })
}

/** 组合根使用：取得把领域子注册器挂载到受保护 handler 上的注册函数。 */
export function createDatabaseHandlerRegistrar(): DatabaseHandlerRegistrar {
  return (channel, handler) => registerProjectDatabaseHandler(channel, handler)
}
