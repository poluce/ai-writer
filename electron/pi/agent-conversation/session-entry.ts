import type { AgentMessage } from '@earendil-works/pi-agent-core'

/** 会话配置里 lane 配置的键名。 */
export const AGENT_LANE_NAME = 'main'

/**
 * `foldEntriesToMessages` 消费的消息条目。
 * durable 条目先还原成这个形状，再折叠成界面气泡。
 */
export interface PiSessionEntry {
  id: string
  type: 'message'
  message: AgentMessage
  timestamp: number
  seq?: number
  parentId?: string | null
}
