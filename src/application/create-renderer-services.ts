import { captureAgentEditorSnapshot } from './agent/editor-snapshot'
import { handleRendererAction } from './agent/renderer-actions'
import { assistantTaskRouting } from './agent/assistant-task-routing'
import { editorDraftLedger } from './editor/draft-ledger'
import { draftEditorTabSync } from './editor/draft-tab-sync'
import { createRendererGenerationRuntimeEnvironment } from './generation/renderer-environment'
import { projectWorkflowGate } from './project/project-workflow-gate'
import { projectLifecycleHooks } from './project/project-lifecycle-hooks'
import { onWorkflowRunStarted } from './workflows/workflow-ui-bridge'
import type { RendererServices } from '../services/ports/renderer-services'

/**
 * 渲染层组合根：一次性构建 store/service 需要的全部应用层实现。
 *
 * 这里只返回显式对象，不写模块级全局状态；真正的安装由启动入口
 * （src/main.tsx）或测试 bootstrap 调用 installRendererServices() 完成。
 */
export function createRendererServices(): RendererServices {
  return {
    projectLifecycleHooks,
    projectWorkflowGate,
    agentEditorSnapshotProvider: captureAgentEditorSnapshot,
    agentRendererActionHandler: handleRendererAction,
    generationRuntimeEnvironment: createRendererGenerationRuntimeEnvironment,
    workflowRunStartedListener: onWorkflowRunStarted,
    assistantTaskRouting,
    editorDraftLedger,
    draftEditorTabSync,
  }
}
