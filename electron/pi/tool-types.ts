/**
 * 工具容器类型。
 *
 * 每个工具的参数 schema 都不同（`AgentTool<typeof Schema>`），而会话、工具
 * 构建器与单发层需要把它们放进同一个数组。容器统一取库的默认参数位：
 * `AgentTool<TSchema, unknown>`，其余代码不再出现 `any`。
 */

import type { AgentTool } from '@earendil-works/pi-agent-core'
import type { TSchema } from 'typebox'

declare module '@earendil-works/pi-agent-core' {
  interface AgentTool {
    /**
     * 工具自声明的写入判定：判定一次具体调用是否为写入/变动操作。
     * 会话的确认门直接查询此判定，避免在 session 层重复维护各工具的 action 表。
     */
    isWriteOperation?: (params: Record<string, unknown>) => boolean
  }
}

export type AnyAgentTool = AgentTool<TSchema, unknown>
