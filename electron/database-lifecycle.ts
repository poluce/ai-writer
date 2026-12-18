/**
 * 主进程项目数据库生命周期适配层。
 *
 * 这是 electron/database.ts 唯一允许的非 repository 导入者：controller、IPC、
 * 服务与 Pi 工具只通过这里读取活动项目根 / 数据库就绪态，或按受控的生命周期
 * 操作打开、关闭数据库，不接触裸 SQLite 句柄。database.ts 仍只负责连接生命周期；
 * 建表与迁移在 database-schema.ts。
 */
import {
  closeProjectDatabase,
  getCurrentProjectPath,
  getProjectDb,
  initProjectDatabase,
  setProjectDatabaseClosingHandler as setDatabaseClosingHandler,
} from './database'

/** 主进程项目数据库运行态的一次性只读快照。 */
export interface ProjectDatabaseStatus {
  /** 当前已打开项目根路径；未打开时为 null。 */
  readonly activeProjectPath: string | null
  /** 数据库连接是否已就绪。 */
  readonly databaseOpen: boolean
}

/** 注册/清除关库前的运行时熔断回调（例如中止在途 Pi）；由主进程启动时装配。 */
export function setProjectDatabaseClosingHandler(handler: (() => void) | null): void {
  setDatabaseClosingHandler(handler)
}

/** 打开或切换项目数据库（项目打开工作流调用，不改变项目会话租约）。 */
export function openProjectDatabase(projectPath: string): void {
  initProjectDatabase(projectPath)
}

/** 关闭当前项目数据库并触发关库前熔断（项目会话失效由调用方按工作流决定）。 */
export function closeActiveProjectDatabase(): void {
  closeProjectDatabase()
}

/** 当前已打开项目根路径；没有活动数据库时为 null。 */
export function getActiveProjectPath(): string | null {
  return getCurrentProjectPath()
}

/** 当前项目数据库是否已就绪；只暴露布尔值，不向外泄露裸数据库句柄。 */
export function isProjectDatabaseOpen(): boolean {
  return getProjectDb() !== null
}

/** 一次读取活动项目根与数据库就绪态，供状态回报与回滚边界判定使用。 */
export function getProjectDatabaseStatus(): ProjectDatabaseStatus {
  return {
    activeProjectPath: getCurrentProjectPath(),
    databaseOpen: getProjectDb() !== null,
  }
}

/**
 * 在当前项目数据库的同步事务中执行写操作；数据库未打开时拒绝。
 * project:save 用它把核心台账更新包进单事务，具体写入仍由 repository 负责。
 */
export function runInProjectDatabaseTransaction<T>(operation: () => T): T {
  const db = getProjectDb()
  if (!db) throw new Error('项目数据库未打开')
  return db.transaction(operation)()
}
