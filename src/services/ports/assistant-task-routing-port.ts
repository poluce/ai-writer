import type { CreationTaskKey, ModelProfile } from '../../shared/ipc-channels'
import type { AssistantThinkingLevel } from '../../shared/agent-runtime'
import { getRendererServices } from './renderer-services'

export type { AssistantTaskRoutingPort } from './renderer-services'

export function persistAssistantModelId(taskKey: CreationTaskKey, modelId: string): void {
  getRendererServices().assistantTaskRouting.persistModelId(taskKey, modelId)
}

export function persistAssistantThinkingLevel(
  taskKey: CreationTaskKey,
  thinkingLevel: AssistantThinkingLevel,
): void {
  getRendererServices().assistantTaskRouting.persistThinkingLevel(taskKey, thinkingLevel)
}

export function listAssistantModels(): readonly Pick<ModelProfile, 'id' | 'modelName'>[] {
  return getRendererServices().assistantTaskRouting.listModels()
}
