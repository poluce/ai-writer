import { getRendererServices } from './renderer-services'

export type {
  ProjectLifecycleOperation,
  ProjectWorkflowGate,
} from './renderer-services'

/**
 * project-store 的项目生命周期门禁适配器。
 * 真实工作流取消/确认由组合根安装的 RendererServices 提供；缺失时 fail-fast。
 */
export async function confirmAndCancelProjectWorkflows(
  projectPath: string,
  operation: 'create' | 'open' | 'close',
  shouldContinue: () => boolean = () => true,
): Promise<boolean> {
  return getRendererServices().projectWorkflowGate.confirmAndCancelProjectWorkflows(
    projectPath,
    operation,
    shouldContinue,
  )
}

export async function cancelProjectWorkflowsAndWait(projectPath: string): Promise<void> {
  await getRendererServices().projectWorkflowGate.cancelProjectWorkflowsAndWait(projectPath)
}
