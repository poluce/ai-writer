import { onAgentEvent } from '../../services/clients/agent-client'
import { useAgentStore } from '../../stores/agent-store'
import { useLayoutStore, type RightView } from '../../stores/layout-store'
import type { AssistantType } from '../../shared/agent-conversation-archive'

function rightViewForAssistant(type: AssistantType): RightView {
  return type === 'general' ? 'agent' : type
}

/** 主助手派出任务后，立刻打开目标助手面板，让作者看到对方已收到委派。
 *  被委派助手回报完成后，立刻打开主助手面板，让作者看到主助手已收到回报。 */
export function installDelegatedTurnPanelSwitch(): () => void {
  return onAgentEvent(({ conversationId, event }) => {
    if (event.type === 'delegated_turn') {
      useAgentStore.getState().selectConversation(conversationId, event.assistantType)
      useLayoutStore.getState().openRightPanel(rightViewForAssistant(event.assistantType))
      return
    }
    if (event.type !== 'assistant_report') return
    useAgentStore.getState().selectConversation(conversationId, 'general')
    useLayoutStore.getState().openRightPanel('agent')
  })
}
