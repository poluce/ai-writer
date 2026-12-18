/**
 * 工作流启动后的界面副作用端口。
 *
 * workflow-store 只通过本端口通知应用层；实际的底部任务面板切换由
 * src/application/workflows/workflow-ui-bridge.ts 在组合根注册，避免 store → application 静态依赖。
 */
export type WorkflowRunStartedListener = (runId: string) => void

let listener: WorkflowRunStartedListener | null = null

export function registerWorkflowRunStartedListener(next: WorkflowRunStartedListener): () => void {
  listener = next
  return () => {
    if (listener === next) listener = null
  }
}

export function notifyWorkflowRunStarted(runId: string): void {
  listener?.(runId)
}
