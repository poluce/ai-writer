import { getRendererServices } from '../ports/renderer-services'

export type { WorkflowRunStartedListener } from '../ports/renderer-services'

/**
 * 工作流启动后的界面副作用端口。
 *
 * workflow-store 只通过本适配器调用组合根安装的应用层 listener；
 * 实际的底部任务面板切换由 src/application/workflows/workflow-ui-bridge.ts 实现。
 */
export function notifyWorkflowRunStarted(runId: string): void {
  getRendererServices().workflowRunStartedListener(runId)
}
