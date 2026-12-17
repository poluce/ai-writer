/**
 * 工具容器类型。
 *
 * 每个工具的参数 schema 都不同（`AgentTool<typeof Schema>`），而会话、工具
 * 构建器与单发层需要把它们放进同一个数组。容器统一取库的默认参数位：
 * `AgentTool<TSchema, unknown>`，其余代码不再出现 `any`。
 */

import type { AgentTool } from '@earendil-works/pi-agent-core'
import type { TSchema } from 'typebox'

import type { ExecutionEnv } from './execution-env'

declare module '@earendil-works/pi-agent-core' {
  interface AgentTool {
    /**
     * 工具自声明的写入判定：判定一次具体调用是否为写入/变动操作。
     * 会话的确认门直接查询此判定，避免在 session 层重复维护各工具的 action 表。
     */
    isWriteOperation?: (params: Record<string, unknown>) => boolean
  }
}

/** 执行工具需要的上下文：只认环境，不依赖旧 harness 的 toolContext 泛型。 */
export interface HarnessToolContext {
  env: ExecutionEnv
}

export type AnyAgentTool = AgentTool<TSchema, unknown>

/** 兼容别名：Pi 1.10 之后领域工具与执行工具都直接是 `AgentTool`。 */
export type AnyHarnessTool = AnyAgentTool

/**
 * 领域工具直接就是 Pi 1.10 的 `AgentTool`；保留该函数的唯一目的是让
 * 调用方在迁移期间无需区分领域/执行工具。异常由 Agent 循环转成错误结果。
 */
export function toHarnessTool(tool: AnyAgentTool): AnyAgentTool {
  return tool
}
