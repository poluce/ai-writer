import { useEffect } from 'react'
import { useLLMStore } from '../../stores/llm-store'
import type { AssistantType } from '../../shared/agent-conversation-archive'
import AgentHeader from './agent/AgentHeader'
import AgentConversation from './agent/AgentConversation'

/**
 * 右侧助手面板。按 assistantType 切换通用 / 架构 / 蓝图 / 写作 / 审稿会话。
 * - 顶部：AgentHeader（新建/历史/更多/关闭）
 * - 主体：AgentConversation（空状态/对话/历史三态）
 */
export default function AssistantPanel({
  assistantType = 'general',
}: {
  assistantType?: AssistantType
}) {
  const init = useLLMStore(s => s.init)
  const loaded = useLLMStore(s => s.loaded)
  useEffect(() => {
    if (!loaded) init()
  }, [init, loaded])

  return (
    <div className="writer-ai-panel w-full h-full flex flex-col overflow-hidden">
      <AgentHeader assistantType={assistantType} />
      <div className="flex-1 overflow-hidden">
        <AgentConversation assistantType={assistantType} />
      </div>
    </div>
  )
}
