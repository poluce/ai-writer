import { beforeEach, describe, expect, it } from 'vitest'

import { handleAgentEvent, useAgentStore } from '../../../../src/stores/agent-store'

describe('委派任务到达目标助手时的界面状态', () => {
  beforeEach(() => {
    useAgentStore.setState({
      conversations: [],
      activeConversationId: null,
      activeWriterConversationId: null,
      activeRequestId: null,
    })
  })

  it('写作助手收到委派后立刻显示任务，并进入正在生成状态', () => {
    handleAgentEvent({
      conversationId: 'writer-2e6fb5d2',
      event: {
        type: 'delegated_turn',
        assistantType: 'writer',
        userText: '【来自项目助手的任务委派】\n\n核心任务：\n撰写第 1 章正文',
        queued: false,
      },
    })

    const conversation = useAgentStore.getState().conversations.find(item => item.id === 'writer-2e6fb5d2')
    expect(useAgentStore.getState().activeWriterConversationId).toBe('writer-2e6fb5d2')
    expect(conversation?.messages.map(message => message.role)).toEqual(['user', 'assistant'])
    expect(conversation?.messages[0]?.content).toContain('来自项目助手的任务委派')
    expect(conversation?.messages[1]?.streaming).toBe(true)
  })

  it('目标助手正忙时先显示收到的委派，等这一轮真正开始后再进入生成状态', () => {
    handleAgentEvent({
      conversationId: 'writer-busy',
      event: {
        type: 'delegated_turn',
        assistantType: 'writer',
        userText: '【来自项目助手的任务委派】\n\n核心任务：\n修改第 1 章',
        queued: true,
      },
    })

    let conversation = useAgentStore.getState().conversations.find(item => item.id === 'writer-busy')
    expect(conversation?.messages).toHaveLength(1)
    expect(conversation?.messages[0]?.role).toBe('user')

    handleAgentEvent({
      conversationId: 'writer-busy',
      event: {
        type: 'turn_start',
        userText: '【来自项目助手的任务委派】\n\n核心任务：\n修改第 1 章',
      },
    })

    conversation = useAgentStore.getState().conversations.find(item => item.id === 'writer-busy')
    expect(conversation?.messages.map(message => message.role)).toEqual(['user', 'assistant'])
    expect(conversation?.messages[1]?.streaming).toBe(true)

    handleAgentEvent({
      conversationId: 'writer-busy',
      event: { type: 'done', fullText: '第 1 章已改完。' },
    })
  })

  it('主助手收到完成回报后立刻显示这条消息，并进入正在生成状态', () => {
    handleAgentEvent({
      conversationId: 'lead-1',
      event: {
        type: 'assistant_report',
        fromAssistantType: 'writer',
        userText: '【来自写作助手的消息】\n\n第 1 章正文已落盘。',
        queued: false,
      },
    })

    const conversation = useAgentStore.getState().conversations.find(item => item.id === 'lead-1')
    expect(conversation?.assistantType).toBe('general')
    expect(conversation?.messages.map(message => message.role)).toEqual(['user', 'assistant'])
    expect(conversation?.messages[0]?.content).toContain('来自写作助手的消息')
    expect(conversation?.messages[1]?.streaming).toBe(true)
  })
})
