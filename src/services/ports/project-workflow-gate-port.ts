/**
 * project-store 在创建/打开/关闭项目前调用应用层工作流门禁的端口。
 */
export type ProjectLifecycleOperation = 'create' | 'open' | 'close'

export interface ProjectWorkflowGate {
  confirmAndCancelProjectWorkflows(
    projectPath: string,
    operation: ProjectLifecycleOperation,
    shouldContinue?: () => boolean,
  ): Promise<boolean>
  cancelProjectWorkflowsAndWait(projectPath: string): Promise<void>
}

let gate: ProjectWorkflowGate | null = null

export function registerProjectWorkflowGate(next: ProjectWorkflowGate): () => void {
  gate = next
  return () => {
    if (gate === next) gate = null
  }
}

export async function confirmAndCancelProjectWorkflows(
  projectPath: string,
  operation: ProjectLifecycleOperation,
  shouldContinue: () => boolean = () => true,
): Promise<boolean> {
  if (!gate) return true
  return gate.confirmAndCancelProjectWorkflows(projectPath, operation, shouldContinue)
}

export async function cancelProjectWorkflowsAndWait(projectPath: string): Promise<void> {
  if (!gate) return
  await gate.cancelProjectWorkflowsAndWait(projectPath)
}
