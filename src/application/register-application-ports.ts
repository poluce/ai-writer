import { registerAgentEditorSnapshotProvider } from '../services/ports/agent-editor-snapshot-port'
import { registerAgentRendererActionHandler } from '../services/ports/agent-renderer-action-port'
import { registerGenerationRuntimeEnvironmentProvider } from '../services/ports/generation-runtime-environment-port'
import { registerProjectWorkflowGate } from '../services/ports/project-workflow-gate-port'
import { registerWorkflowRunStartedListener } from '../services/workflows/workflow-ui-port'
import { captureAgentEditorSnapshot } from './agent/editor-snapshot'
import { handleRendererAction } from './agent/renderer-actions'
import { createRendererGenerationRuntimeEnvironment } from './generation/renderer-environment'
import { projectWorkflowGate } from './project/project-workflow-gate'
import { onWorkflowRunStarted } from './workflows/workflow-ui-bridge'

/**
 * 组合根端口装配：由 initProjectService 在 App 启动时调用。
 *
 * store/services 只依赖无状态的端口契约；具体实现留在 application，避免反向静态导入。
 */
export function registerApplicationPorts(): () => void {
  const disposers = [
    registerAgentEditorSnapshotProvider(captureAgentEditorSnapshot),
    registerAgentRendererActionHandler(handleRendererAction),
    registerGenerationRuntimeEnvironmentProvider(createRendererGenerationRuntimeEnvironment),
    registerProjectWorkflowGate(projectWorkflowGate),
    registerWorkflowRunStartedListener(onWorkflowRunStarted),
  ]
  return () => {
    for (const dispose of [...disposers].reverse()) dispose()
  }
}
