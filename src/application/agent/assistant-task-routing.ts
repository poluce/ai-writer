import type { CreationTaskKey } from '../../shared/ipc-channels'
import type { AssistantThinkingLevel } from '../../shared/agent-runtime'
import { useLLMStore } from '../../stores/llm-store'
import type { AssistantTaskRoutingPort } from '../../services/ports/renderer-services'

export const assistantTaskRouting: AssistantTaskRoutingPort = {
  persistModelId(taskKey: CreationTaskKey, modelId: string): void {
    const currentRouting = useLLMStore.getState().taskModelRouting[taskKey]
    void useLLMStore.getState().setTaskConfig(taskKey, {
      ...currentRouting,
      modelId,
    })
  },
  persistThinkingLevel(taskKey: CreationTaskKey, thinkingLevel: AssistantThinkingLevel): void {
    const currentRouting = useLLMStore.getState().taskModelRouting[taskKey]
    void useLLMStore.getState().setTaskConfig(taskKey, {
      ...currentRouting,
      thinkingLevel,
    })
  },
  listModels() {
    return useLLMStore.getState().models
  },
}
