import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { abortPiInFlight, resetPiInFlightForTests } from '../../../../../electron/pi/in-flight'
import { AgentSessionManager } from '../../../../../electron/pi/agent-session-manager'
import type { AgentConversationStore } from '../../../../../electron/pi/agent-conversation-store'

const h = vi.hoisted(() => {
  const makeSession = () => ({
    prompt: vi.fn(async () => {}),
    setEditorSnapshot: vi.fn(),
    setTools: vi.fn(async () => {}),
    setSystemPrompt: vi.fn(),
    applyAgentsFilePrompt: vi.fn(async () => {}),
    confirm: vi.fn(),
    abort: vi.fn(),
    close: vi.fn(async () => true),
    isBusy: vi.fn(() => h.busy),
    transcriptLength: vi.fn(async () => h.transcriptLength),
    seedHistory: vi.fn(async () => {}),
    setExecutionMode: vi.fn(),
    getFullText: vi.fn(() => 'mocked text'),
    getLastRunFailure: vi.fn((): string | null => null),
  })
  return {
    sessions: [] as Array<Record<string, ReturnType<typeof vi.fn>>>,
    transcriptLength: 0,
    busy: false,
    createdOptions: [] as Array<Record<string, unknown>>,
    makeSession,
  }
})

vi.mock('../../../../../electron/pi/agent-session', () => ({
  AgentSession: class {
    static create = vi.fn(async (options: Record<string, unknown>) => {
      h.createdOptions.push(options)
      const session = h.makeSession()
      h.sessions.push(session as unknown as Record<string, ReturnType<typeof vi.fn>>)
      return session
    })
  },
}))
vi.mock('../../../../../electron/pi/pi-models', () => ({
  createPiModels: vi.fn(() => ({ models: { streamSimple: vi.fn() }, model: {} })),
}))
vi.mock('../../../../../electron/pi/tool-builder', () => {
  const buildAgentTools = vi.fn(() => [])
  const buildArchitectAgentTools = vi.fn(() => [])
  const buildBlueprintAgentTools = vi.fn(() => [])
  const buildWriterAgentTools = vi.fn(() => [])
  const buildReviewAgentTools = vi.fn(() => [])
  return {
    buildAgentTools,
    buildArchitectAgentTools,
    buildBlueprintAgentTools,
    buildWriterAgentTools,
    buildReviewAgentTools,
    buildToolsForAssistantType: vi.fn((assistantType: string) => {
      switch (assistantType) {
        case 'architect': return buildArchitectAgentTools()
        case 'blueprint': return buildBlueprintAgentTools()
        case 'writer': return buildWriterAgentTools()
        case 'review': return buildReviewAgentTools()
        default: return buildAgentTools()
      }
    }),
    confirmationToolNames: vi.fn(() => new Set(['write'])),
  }
})

vi.mock('../../../../../electron/database', () => ({
  getProjectDb: vi.fn(() => ({})),
}))
vi.mock('../../../../../electron/repositories/review-repository', () => ({
  ReviewRepository: { listSummaries: vi.fn(() => []) },
}))

import { createPiModels } from '../../../../../electron/pi/pi-models'
import { buildAgentTools } from '../../../../../electron/pi/tool-builder'
import { ReviewRepository } from '../../../../../electron/repositories/review-repository'

const createPiModelsMock = createPiModels as ReturnType<typeof vi.fn>
const buildToolsMock = buildAgentTools as ReturnType<typeof vi.fn>
const listSummariesMock = ReviewRepository.listSummaries as ReturnType<typeof vi.fn>
const defaultMakeSession = h.makeSession

function buildManager(
  store: AgentConversationStore | null = null,
  resolveModel?: (modelId?: string) => Record<string, unknown> | null,
) {
  const events: Array<{ conversationId: string; event: unknown }> = []
  const systemPromptSkills: Array<unknown> = []
  const manager = new AgentSessionManager({
    resolveModel: resolveModel
      ? (modelId => resolveModel(modelId) as never)
      : () => ({ id: 'm1', name: 'M', provider: 'gemini', protocol: 'gemini', modelName: 'g', apiKey: 'k', baseUrl: 'https://x', temperature: 0.7, maxTokens: 100, purposes: ['generation'] }),
    resolveSystemPrompt: (_conversationId, skills) => {
      systemPromptSkills.push(skills)
      return 'sys'
    },
    resolveLanguage: () => 'zh-CN',
    emit: (conversationId, event) => events.push({ conversationId, event }),
    rendererAction: () => {},
    resolveConversationStore: () => store,
  })
  return { manager, events, systemPromptSkills }
}

function fakeStore(overrides: Partial<Record<keyof AgentConversationStore, unknown>> = {}) {
  const store = {
    open: vi.fn(async () => ({ metadata: { id: 'conv-1' } })),
    forget: vi.fn(),
    delete: vi.fn(async () => {}),
    close: vi.fn(async () => {}),
    ...overrides,
  }
  return store as unknown as AgentConversationStore & typeof store
}

beforeEach(() => {
  createPiModelsMock.mockClear()
  buildToolsMock.mockClear()
  h.sessions.length = 0
  h.transcriptLength = 0
  h.busy = false
  h.createdOptions.length = 0
  listSummariesMock.mockReset()
  listSummariesMock.mockReturnValue([])
})

afterEach(() => {
  h.makeSession = defaultMakeSession
  resetPiInFlightForTests()
})

async function waitForLatestPrompt(): Promise<void> {
  await vi.waitFor(() => {
    expect(h.sessions.at(-1)?.prompt).toHaveBeenCalled()
  })
}

describe('AgentSessionManager', () => {
  it('creates one session per conversation and reuses it', async () => {
    const { manager } = buildManager(fakeStore())
    await manager.prompt('conv-1', 'hi')
    await manager.prompt('conv-1', 'again')

    expect(createPiModelsMock).toHaveBeenCalledTimes(1)
    expect(buildToolsMock.mock.calls.length).toBeGreaterThanOrEqual(2)
  })

  it('rebuilds the system prompt with the renderer skill catalog on every turn', async () => {
    const { manager, systemPromptSkills } = buildManager(fakeStore())
    const skills = [{ name: 'scene-craft', description: '场景塑造', location: 'managed://skills/scene-craft/SKILL.md', source: 'user' as const }]

    await manager.prompt('conv-1', 'hi')
    await manager.prompt('conv-1', 'again', undefined, undefined, undefined, skills)

    // 会话创建时先建一次初始提示词，之后每一轮都用最新目录刷新。
    expect(systemPromptSkills).toEqual([undefined, undefined, skills])
  })

  it('opens the project session and seeds renderer history only for an empty session', async () => {
    const store = fakeStore()
    const { manager } = buildManager(store)

    await manager.prompt('conv-1', 'hi', undefined, undefined, [{ role: 'user', content: '旧存档的问题' }])

    expect(store.open).toHaveBeenCalledWith('conv-1', { create: true })
    expect(h.sessions[0].transcriptLength).toHaveBeenCalled()
    expect(h.sessions[0].seedHistory).toHaveBeenCalledWith([{ role: 'user', content: '旧存档的问题' }])
  })

  it('leaves a session with stored entries alone', async () => {
    h.transcriptLength = 4
    const store = fakeStore()
    const { manager } = buildManager(store)

    await manager.prompt('conv-1', 'hi', undefined, undefined, [{ role: 'user', content: '渲染层的历史' }])

    expect(h.sessions[0].seedHistory).not.toHaveBeenCalled()
  })

  it('reports a prompt failure when the session store cannot be opened', async () => {
    const store = fakeStore({ open: vi.fn(async () => null) })
    const { manager } = buildManager(store)

    const result = await manager.prompt('conv-1', 'hi')
    expect(result.success).toBe(false)
  })

  it('discards the stored session together with the conversation', async () => {
    const store = fakeStore()
    const { manager } = buildManager(store)
    await manager.prompt('conv-1', 'hi')

    expect(await manager.discard('conv-1')).toEqual({ success: true })
    expect(store.delete).toHaveBeenCalledWith('conv-1')
    expect(h.sessions[0].close).toHaveBeenCalled()
    // 会话运行器关闭会话时也关掉了 Pi 会话，会话存储必须释放它，下一次才能继续读写磁盘。
    expect(store.forget).toHaveBeenCalledWith('conv-1')
    expect(manager.abort('conv-1')).toEqual({ success: false })
  })

  it('refuses the turn with a no-project code when no project store is open', async () => {
    const { manager } = buildManager(null)

    const result = await manager.prompt('conv-1', 'hi')
    expect(result.success).toBe(false)
    expect(result.code).toBe('no-project')
    expect(createPiModelsMock).not.toHaveBeenCalled()
  })

  it('delegates confirm and abort to the session', async () => {
    const { manager } = buildManager(fakeStore())
    await manager.prompt('conv-1', 'hi')

    expect(manager.confirm('conv-1', 'call-1', true)).toEqual({ success: true })
    expect(manager.abort('conv-1')).toEqual({ success: true })
  })

  it('returns failure for an unknown conversation', () => {
    const { manager } = buildManager()
    expect(manager.confirm('missing', 'call-1', true)).toEqual({ success: false })
    expect(manager.abort('missing')).toEqual({ success: false })
  })

  it('registers the session on the shared in-flight table', async () => {
    const { manager } = buildManager(fakeStore())
    await manager.prompt('conv-1', 'hi')

    expect(abortPiInFlight('agent:conv-1')).toBe(true)
  })

  it('aborts and closes every session from abortAll', async () => {
    const { manager } = buildManager(fakeStore())
    await manager.prompt('conv-1', 'hi')
    await manager.prompt('conv-2', 'hi')

    manager.abortAll()
    expect(h.sessions[0].abort).toHaveBeenCalled()
    expect(h.sessions[1].abort).toHaveBeenCalled()
    expect(manager.abort('conv-1')).toEqual({ success: false })
  })

  it('creates a new Agent after abortAll instead of keeping the old session', async () => {
    const { manager } = buildManager(fakeStore())
    await manager.prompt('conv-1', 'hi')
    manager.abortAll()
    // 关掉之后必须还能重新开一个，而不是撞上旧 id。
    expect(await manager.prompt('conv-1', 'again')).toEqual({ success: true })

    expect(createPiModelsMock).toHaveBeenCalledTimes(2)
    expect(h.sessions).toHaveLength(2)
  })

  it('passes the requested thinking level to the session and defaults to off', async () => {
    const { manager } = buildManager(fakeStore())
    await manager.prompt('conv-1', 'hi')
    await manager.prompt('conv-2', 'hi', undefined, undefined, undefined, undefined, 'high')

    expect(h.createdOptions[0].thinkingLevel).toBe('off')
    expect(h.createdOptions[1].thinkingLevel).toBe('high')
    // 助手会话不再携带产品侧的采样/预算补丁，只把原生思考等级交给 pi-durable。
    expect(h.createdOptions[0].sampling).toBeUndefined()
    expect(h.createdOptions[1].sampling).toBeUndefined()
    expect(h.createdOptions[0].applySamplingThinking).toBeUndefined()
    expect(h.createdOptions[1].applySamplingThinking).toBeUndefined()
  })

  it('rebuilds the session when the model changes mid-conversation', async () => {
    const models: Record<string, Record<string, unknown>> = {
      m1: { id: 'm1', name: 'M1', provider: 'gemini', protocol: 'gemini', modelName: 'g1', apiKey: 'k', baseUrl: 'https://x', temperature: 0.7, maxTokens: 100, purposes: ['generation'] },
      m2: { id: 'm2', name: 'M2', provider: 'gemini', protocol: 'gemini', modelName: 'g2', apiKey: 'k', baseUrl: 'https://x', temperature: 0.7, maxTokens: 100, purposes: ['generation'] },
    }
    const store = fakeStore()
    const { manager } = buildManager(store, modelId => models[modelId ?? 'm1'] ?? null)

    await manager.prompt('conv-1', 'hi', 'm1')
    await manager.prompt('conv-1', 'again', 'm2')

    // 换模型 = 换运行时：旧会话关掉，新会话用新档案建，存档要能重新打开
    // （对话正文在存档里，重开的会话照样带着完整历史）。
    expect(h.sessions[0].close).toHaveBeenCalled()
    expect(h.sessions).toHaveLength(2)
    expect(store.forget).toHaveBeenCalledWith('conv-1')
    expect(store.open).toHaveBeenCalledTimes(2)
    expect(createPiModelsMock).toHaveBeenCalledTimes(2)
    expect((createPiModelsMock.mock.calls[1][0] as { modelName: string }).modelName).toBe('g2')
  })

  it('rebuilds the session when the thinking level changes and reuses it when it does not', async () => {
    const { manager } = buildManager(fakeStore())

    await manager.prompt('conv-1', 'hi', undefined, undefined, undefined, undefined, 'low')
    await manager.prompt('conv-1', 'again', undefined, undefined, undefined, undefined, 'low')
    expect(h.sessions).toHaveLength(1)

    await manager.prompt('conv-1', 'third', undefined, undefined, undefined, undefined, 'high')
    expect(h.sessions).toHaveLength(2)
    expect(h.sessions[0].close).toHaveBeenCalled()
  })

  it('rebuilds the session when the model apiKey or baseUrl changes', async () => {
    let currentApiKey = 'key-1'
    const profile = {
      id: 'm1',
      name: 'M',
      provider: 'gemini',
      protocol: 'gemini',
      modelName: 'g',
      get apiKey() { return currentApiKey },
      baseUrl: 'https://x',
      temperature: 0.7,
      maxTokens: 100,
      purposes: ['generation'],
    }
    const { manager } = buildManager(fakeStore(), () => profile as never)

    await manager.prompt('conv-1', 'first')
    expect(h.sessions).toHaveLength(1)

    // User updates apiKey in settings
    currentApiKey = 'key-2'
    await manager.prompt('conv-1', 'second')
    expect(h.sessions).toHaveLength(2)
    expect(h.sessions[0].close).toHaveBeenCalled()
  })

  it('keeps the session when the runtime is unchanged but the profile disappears', async () => {
    let missing = false
    const { manager } = buildManager(fakeStore(), () => (missing
      ? null
      : { id: 'm1', name: 'M', provider: 'gemini', protocol: 'gemini', modelName: 'g', apiKey: 'k', baseUrl: 'https://x', temperature: 0.7, maxTokens: 100, purposes: ['generation'] }))

    await manager.prompt('conv-1', 'hi')
    missing = true
    // 档案被删掉不该让已经打开的老会话直接失效。
    expect(await manager.prompt('conv-1', 'again')).toEqual({ success: true })
    expect(h.sessions).toHaveLength(1)
  })

  it('refuses to switch runtime while a turn is still running', async () => {
    const { manager } = buildManager(fakeStore())
    await manager.prompt('conv-1', 'hi')

    h.busy = true
    const result = await manager.prompt('conv-1', 'again', undefined, undefined, undefined, undefined, 'high')

    expect(result.success).toBe(false)
    expect(result.error).toContain('还在生成')
    expect(h.sessions).toHaveLength(1)
  })

  it('delegates task to target assistant and returns as soon as the task is handed off', async () => {
    const store = fakeStore({
      listConversations: vi.fn(async () => [
        { id: 'architect-existing', assistantType: 'architect', title: '已有架构', updatedAt: 1000 } as never,
      ]),
      open: vi.fn(async () => ({
        metadata: { id: 'architect-existing' },
        setName: vi.fn(),
      })),
    })
    const { manager } = buildManager(store as never)

    const result = await manager.delegateTask({
      target: 'architect',
      task: '完善千机阁设定',
      instructions: '暗夜渊势力',
    }, 'parent-conv-1')

    expect(result.success).toBe(true)
    expect(result.conversationId).toBe('architect-existing')
    expect(result.result).toBeUndefined()
    await waitForLatestPrompt()
  })

  it('returns before the target assistant finishes a slow delegated turn', async () => {
    let releasePrompt = () => {}
    const promptGate = new Promise<void>((resolve) => {
      releasePrompt = resolve
    })
    const store = fakeStore({
      listConversations: vi.fn(async () => [
        { id: 'writer-existing', assistantType: 'writer', title: '已有写作', updatedAt: 1000 } as never,
      ]),
      open: vi.fn(async () => ({
        metadata: { id: 'writer-existing' },
        setName: vi.fn(),
      })),
    })
    const { manager, events } = buildManager(store as never)
    h.makeSession = () => ({
      prompt: vi.fn(async () => {
        await promptGate
      }),
      setEditorSnapshot: vi.fn(),
      setTools: vi.fn(async () => {}),
      setSystemPrompt: vi.fn(),
      applyAgentsFilePrompt: vi.fn(async () => {}),
      confirm: vi.fn(),
      abort: vi.fn(),
      close: vi.fn(async () => true),
      isBusy: vi.fn(() => false),
      transcriptLength: vi.fn(async () => 0),
      seedHistory: vi.fn(async () => {}),
      setExecutionMode: vi.fn(),
      getFullText: vi.fn(() => 'mocked text'),
      getLastRunFailure: vi.fn((): string | null => null),
    })

    const result = await manager.delegateTask({
      target: 'writer',
      task: '撰写第 1 章',
      chapter_number: 1,
    }, 'parent-conv-1')

    expect(result.success).toBe(true)
    expect(result.conversationId).toBe('writer-existing')
    expect(events.some(item => item.conversationId === 'writer-existing' && (item.event as { type?: string }).type === 'delegated_turn')).toBe(true)
    releasePrompt!()
    await waitForLatestPrompt()
  })

  it('queues delegated task when target assistant is busy and executes in same conversation once idle', async () => {
    let finishFirstTurn: () => void
    const firstTurnPromise = new Promise<void>((resolve) => {
      finishFirstTurn = resolve
    })

    const openMock = vi.fn(async (id: string) => ({
      metadata: { id },
      setName: vi.fn(),
    }))
    const store = fakeStore({
      listConversations: vi.fn(async () => [
        { id: 'architect-existing', assistantType: 'architect', title: '已有架构', updatedAt: 1000 } as never,
      ]),
      open: openMock,
    })
    const { manager } = buildManager(store as never)

    // 让首个回合在执行中等待
    const originalMakeSession = h.makeSession
    let firstExecuted = false
    h.makeSession = () => ({
      prompt: vi.fn(async () => {
        if (!firstExecuted) {
          firstExecuted = true
          await firstTurnPromise
        }
      }),
      setEditorSnapshot: vi.fn(),
      setTools: vi.fn(async () => {}),
      setSystemPrompt: vi.fn(),
    applyAgentsFilePrompt: vi.fn(async () => {}),
      confirm: vi.fn(),
      abort: vi.fn(),
      close: vi.fn(async () => true),
      isBusy: vi.fn(() => false),
      transcriptLength: vi.fn(async () => 0),
      seedHistory: vi.fn(async () => {}),
      setExecutionMode: vi.fn(),
      getFullText: vi.fn(() => 'queued task result'),
      getLastRunFailure: vi.fn(() => null),
    })

    const p1 = manager.prompt(
      'architect-existing',
      '正在由用户发言生成中...',
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      'architect',
    )

    // 在第一个回合进行中，项目助手发起委派
    const pDelegated = manager.delegateTask({
      target: 'architect',
      task: '再加个新设定',
    }, 'parent-conv-1')

    // 严格禁止新建临时会话，必定复用已有会话
    expect(openMock).not.toHaveBeenCalledWith(expect.stringMatching(/^architect-[a-f0-9]+$/), expect.anything())

    // 释放第一个回合
    finishFirstTurn!()
    await p1

    // 目标助手正忙时，委派立即返回，任务在前一轮结束后再执行
    const result = await pDelegated
    expect(result.success).toBe(true)
    expect(result.conversationId).toBe('architect-existing')
    expect(result.queued).toBe(true)
    await vi.waitFor(() => {
      expect(h.sessions[0]?.prompt.mock.calls.length).toBeGreaterThanOrEqual(2)
    })

    h.makeSession = originalMakeSession
  })

  it('creates a new conversation only when no conversation exists for the target assistant', async () => {
    const openMock = vi.fn(async (id: string) => ({
      metadata: { id },
      setName: vi.fn(),
    }))
    const store = fakeStore({
      listConversations: vi.fn(async () => []),
      open: openMock,
    })
    const { manager } = buildManager(store as never)

    const result = await manager.delegateTask({
      target: 'blueprint',
      task: '规划第一章细纲',
    }, 'parent-conv-1')

    expect(result.success).toBe(true)
    expect(result.conversationId).toMatch(/^blueprint-/)
    expect(openMock).toHaveBeenCalledWith(expect.stringMatching(/^blueprint-/), { create: true })
    await waitForLatestPrompt()
  })

  it('creates a new review conversation and delegates task when target assistant is review', async () => {
    const openMock = vi.fn(async (id: string) => ({
      metadata: { id },
      setName: vi.fn(),
    }))
    const store = fakeStore({
      listConversations: vi.fn(async () => []),
      open: openMock,
    })
    const { manager } = buildManager(store as never)
    listSummariesMock
      .mockReturnValueOnce([])
      .mockReturnValue([{ id: 9 }])

    const result = await manager.delegateTask({
      target: 'review',
      task: '审查草稿',
      chapter_number: 1,
      instructions: '检查逻辑漏洞',
    }, 'parent-conv-1')

    expect(result.success).toBe(true)
    expect(result.conversationId).toMatch(/^review-/)
    expect(openMock).toHaveBeenCalledWith(expect.stringMatching(/^review-/), { create: true })
    expect(result.result).toBeUndefined()
    await waitForLatestPrompt()
  })


  it('writes author-selected review dimensions into the delegated review prompt', async () => {
    const store = fakeStore({
      listConversations: vi.fn(async () => []),
      open: vi.fn(async (id: string) => ({
        metadata: { id },
        setName: vi.fn(),
      })),
    })
    const { manager } = buildManager(store as never)
    listSummariesMock
      .mockReturnValueOnce([])
      .mockReturnValue([{ id: 9 }])

    await manager.delegateTask({
      target: 'review',
      task: '审查草稿',
      chapter_number: 2,
      review_dimensions: ['logic', 'continuity'],
    }, 'parent-conv-1')

    await waitForLatestPrompt()
    const session = h.sessions.at(-1)!
    const prompt = session.prompt.mock.calls[0][0] as string
    expect(prompt).toContain('目标章节：第 2 章')
    // 维度按定义顺序归一，和手动「AI 审稿」发出的侧重点同源。
    expect(prompt).toContain('重点检查维度：剧情连贯性、剧情合理性')
  })

  it('omits the focus line when no review dimensions are requested', async () => {
    const store = fakeStore({
      listConversations: vi.fn(async () => []),
      open: vi.fn(async (id: string) => ({
        metadata: { id },
        setName: vi.fn(),
      })),
    })
    const { manager } = buildManager(store as never)
    listSummariesMock
      .mockReturnValueOnce([])
      .mockReturnValue([{ id: 9 }])

    await manager.delegateTask({
      target: 'review',
      task: '审查草稿',
      chapter_number: 2,
    }, 'parent-conv-1')

    await waitForLatestPrompt()
    const session = h.sessions.at(-1)!
    const prompt = session.prompt.mock.calls[0][0] as string
    expect(prompt).not.toContain('重点检查维度')
    expect(prompt).not.toContain('全部维度')
  })

  it('retries a delegated review in the background when no report is persisted', async () => {
    const store = fakeStore({
      listConversations: vi.fn(async () => []),
      open: vi.fn(async (id: string) => ({
        metadata: { id },
        setName: vi.fn(),
      })),
    })
    const { manager } = buildManager(store as never)

    const result = await manager.delegateTask({
      target: 'review',
      task: '审查草稿',
      chapter_number: 1,
    }, 'parent-conv-1')

    expect(result.success).toBe(true)
    await vi.waitFor(() => {
      expect(h.sessions.at(-1)?.prompt).toHaveBeenCalledTimes(2)
    })
  })

  it('creates a new writer conversation without sandbox executionEnv and passes writer assistantType', async () => {
    const openMock = vi.fn(async (id: string) => ({
      metadata: { id },
      setName: vi.fn(),
    }))
    const store = fakeStore({
      listConversations: vi.fn(async () => []),
      open: openMock,
    })
    const { manager } = buildManager(store as never)

    const result = await manager.delegateTask({
      target: 'writer',
      task: '撰写第 3 章正文并同步角色状态',
      chapter_number: 3,
      instructions: '突出雨夜伏击的紧张感',
    }, 'parent-conv-1')

    expect(result.success).toBe(true)
    expect(result.conversationId).toMatch(/^writer-/)
    expect(openMock).toHaveBeenCalledWith(expect.stringMatching(/^writer-/), { create: true })
    expect(h.createdOptions.at(-1)).toMatchObject({
      assistantType: 'writer',
    })
    expect(h.createdOptions.at(-1)).not.toHaveProperty('executionEnv')
    await waitForLatestPrompt()
    const session = h.sessions.at(-1)!
    const prompt = session.prompt.mock.calls[0][0] as string
    expect(prompt).toContain('目标章节：第 3 章')
    expect(prompt).toContain('manage_drafts')
    expect(prompt).toContain('随时调用 report_to_lead')
    expect(prompt).toContain('主助手一定收不到')
    expect(prompt).toContain('每章字数是下限')
  })

  it('returns immediately when a delegated assistant reports completion, then starts the lead assistant turn', async () => {
    const store = fakeStore({
      listConversations: vi.fn(async () => [
        { id: 'writer-existing', assistantType: 'writer', title: '已有写作', updatedAt: 1000 } as never,
      ]),
      open: vi.fn(async (id: string) => ({
        metadata: { id },
        setName: vi.fn(),
      })),
    })
    const { manager, events } = buildManager(store as never)

    await manager.prompt('parent-conv-1', '请写作助手写第 1 章')
    await manager.delegateTask({
      target: 'writer',
      task: '撰写第 1 章',
      chapter_number: 1,
    }, 'parent-conv-1')
    await waitForLatestPrompt()

    const result = await manager.reportToLead('writer-existing', '第 1 章正文已落盘。')
    expect(result.success).toBe(true)
    expect(events.some(item => (
      item.conversationId === 'parent-conv-1'
      && (item.event as { type?: string }).type === 'assistant_report'
    ))).toBe(true)

    await vi.waitFor(() => {
      const leadSession = h.sessions[0]
      expect(leadSession?.prompt.mock.calls.some(call => String(call[0]).includes('来自写作助手的消息'))).toBe(true)
    })
  })

  it('关闭后再打开时，尚未回报的委派仍能把完成简报送回主助手', async () => {
    const pending = new Map<string, { leadConversationId: string }>()
    const store = fakeStore({
      listConversations: vi.fn(async () => [
        { id: 'writer-existing', assistantType: 'writer', title: '已有写作', updatedAt: 1000 } as never,
      ]),
      open: vi.fn(async (id: string) => ({
        metadata: { id },
        setName: vi.fn(),
        getValue: vi.fn(async () => {
          const value = pending.get(id)
          return value ? { value } : undefined
        }),
        setValue: vi.fn(async (_name: unknown, value: { leadConversationId: string } | undefined) => {
          if (!value) pending.delete(id)
          else pending.set(id, value)
        }),
      })),
    })
    const first = buildManager(store as never)
    await first.manager.delegateTask({
      target: 'writer',
      task: '撰写第 1 章',
      chapter_number: 1,
    }, 'parent-conv-1')
    await waitForLatestPrompt()
    expect(pending.get('writer-existing')).toEqual({ leadConversationId: 'parent-conv-1' })

    const restarted = buildManager(store as never)
    const result = await restarted.manager.reportToLead('writer-existing', '第 1 章正文已落盘。')
    expect(result.success).toBe(true)
    expect(pending.get('writer-existing')).toEqual({ leadConversationId: 'parent-conv-1' })
    expect(restarted.events.some(item => (
      item.conversationId === 'parent-conv-1'
      && (item.event as { type?: string }).type === 'assistant_report'
    ))).toBe(true)
  })

  it('没有新委派时，专职助手仍能把消息发给当前主助手会话', async () => {
    const store = fakeStore({
      listConversations: vi.fn(async () => [
        { id: 'lead-existing', assistantType: 'general', title: '主助手', updatedAt: 2000 } as never,
        { id: 'writer-existing', assistantType: 'writer', title: '已有写作', updatedAt: 1000 } as never,
      ]),
    })
    const { manager, events } = buildManager(store as never)

    const result = await manager.reportToLead('writer-existing', '第 1 章还差结尾。')
    expect(result.success).toBe(true)
    expect(events.some(item => (
      item.conversationId === 'lead-existing'
      && (item.event as { type?: string }).type === 'assistant_report'
    ))).toBe(true)
  })

  it('项目里还没有主助手会话时，拒绝发送并说明主助手收不到这条消息', async () => {
    const store = fakeStore({
      listConversations: vi.fn(async () => [
        { id: 'writer-existing', assistantType: 'writer', title: '已有写作', updatedAt: 1000 } as never,
      ]),
    })
    const { manager } = buildManager(store as never)

    const result = await manager.reportToLead('writer-existing', '第 1 章正文已落盘。')
    expect(result.success).toBe(false)
    expect(result.error).toContain('主助手不会收到这条消息')
  })

  it('keeps a writer service failure on the writer conversation after the handoff returns', async () => {
    const store = fakeStore({
      listConversations: vi.fn(async () => []),
      open: vi.fn(async (id: string) => ({
        metadata: { id },
        setName: vi.fn(),
      })),
    })
    const { manager } = buildManager(store as never)
    h.makeSession = () => ({
      prompt: vi.fn(async () => {}),
      setEditorSnapshot: vi.fn(),
      setTools: vi.fn(async () => {}),
      setSystemPrompt: vi.fn(),
    applyAgentsFilePrompt: vi.fn(async () => {}),
      confirm: vi.fn(),
      abort: vi.fn(),
      close: vi.fn(async () => true),
      isBusy: vi.fn(() => false),
      transcriptLength: vi.fn(async () => 0),
      seedHistory: vi.fn(async () => {}),
      setExecutionMode: vi.fn(),
      getFullText: vi.fn(() => ''),
      getLastRunFailure: vi.fn((): string | null => '{"error":{"code":503,"message":"No available Gemini accounts: no available accounts","status":"INTERNAL"}}'),
    })

    const result = await manager.delegateTask({
      target: 'writer',
      task: '删除当前项目全部草稿',
      chapter_number: 1,
    }, 'parent-conv-1')

    expect(result.success).toBe(true)
    expect(result.conversationId).toMatch(/^writer-/)
    await waitForLatestPrompt()
  })

  it('runs a delegated writer task on the model id requested by the lead assistant', async () => {
    const store = fakeStore({
      listConversations: vi.fn(async () => []),
      open: vi.fn(async (id: string) => ({
        metadata: { id },
        setName: vi.fn(),
      })),
    })
    const resolveModel = vi.fn((modelId?: string) => ({
      id: modelId ?? 'm1',
      name: 'M',
      provider: 'deepseek',
      protocol: 'openai',
      modelName: modelId ?? 'g',
      apiKey: 'k',
      baseUrl: 'https://x',
      temperature: 0.7,
      maxTokens: 100,
      purposes: ['generation'],
    }))
    const { manager } = buildManager(store as never, resolveModel)

    const result = await manager.delegateTask({
      target: 'writer',
      task: '撰写第 1 章',
      chapter_number: 1,
      model_id: 'deepseek-fast',
    }, 'parent-conv-1')

    expect(result.success).toBe(true)
    await waitForLatestPrompt()
    expect(resolveModel).toHaveBeenCalledWith('deepseek-fast')
  })
})
