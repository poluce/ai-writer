import { projectAccess } from '../services/project-access'

/**
 * 冻结的 Pi 助手项目上下文。
 *
 * 仅由主进程当前已授权的项目会话租约派生，是工具读取项目根路径的唯一来源：
 * 不接收渲染进程传入的路径，也不直接读取可变的数据库全局状态。租约副本被
 * 冻结，工具只能读取，不能篡改会话身份或根目录。
 */
export interface PiProjectContext {
  readonly projectId: string
  readonly rootPath: string
}

/**
 * 捕获当前可信项目会话的不可变副本；未打开项目或会话已失效时返回 null。
 * 每次工具执行都重新捕获，确保切书/关项目后旧上下文不会被继续使用。
 */
export function capturePiProjectContext(): PiProjectContext | null {
  const lease = projectAccess.captureCurrentSession()
  if (!lease) return null
  return Object.freeze({
    projectId: lease.projectId,
    rootPath: lease.rootPath,
  })
}
