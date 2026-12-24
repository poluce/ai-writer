import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { useLLMStore } from '../../../../src/stores/llm-store'
import { useLocaleStore } from '../../../../src/stores/locale-store'
import { useProjectStore } from '../../../../src/stores/project-store'
import { selectIsGenerating, useAgentStore } from '../../../../src/stores/agent-store'

const ipcInvoke = vi.hoisted(() => vi.fn())

vi.mock('../../../../src/services/ipc-client', () => ({
  ipc: {
    invoke: ipcInvoke,
    on: vi.fn(() => () => {}),
    once: vi.fn(),
    send: vi.fn(),
    invokeWithProjectSession: vi.fn(),
  },
}))


describe('助手功能的进程间通信桥接', () => {
  beforeEach(() => {
    useAgentStore.setState({
      conversations: [],
      activeConversationId: null,
      activeRequestId: null,
      toolsInitialized: true,
      composerCitations: [],
    })
    useLocaleStore.setState({ locale: 'zh-CN', initialized: true })
    useLLMStore.setState({ defaultModelId: 'model-a', taskModelRouting: {} })
    vi.stubGlobal('crypto', { randomUUID: vi.fn(() => 'uuid') })
    ipcInvoke.mockReset()
  })

  afterEach(() => {
    useProjectStore.setState({ currentProject: null })
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('sendMessage invokes agent:prompt with the conversation, content, and model', async () => {
    ipcInvoke.mockResolvedValue({ success: true })
    const conversation = useAgentStore.getState().createConversation()
    useAgentStore.getState().setModelId('model-a')

    await useAgentStore.getState().sendMessage('检查项目')

    expect(ipcInvoke).toHaveBeenCalledWith(
      'agent:prompt',
      conversation.id,
      '检查项目',
      'model-a',
      expect.any(Object),
      [],
      // 技能目录随每一轮发给主进程，供系统提示词列出可用技能。
      expect.any(Array),
      // 没选思考等级就不传，主进程按 Pi 默认的 off 处理。
      undefined,
      'plan',
      'general',
    )
  })

  it('sends the conversation thinking level and keeps it when the model changes', async () => {
    ipcInvoke.mockResolvedValue({ success: true })
    useAgentStore.getState().createConversation()
    useAgentStore.getState().setThinkingLevel('high')
    useAgentStore.getState().setModelId('model-b')

    await useAgentStore.getState().sendMessage('写一段')

    const sent = ipcInvoke.mock.calls.find(call => call[0] === 'agent:prompt')
    expect(sent?.[3]).toBe('model-b')
    // 换渠道不该丢掉用户选的思考等级。
    expect(sent?.[7]).toBe('high')
  })

  it('prepends composer draft citations to the outgoing user message', async () => {
    ipcInvoke.mockResolvedValue({ success: true })
    useAgentStore.getState().createConversation()
    useAgentStore.getState().addComposerCitation({
      id: 'cite-1',
      chapterNumber: 3,
      version: 2,
      fromLine: 41,
      toLine: 44,
      quote: '他走了。',
    })

    await useAgentStore.getState().sendMessage('改成他会说的话')

    const sent = ipcInvoke.mock.calls.find(call => call[0] === 'agent:prompt')
    expect(String(sent?.[2])).toContain('【草稿引用 — 第3章 · v2 · 第41–44行】')
    expect(String(sent?.[2])).toContain('「他走了。」')
    expect(String(sent?.[2])).toContain('改成他会说的话')
    expect(useAgentStore.getState().composerCitations).toEqual([])
  })

  it('creates the default conversation and /help response entirely in the frozen English interface locale', async () => {
    useLocaleStore.setState({ locale: 'en-US', initialized: true })

    await useAgentStore.getState().sendMessage('/help')

    const conversation = useAgentStore.getState().getActiveConversation()
    expect(conversation?.title).toBe('New conversation')
    expect(conversation?.messages.at(-1)?.content).toContain('### Available commands')
    expect(conversation?.messages.at(-1)?.content).toContain('Show available commands and features')
    expect(conversation?.messages.at(-1)?.content).toContain('Mentions are not prefetched into the message.')
    expect(conversation?.messages.at(-1)?.content).not.toMatch(/[\u3400-\u9fff]/u)
  })

  it('sends @ mentions as user text without prefetching tool results', async () => {
    ipcInvoke.mockResolvedValue({ success: true })

    await useAgentStore.getState().sendMessage('@角色 帮我看看林舟')

    expect(ipcInvoke).toHaveBeenCalledWith(
      'agent:prompt',
      expect.any(String),
      '@角色 帮我看看林舟',
      undefined,
      expect.any(Object),
      [],
      expect.any(Array),
      undefined,
      'plan',
      'general',
    )
  })

  it('sends architect prompts with assistantType architect and isolated conversation id', async () => {
    ipcInvoke.mockResolvedValue({ success: true })

    const architectConv = useAgentStore.getState().createConversation('architect')
    expect(architectConv.id).toMatch(/^architect-/)
    expect(architectConv.assistantType).toBe('architect')

    await useAgentStore.getState().sendMessage('推演世界观升级体系', 'architect')

    expect(ipcInvoke).toHaveBeenCalledWith(
      'agent:prompt',
      architectConv.id,
      '推演世界观升级体系',
      undefined,
      expect.any(Object),
      [],
      expect.any(Array),
      undefined,
      'plan',
      'architect',
    )
  })

  it('sends blueprint prompts with assistantType blueprint and isolated conversation id', async () => {
    ipcInvoke.mockResolvedValue({ success: true })

    const blueprintConv = useAgentStore.getState().createConversation('blueprint')
    expect(blueprintConv.id).toMatch(/^blueprint-/)
    expect(blueprintConv.assistantType).toBe('blueprint')

    await useAgentStore.getState().sendMessage('推演下一章细纲与章末悬念', 'blueprint')

    expect(ipcInvoke).toHaveBeenCalledWith(
      'agent:prompt',
      blueprintConv.id,
      '推演下一章细纲与章末悬念',
      undefined,
      expect.any(Object),
      [],
      expect.any(Array),
      undefined,
      'plan',
      'blueprint',
    )
  })

  it('sends writer prompts with assistantType writer, isolated id, and routes model selection to drafting', async () => {
    ipcInvoke.mockResolvedValue({ success: true })

    const writerConv = useAgentStore.getState().createConversation('writer')
    expect(writerConv.id).toMatch(/^writer-/)
    expect(writerConv.assistantType).toBe('writer')

    useAgentStore.getState().setModelId('drafting-model-1', 'writer')
    expect(useLLMStore.getState().taskModelRouting['drafting']?.modelId).toBe('drafting-model-1')

    await useAgentStore.getState().sendMessage('撰写第 4 章正文', 'writer')

    expect(ipcInvoke).toHaveBeenCalledWith(
      'agent:prompt',
      writerConv.id,
      '撰写第 4 章正文',
      'drafting-model-1',
      expect.any(Object),
      [],
      expect.any(Array),
      undefined,
      'plan',
      'writer',
    )
  })

  it('ships the skill catalog even when the registry starts loading with this first message', async () => {
    // 清空会话后发第一条：会话是这时才建的，技能注册表也跟着才开始加载。
    // 系统提示词里的技能目录必须在发送前等到加载完成，不能读空注册表。
    const { skillRegistry } = await import('../../../../src/services/agent/skill-registry')
    skillRegistry.clear()
    useAgentStore.setState({ toolsInitialized: false })
    ipcInvoke.mockImplementation(async (channel: string) => {
      if (channel === 'skills:load-user-catalog') {
        return {
          skills: [{
            name: 'scene-craft',
            description: '场景塑造',
            content: '正文',
            baseDir: 'managed://skills/scene-craft',
            filePath: 'managed://skills/scene-craft/SKILL.md',
            source: 'user',
            language: 'zh-CN',
            stage: 'drafting',
            compatible: true,
            reasons: [],
            suggestedStage: 'drafting',
            utf8Bytes: 6,
          }],
          diagnostics: [],
        }
      }
      return { success: true }
    })

    await useAgentStore.getState().sendMessage('看看技能')

    const promptCall = ipcInvoke.mock.calls.find(([channel]) => channel === 'agent:prompt')
    const catalog = promptCall?.[6] as Array<{ name: string }>
    expect(catalog.map(item => item.name)).toContain('scene-craft')
    expect(catalog.length).toBeGreaterThan(1)
  })

  it('derives generating from the active conversation streaming message', async () => {
    let resolvePrompt: ((value: { success: boolean }) => void) | undefined
    ipcInvoke.mockImplementation(() => new Promise(resolve => {
      resolvePrompt = resolve
    }))

    const pending = useAgentStore.getState().sendMessage('Keep writing')
    await vi.waitFor(() => {
      expect(selectIsGenerating(useAgentStore.getState())).toBe(true)
    })
    expect(useAgentStore.getState()).not.toHaveProperty('generating')

    resolvePrompt?.({ success: true })
    await pending
    expect(selectIsGenerating(useAgentStore.getState())).toBe(false)
  })

  it('主助手正在生成时，其他助手的输入状态仍按各自会话判断，并且可以继续提问', async () => {
    const pending = new Map<string, (value: { success: boolean }) => void>()
    ipcInvoke.mockImplementation((channel: string, conversationId?: string) => {
      if (channel !== 'agent:prompt') return Promise.resolve({ success: true })
      return new Promise(resolve => {
        pending.set(String(conversationId), resolve)
      })
    })

    useAgentStore.setState({
      conversations: [
        {
          id: 'lead-1',
          title: '主助手',
          messages: [],
          createdAt: 1,
          updatedAt: 1,
          mode: 'planning',
          modelId: null,
          thinkingLevel: null,
          assistantType: 'general',
        },
        {
          id: 'writer-1',
          title: '写作助手',
          messages: [],
          createdAt: 1,
          updatedAt: 1,
          mode: 'planning',
          modelId: null,
          thinkingLevel: null,
          assistantType: 'writer',
        },
      ],
      activeConversationId: 'lead-1',
      activeWriterConversationId: 'writer-1',
    })

    const leadTurn = useAgentStore.getState().sendMessage('先问主助手', 'general')
    await vi.waitFor(() => {
      expect(selectIsGenerating(useAgentStore.getState(), 'general')).toBe(true)
    })
    expect(selectIsGenerating(useAgentStore.getState(), 'writer')).toBe(false)

    const writerTurn = useAgentStore.getState().sendMessage('再问写作助手', 'writer')
    await vi.waitFor(() => {
      expect(selectIsGenerating(useAgentStore.getState(), 'writer')).toBe(true)
    })
    expect(ipcInvoke.mock.calls.filter(([channel]) => channel === 'agent:prompt')).toHaveLength(2)

    pending.get('lead-1')?.({ success: true })
    await leadTurn
    expect(selectIsGenerating(useAgentStore.getState(), 'general')).toBe(false)
    expect(selectIsGenerating(useAgentStore.getState(), 'writer')).toBe(true)

    pending.get('writer-1')?.({ success: true })
    await writerTurn
    expect(selectIsGenerating(useAgentStore.getState(), 'writer')).toBe(false)
  })

  it('助手正在生成时再发消息会走引导，而不会中止当前回合', async () => {
    ipcInvoke.mockImplementation((channel: string) => {
      if (channel === 'agent:prompt') return new Promise(() => {})
      return Promise.resolve({ success: true })
    })

    void useAgentStore.getState().sendMessage('先写第一章', 'general')
    await vi.waitFor(() => {
      expect(selectIsGenerating(useAgentStore.getState(), 'general')).toBe(true)
    })

    await useAgentStore.getState().sendMessage('改成先写第二章', 'general')

    expect(ipcInvoke).toHaveBeenCalledWith('agent:steer', expect.any(String), '改成先写第二章')
    expect(ipcInvoke.mock.calls.some(([channel]) => channel === 'agent:abort')).toBe(false)
    const messages = useAgentStore.getState().getActiveConversation()?.messages ?? []
    expect(messages.some(message => message.role === 'user' && message.content === '改成先写第二章')).toBe(true)
    expect(selectIsGenerating(useAgentStore.getState(), 'general')).toBe(true)
  })

  it('surfaces an empty successful turn instead of leaving a blank streaming bubble', async () => {
    useLocaleStore.setState({ locale: 'en-US', initialized: true })
    ipcInvoke.mockResolvedValue({ success: true })

    await useAgentStore.getState().sendMessage('Keep writing')

    const last = useAgentStore.getState().getActiveConversation()?.messages.at(-1)
    expect(last?.streaming).toBe(false)
    expect(last?.content).toContain('~/.vela/logs/vela.log')
  })

  it('shows a generic failure when agent:prompt reports an error', async () => {
    useLocaleStore.setState({ locale: 'en-US', initialized: true })
    ipcInvoke.mockResolvedValue({ success: false, error: 'provider-secret-runtime-failure' })

    await useAgentStore.getState().sendMessage('Please inspect the project')

    const content = useAgentStore.getState().getActiveConversation()?.messages.at(-1)?.content ?? ''
    expect(content).toBe('Generation failed. Please try again.')
    expect(content).not.toContain('provider-secret-runtime-failure')
  })

  it('cancelGeneration invokes agent:abort and closes the streaming message', async () => {
    useLocaleStore.setState({ locale: 'en-US', initialized: true })
    ipcInvoke.mockImplementation((channel: string) => {
      if (channel === 'agent:prompt') return new Promise(() => {})
      return Promise.resolve({ success: true })
    })
    useAgentStore.getState().createConversation()
    void useAgentStore.getState().sendMessage('Keep writing')
    await vi.waitFor(() => {
      expect(selectIsGenerating(useAgentStore.getState())).toBe(true)
    })

    await useAgentStore.getState().cancelGeneration()

    expect(ipcInvoke).toHaveBeenCalledWith('agent:abort', expect.any(String))
    expect(useAgentStore.getState().getActiveConversation()?.messages.at(-1)?.content)
      .toContain('_(Generation stopped)_')
    expect(selectIsGenerating(useAgentStore.getState())).toBe(false)
  })

  it('resolveToolConfirmation invokes agent:confirm', async () => {
    ipcInvoke.mockResolvedValue({ success: true })
    useAgentStore.getState().createConversation()
    await useAgentStore.getState().sendMessage('Do something')

    useAgentStore.getState().resolveToolConfirmation('call-1', true)

    expect(ipcInvoke).toHaveBeenCalledWith('agent:confirm', expect.any(String), 'call-1', true)
  })

  it('confirms in the conversation that owns the card and flips it to running immediately', () => {
    ipcInvoke.mockResolvedValue({ success: true })
    useAgentStore.setState({
      activeConversationId: 'general-1',
      conversations: [{
        id: 'architect-1',
        title: '架构推演',
        createdAt: 1,
        updatedAt: 1,
        mode: 'planning',
        modelId: null,
        thinkingLevel: null,
        assistantType: 'architect',
        messages: [{
          id: 'assistant-1',
          role: 'assistant',
          content: '',
          createdAt: 1,
          toolCalls: [{
            id: 'call-9',
            toolName: 'story_architecture',
            arguments: {},
            status: 'waiting_confirm',
          }],
        }],
      }],
    })

    useAgentStore.getState().resolveToolConfirmation('call-9', true)

    // 架构助手有自己的活跃会话，确认必须回到承载这张卡的那一段。
    expect(ipcInvoke).toHaveBeenCalledWith('agent:confirm', 'architect-1', 'call-9', true)
    // 点击当场就把卡片翻到执行态，不用等工具跑完。
    expect(
      useAgentStore.getState().conversations[0].messages[0].toolCalls?.[0].status,
    ).toBe('running')
  })

  it('marks a rejected card as failed right away', () => {
    ipcInvoke.mockResolvedValue({ success: true })
    useAgentStore.setState({
      activeConversationId: 'general-1',
      conversations: [{
        id: 'general-1',
        title: '通用',
        createdAt: 1,
        updatedAt: 1,
        mode: 'planning',
        modelId: null,
        thinkingLevel: null,
        messages: [{
          id: 'assistant-1',
          role: 'assistant',
          content: '',
          createdAt: 1,
          toolCalls: [{
            id: 'call-10',
            toolName: 'write',
            arguments: {},
            status: 'waiting_confirm',
          }],
        }],
      }],
    })

    useAgentStore.getState().resolveToolConfirmation('call-10', false)

    const toolCall = useAgentStore.getState().conversations[0].messages[0].toolCalls?.[0]
    expect(toolCall?.status).toBe('failed')
    expect(toolCall?.error).toBeTruthy()
  })
})
