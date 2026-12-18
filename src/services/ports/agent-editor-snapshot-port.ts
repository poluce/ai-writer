import type { AgentEditorSnapshot } from '../../shared/agent-events'
import { getRendererServices } from './renderer-services'

export type { AgentEditorSnapshotProvider } from './renderer-services'

/**
 * agent-store 读取编辑器快照的端口；真实实现由组合根安装，未安装时直接抛错。
 */
export function captureAgentEditorSnapshot(options?: { commitSurface?: boolean }): AgentEditorSnapshot {
  return getRendererServices().agentEditorSnapshotProvider(options)
}
