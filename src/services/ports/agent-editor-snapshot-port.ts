import type { AgentEditorSnapshot } from '../../shared/agent-events'

/**
 * 应用层向 agent-store 提供编辑器快照的端口。
 * store 只依赖该端口；真实实现由 application/agent/editor-snapshot.ts 在组合根注册。
 */
export type AgentEditorSnapshotProvider = (options?: { commitSurface?: boolean }) => AgentEditorSnapshot

let provider: AgentEditorSnapshotProvider | null = null

export function registerAgentEditorSnapshotProvider(next: AgentEditorSnapshotProvider): () => void {
  provider = next
  return () => {
    if (provider === next) provider = null
  }
}

export function captureAgentEditorSnapshot(options?: { commitSurface?: boolean }): AgentEditorSnapshot {
  if (!provider) throw new Error('Agent editor snapshot provider has not been registered.')
  return provider(options)
}
