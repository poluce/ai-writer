import { registerBlueprintDatabaseHandlers } from './db/blueprint'
import { registerCharacterDatabaseHandlers } from './db/character'
import { registerContinuityDatabaseHandlers } from './db/continuity'
import { registerDraftDatabaseHandlers } from './db/draft'
import { registerNarrativeDatabaseHandlers } from './db/narrative'
import { registerProjectCoreDatabaseHandlers } from './db/project-core'
import { registerReviewDatabaseHandlers } from './db/review'
import { createDatabaseHandlerRegistrar } from './db/shared'
import { registerWorkflowRecordsDatabaseHandlers } from './db/workflow-records'

/**
 * 注册全部 db:* IPC 通道。
 *
 * 这里只做领域子注册器的组合：具体频道实现按数据所有权落在 ./db/* 子模块，
 * 每个子模块只依赖本领域 repository / service。统一的会话门禁、项目路径校验
 * 与 mutation guard（异常转结构化失败）由 ./db/shared 包装，所有 db:* 通道
 * 都经过同一入口。
 */
export function registerDatabaseController(): void {
  const register = createDatabaseHandlerRegistrar()
  registerProjectCoreDatabaseHandlers(register)
  registerBlueprintDatabaseHandlers(register)
  registerCharacterDatabaseHandlers(register)
  registerDraftDatabaseHandlers(register)
  registerContinuityDatabaseHandlers(register)
  registerNarrativeDatabaseHandlers(register)
  registerReviewDatabaseHandlers(register)
  registerWorkflowRecordsDatabaseHandlers(register)
}
