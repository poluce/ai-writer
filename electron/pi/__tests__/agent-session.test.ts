import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

import type { AgentTool } from '@earendil-works/pi-agent-core'
import { createModels, type TranscriptContext } from '@earendil-works/pi-ai'
import { Type } from 'typebox'
import {
  fauxAssistantMessage,
  fauxProvider,
  fauxToolCall,
  type FauxResponseStep,
} from '@earendil-works/pi-ai/providers/faux'

import { fauxChatModel } from './faux-model'

import { AgentSession, AGENT_LANE_NAME, VELA_SESSION_CONFIG } from '../agent-session'
import { MemorySessionRepo, type PiSession } from '../agent-conversation-store'
import { extractAuthorMessageText } from '../agent-l1-context'
import { ConfinedExecutionEnv } from '../confined-execution-env'
import { LocalExecutionEnv } from '../local-execution-env'
import { BACKGROUND_CONTEXT } from '../runtime-context'
import type { ExecutionEnv } from '../execution-env'
import type { PiAgentEvent } from '../agent-session'

const capturedContexts: TranscriptContext[] = []

const AddSchema = Type.Object({ a: Type.Number(), b: Type.Number() })

const addTool: AgentTool<typeof AddSchema, { sum: number }> = {
  name: 'add_numbers',
  label: 'Add Numbers',
  description: 'Add two numbers.',
  parameters: AddSchema,
  execute: async (_id, params) => ({
    content: [{ type: 'text', text: String(params.a + params.b) }],
    details: { sum: params.a + params.b },
  }),
}

interface Harness {
  session: AgentSession
  events: PiAgentEvent[]
  harnessSession: PiSession
}

async function buildSession(options: {
  decision?: (callId: string) => boolean
  tools?: AgentTool<never, unknown>[]
  confirmationToolNames?: ReadonlySet<string>
  systemPrompt?: string
  harnessSession?: PiSession
  responses?: FauxResponseStep[]
  compactionSettings?: { enabled: boolean; reserveTokens: number; keepRecentTokens: number }
  contextWindow?: number
  withExecutionEnv?: boolean
  executionEnv?: ExecutionEnv
  thinkingLevel?: 'off' | 'low' | 'medium' | 'high'
  applySamplingThinking?: boolean
} = {}): Promise<Harness> {
  const faux = fauxProvider()
  const models = createModels()
  models.setProvider(faux.provider)
  const model = fauxChatModel(faux)
  if (options.contextWindow !== undefined) model.contextWindow = options.contextWindow
  capturedContexts.length = 0

  const scripted = options.responses ?? [
    fauxAssistantMessage([fauxToolCall('add_numbers', { a: 12, b: 7 })]),
    fauxAssistantMessage('The sum is 19.'),
  ]
  faux.setResponses(scripted.map(step => (context: TranscriptContext) => {
    capturedContexts.push(context)
    if (typeof step !== 'function') return step
    return step(
      context,
      undefined,
      { callCount: 0, deferredFetchCount: 0, cancelledDeferred: [] },
      undefined as never,
    )
  }))

  const repo = new MemorySessionRepo()
  const harnessSession = options.harnessSession ?? await repo.create({ id: 'conv-1' }, BACKGROUND_CONTEXT)

  const events: PiAgentEvent[] = []
  const harness: Harness = {
    session: undefined as unknown as AgentSession,
    events,
    harnessSession,
  }
  harness.session = await AgentSession.create({
    models,
    model,
    modelIdentity: { modelId: 'faux-model', modelName: 'faux-model' },
    systemPrompt: options.systemPrompt ?? 'You are a calculator.',
    tools: (options.tools ?? [addTool]) as never,
    ...(options.confirmationToolNames ? { confirmationToolNames: options.confirmationToolNames } : {}),
    ...(options.compactionSettings ? { compactionSettings: options.compactionSettings } : {}),
    ...(options.thinkingLevel ? { thinkingLevel: options.thinkingLevel } : {}),
    ...(options.applySamplingThinking === undefined
      ? {}
      : { applySamplingThinking: options.applySamplingThinking }),
    language: 'zh-CN',
    ...(options.executionEnv
      ? { executionEnv: options.executionEnv }
      : options.withExecutionEnv
        ? { executionEnv: new LocalExecutionEnv({ cwd: os.tmpdir() }) }
        : {}),
    emit: (event) => {
      events.push(event)
      if (event.type === 'tool_call_confirm') {
        harness.session.confirm(event.call.id, (options.decision ?? (() => true))(event.call.id))
      }
    },
    session: harnessSession,
    conversationId: 'conv-1',
  })
  return harness
}

describe('AgentSession', () => {
  it('emits the full event sequence and executes a confirmed tool', async () => {
    const { session, events } = await buildSession({
      confirmationToolNames: new Set(['add_numbers']),
    })

    await session.prompt('What is 12 + 7?')
    await session.close()

    const types = events.map((e) => e.type)
    expect(types).toContain('text_delta')
    expect(types).toContain('tool_call_start')
    expect(types).toContain('tool_call_confirm')
    expect(types).toContain('tool_call_complete')
    expect(types).toContain('done')
    // 确认一落定就把卡片翻到执行态，渲染层不必等工具跑完才看到变化。
    expect(types).toContain('tool_call_status')
    const status = events.find((e) => e.type === 'tool_call_status')
    if (status?.type === 'tool_call_status') {
      expect(status.call.status).toBe('running')
      expect(status.call.toolName).toBe('add_numbers')
      expect(types.indexOf('tool_call_status')).toBeLessThan(types.indexOf('tool_call_complete'))
    }

    const complete = events.find((e) => e.type === 'tool_call_complete')
    expect(complete).toBeDefined()
    if (complete?.type === 'tool_call_complete') {
      expect(complete.call.status).toBe('completed')
      expect(complete.call.result).toEqual({ sum: 19 })
    }
    // 卡片先于确认请求到达渲染层（harness 的钩子先于 tool_start 事件）。
    expect(types.indexOf('tool_call_start')).toBeLessThan(types.indexOf('tool_call_confirm'))
  })

  it('blocks a declined tool and reports it as failed', async () => {
    const { session, events } = await buildSession({
      confirmationToolNames: new Set(['add_numbers']),
      decision: () => false,
    })

    await session.prompt('What is 12 + 7?')
    await session.close()

    const status = events.find((e) => e.type === 'tool_call_status')
    if (status?.type === 'tool_call_status') {
      expect(status.call.status).toBe('failed')
      expect(status.call.error).toContain('用户拒绝执行')
    } else {
      throw new Error('declined tool should emit an immediate failed status')
    }

    const complete = events.find((e) => e.type === 'tool_call_complete')
    expect(complete).toBeDefined()
    if (complete?.type === 'tool_call_complete') {
      expect(complete.call.status).toBe('failed')
      expect(complete.call.error).toContain('用户拒绝执行')
    }
  })

  it('lets the harness persist every turn as session entries', async () => {
    const { session, harnessSession } = await buildSession({
      tools: [],
      responses: [fauxAssistantMessage('你好呀')],
    })

    await session.prompt('你好')

    const branch = await harnessSession.branch(AGENT_LANE_NAME, BACKGROUND_CONTEXT)
    const entries = await branch?.findEntries({ order: 'oldestFirst' }, BACKGROUND_CONTEXT) ?? []
    expect(entries.map(entry => entry.type)).toEqual(['message', 'message'])
    expect(entries.map(entry => (entry.type === 'message' ? entry.message.role : '')))
      .toEqual(['user', 'assistant'])
    await session.close()
  })

  it('counts existing entries and seeds legacy text history only once', async () => {
    const { session, harnessSession } = await buildSession({ tools: [], systemPrompt: 's' })

    expect(await session.transcriptLength()).toBe(0)
    await session.seedHistory([
      { role: 'user', content: '上一本的问题' },
      { role: 'assistant', content: '上一本的回答' },
    ])
    expect(await session.transcriptLength()).toBe(2)
    await session.close()
    expect(harnessSession.metadata.id).toBe('conv-1')
  })

  it('restores context from the session and embeds the L1 snapshot inside the current user message', async () => {
    const faux = fauxProvider()
    const models = createModels()
    models.setProvider(faux.provider)
    const captured: TranscriptContext[] = []
    faux.setResponses([
      (context) => {
        captured.push(context)
        return fauxAssistantMessage('第一轮')
      },
      (context) => {
        captured.push(context)
        return fauxAssistantMessage('第二轮')
      },
    ])

    const repo = new MemorySessionRepo()
    const harnessSession = await repo.create({ id: 'conv-1' }, BACKGROUND_CONTEXT)
    const session = await AgentSession.create({
      models,
      model: fauxChatModel(faux),
      modelIdentity: { modelId: 'faux-model', modelName: 'faux-model' },
      systemPrompt: 'You are a calculator.',
      tools: [],
      language: 'zh-CN',
      emit: () => {},
      session: harnessSession,
      conversationId: 'conv-1',
    })

    session.setEditorSnapshot({
      tabs: [],
      project: { open: true, name: '测试书', path: '/tmp/book' },
    })
    await session.prompt('第一问')
    await session.prompt('第二问')
    await session.close()

    expect(captured).toHaveLength(2)
    const textOf = (content: unknown): string =>
      typeof content === 'string'
        ? content
        : Array.isArray(content)
          ? content
            .map(part => (
              part && typeof part === 'object' && 'text' in part
                ? String((part as { text: unknown }).text)
                : ''
            ))
            .join('')
          : ''
    const systemPromptOf = (context: TranscriptContext): string => {
      const system = context.messages.find(message => message.role === 'system')
      return system ? textOf(system.content) : ''
    }
    // L1 不再进系统提示词：系统提示逐字节稳定，前缀缓存不会被界面变化打断。
    expect(systemPromptOf(captured[0])).toBe('You are a calculator.')
    expect(systemPromptOf(captured[1])).toBe('You are a calculator.')
    const conversationMessages = (context: TranscriptContext) =>
      context.messages.filter(message => message.role !== 'system')
    // 第一轮：同一条作者消息内，系统上下文在前、作者原文在后。
    expect(conversationMessages(captured[0])).toHaveLength(1)
    expect(conversationMessages(captured[0])[0].role).toBe('user')
    const firstText = textOf(conversationMessages(captured[0])[0].content)
    expect(firstText).toContain('<system_context>')
    expect(firstText).toContain('</system_context>')
    expect(firstText).toContain('测试书')
    expect(firstText).toContain('<user_message>')
    expect(firstText).toContain('第一问')
    expect(firstText.indexOf('<system_context>')).toBeLessThan(firstText.indexOf('第一问'))
    // 第二轮能看到第一轮的历史（由 harness 从会话条目恢复），存档里仍带着当时的界面状态。
    expect(conversationMessages(captured[1]).length).toBeGreaterThan(conversationMessages(captured[0]).length)
    const historyText = textOf(conversationMessages(captured[1])[0].content)
    expect(historyText).toContain('<system_context>')
    expect(historyText).toContain('测试书')
    // 侧栏展示时只还原作者原文，不显示应用附加的上下文块。
    expect(extractAuthorMessageText(historyText)).toBe('第一问')
  })

  it('mounts the Pi harness execution tools only when an environment is given', async () => {
    const toolsOf = (context: TranscriptContext | undefined) => context?.messages
      .flatMap(message => message.role === 'system' ? (message.toolsAdded ?? []) : [])
      .map(tool => tool.name) ?? []
    const withoutEnv = await buildSession({ tools: [] })
    await withoutEnv.session.prompt('你好')
    await withoutEnv.session.close()
    const firstContext = capturedContexts.at(-1)
    expect(toolsOf(firstContext)).not.toContain('bash')

    const withEnv = await buildSession({ tools: [], withExecutionEnv: true })
    await withEnv.session.prompt('你好')
    await withEnv.session.close()
    const secondContext = capturedContexts.at(-1)
    const names = toolsOf(secondContext)
    expect(names).toContain('read')
    expect(names).toContain('write')
    expect(names).toContain('edit')
    expect(names).toContain('bash')
  })

  it('confirms harness write tools like the domain write tools', async () => {
    const { session, events } = await buildSession({
      tools: [],
      withExecutionEnv: true,
      confirmationToolNames: new Set(['bash']),
      decision: () => false,
      responses: [
        fauxAssistantMessage([fauxToolCall('bash', { command: 'echo hi' })]),
        fauxAssistantMessage('好，不跑了。'),
      ],
    })

    await session.prompt('帮我看看目录')
    await session.close()

    const confirm = events.find((e) => e.type === 'tool_call_confirm')
    expect(confirm).toBeDefined()
    if (confirm?.type === 'tool_call_confirm') expect(confirm.call.toolName).toBe('bash')
    const complete = events.find((e) => e.type === 'tool_call_complete')
    expect(complete?.type === 'tool_call_complete' && complete.call.status).toBe('failed')
  })

  it('keeps the harness execution tools after a per-turn domain tool refresh', async () => {
    // 管理器每轮都会用领域工具重设一次工具表；执行工具必须在重设后仍然在列，
    // 否则 harness 的 `activeToolNames ⊆ tools` 校验会让整轮以
    // "One or more configured tools are unavailable in this process" 告终。
    const { session, events } = await buildSession({
      tools: [addTool] as never,
      withExecutionEnv: true,
      responses: [fauxAssistantMessage('你好')],
    })

    await session.setTools([addTool] as never)
    await session.prompt('你好')
    await session.close()

    expect(events.some(event => event.type === 'error')).toBe(false)
    expect(events.some(event => event.type === 'done')).toBe(true)
  })

  it('persists the requested thinking level in the session configuration snapshot', async () => {
    // 用户在输入框选的思考等级要真的落到 Agent 上，并写入会话配置快照。
    const { session, harnessSession, events } = await buildSession({
      thinkingLevel: 'medium',
      applySamplingThinking: false,
      responses: [fauxAssistantMessage('你好')],
    })

    await session.prompt('你好')
    const stored = await harnessSession.getValue(VELA_SESSION_CONFIG, BACKGROUND_CONTEXT)
    await session.close()

    expect((stored?.value as { thinkingLevel?: string } | undefined)?.thinkingLevel).toBe('medium')
    expect(events.some(event => event.type === 'error')).toBe(false)
  })

  it('ignores a stale persisted lane configuration and runs with the current model and tools', async () => {
    // 上一次运行的存档可能钉着已经删掉的模型（或一份过期的工具名单），
    // 新 Agent 运行时始终使用当前进程的模型与工具表，不读取旧 lane 配置做校验。
    const repo = new MemorySessionRepo()
    const staleSession = await repo.create({ id: 'conv-stale' }, BACKGROUND_CONTEXT)
    await staleSession.setValue(VELA_SESSION_CONFIG, {
      modelId: 'removed-model',
      modelName: 'removed-model',
      thinkingLevel: 'off',
      assistantType: 'general',
    }, BACKGROUND_CONTEXT)

    const { session, events } = await buildSession({
      tools: [addTool] as never,
      withExecutionEnv: true,
      harnessSession: staleSession,
      responses: [fauxAssistantMessage('你好')],
    })

    await session.prompt('你好')
    await session.close()

    expect(events.some(event => event.type === 'error')).toBe(false)
    expect(events.some(event => event.type === 'done')).toBe(true)
  })

  it('terminates the turn when an app-owned write tool leaves an unknown commit state', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'vela-unknown-commit-'))
    try {
      const env = new ConfinedExecutionEnv(new LocalExecutionEnv({ cwd: root }), [root], {
        writeTextAtomically: async () => {
          throw Object.assign(new Error('安全助手崩了'), { commitState: 'unknown' })
        },
      })
      const { session, events } = await buildSession({
        tools: [],
        executionEnv: env,
        confirmationToolNames: new Set(['write']),
        responses: [
          fauxAssistantMessage([fauxToolCall('write', { path: 'note.md', content: '正文' })]),
          fauxAssistantMessage('第二回合不该被请求'),
        ],
      })

      await session.prompt('写个文件')
      await session.close()

      const complete = events.find((e) => e.type === 'tool_call_complete')
      expect(complete?.type === 'tool_call_complete' && complete.call.status).toBe('failed')
      if (complete?.type === 'tool_call_complete') {
        expect(complete.call.error).toContain('提交态未知')
        expect(complete.call.result).toEqual({ commitState: 'unknown' })
      }
      // 终止本轮：模型没有机会自动重写一遍。
      expect(capturedContexts).toHaveLength(1)
    } finally {
      fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 })
    }
  })

  it('bypasses confirmation for creative tools in writing mode while keeping confirmation in plan mode', async () => {
    // 1. 计划模式下：要求确认
    const planRun = await buildSession({
      tools: [addTool] as never,
      confirmationToolNames: new Set(['add_numbers']),
      decision: () => true,
      responses: [
        fauxAssistantMessage([fauxToolCall('add_numbers', { a: 1, b: 2 })]),
        fauxAssistantMessage('计算完成'),
      ],
    })
    planRun.session.setExecutionMode('plan')
    await planRun.session.prompt('加一下')
    await planRun.session.close()

    expect(planRun.events.some(e => e.type === 'tool_call_confirm')).toBe(true)

    // 2. 写作模式下：自动放行创作工具，无需确认
    const writingRun = await buildSession({
      tools: [addTool] as never,
      confirmationToolNames: new Set(['add_numbers']),
      responses: [
        fauxAssistantMessage([fauxToolCall('add_numbers', { a: 1, b: 2 })]),
        fauxAssistantMessage('计算完成'),
      ],
    })
    writingRun.session.setExecutionMode('writing')
    await writingRun.session.prompt('加一下')
    await writingRun.session.close()

    expect(writingRun.events.some(e => e.type === 'tool_call_confirm')).toBe(false)
    expect(writingRun.events.some(e => e.type === 'tool_call_complete')).toBe(true)
  })

  it('keeps confirmation for bash even in writing mode', async () => {
    const bashRun = await buildSession({
      tools: [],
      withExecutionEnv: true,
      confirmationToolNames: new Set(['bash']),
      decision: () => true,
      responses: [
        fauxAssistantMessage([fauxToolCall('bash', { command: 'echo 42' })]),
        fauxAssistantMessage('执行完毕'),
      ],
    })
    bashRun.session.setExecutionMode('writing')
    await bashRun.session.prompt('跑命令')
    await bashRun.session.close()

    expect(bashRun.events.some(e => e.type === 'tool_call_confirm')).toBe(true)
  })

  it('keeps confirmation for manage_mcp writes even in writing mode, but bypasses for reads', async () => {
    const McpManageSchema = Type.Object({ action: Type.Optional(Type.String()) })
    const manageMcpTool: AgentTool<typeof McpManageSchema, unknown> = {
      name: 'manage_mcp',
      label: 'Manage MCP',
      description: 'Manage MCP servers.',
      parameters: McpManageSchema,
      execute: async () => ({ content: [{ type: 'text', text: 'ok' }], details: {} }),
    }

    // 1. 写作模式下：增删改仍必须确认
    const addRun = await buildSession({
      tools: [manageMcpTool] as never,
      confirmationToolNames: new Set(['manage_mcp']),
      decision: () => true,
      responses: [
        fauxAssistantMessage([fauxToolCall('manage_mcp', { action: 'add', server_id: 's' })]),
        fauxAssistantMessage('已添加'),
      ],
    })
    addRun.session.setExecutionMode('writing')
    await addRun.session.prompt('添加一个 MCP 服务器')
    await addRun.session.close()

    expect(addRun.events.some(e => e.type === 'tool_call_confirm')).toBe(true)

    // 2. 任意模式下：查看自动放行
    const listRun = await buildSession({
      tools: [manageMcpTool] as never,
      confirmationToolNames: new Set(['manage_mcp']),
      responses: [
        fauxAssistantMessage([fauxToolCall('manage_mcp', { action: 'list' })]),
        fauxAssistantMessage('列表如下'),
      ],
    })
    listRun.session.setExecutionMode('writing')
    await listRun.session.prompt('列出 MCP 服务器')
    await listRun.session.close()

    expect(listRun.events.some(e => e.type === 'tool_call_confirm')).toBe(false)
    expect(listRun.events.some(e => e.type === 'tool_call_complete')).toBe(true)

    // 3. 连接/断开只影响运行时连接，不写配置：同样自动放行
    const disconnectRun = await buildSession({
      tools: [manageMcpTool] as never,
      confirmationToolNames: new Set(['manage_mcp']),
      responses: [
        fauxAssistantMessage([fauxToolCall('manage_mcp', { action: 'disconnect', server_id: 's' })]),
        fauxAssistantMessage('已断开'),
      ],
    })
    disconnectRun.session.setExecutionMode('writing')
    await disconnectRun.session.prompt('断开 MCP 服务器')
    await disconnectRun.session.close()

    expect(disconnectRun.events.some(e => e.type === 'tool_call_confirm')).toBe(false)
    expect(disconnectRun.events.some(e => e.type === 'tool_call_complete')).toBe(true)
  })

  it('respects isWriteOperation: requires confirmation for novel_config old_text in plan mode, and bypasses for read', async () => {
    const NovelConfigSchema = Type.Object({
      action: Type.Optional(Type.String()),
      field: Type.Optional(Type.String()),
      old_text: Type.Optional(Type.String()),
      new_text: Type.Optional(Type.String()),
    })
    const mockNovelConfigTool = {
      name: 'novel_config',
      label: 'Novel Config',
      description: 'Novel config.',
      parameters: NovelConfigSchema,
      isWriteOperation: (params: Record<string, unknown>) => Boolean(params.old_text && params.new_text),
      execute: async () => ({ content: [{ type: 'text' as const, text: 'ok' }], details: {} }),
    }

    // 1. 省略 action 但传了 old_text / new_text 时判定为写，计划模式必须触发确认
    const writeRun = await buildSession({
      tools: [mockNovelConfigTool] as never,
      confirmationToolNames: new Set(['novel_config']),
      decision: () => true,
      responses: [
        fauxAssistantMessage([fauxToolCall('novel_config', { field: 'coreOutline', old_text: '旧设定', new_text: '新设定' })]),
        fauxAssistantMessage('替换完成'),
      ],
    })
    writeRun.session.setExecutionMode('plan')
    await writeRun.session.prompt('修改设定')
    await writeRun.session.close()

    expect(writeRun.events.some(e => e.type === 'tool_call_confirm')).toBe(true)

    // 2. 纯读取时自声明为非写操作，计划模式自动放行
    const readRun = await buildSession({
      tools: [mockNovelConfigTool] as never,
      confirmationToolNames: new Set(['novel_config']),
      responses: [
        fauxAssistantMessage([fauxToolCall('novel_config', { field: 'coreOutline' })]),
        fauxAssistantMessage('核心大纲内容'),
      ],
    })
    readRun.session.setExecutionMode('plan')
    await readRun.session.prompt('查看设定')
    await readRun.session.close()

    expect(readRun.events.some(e => e.type === 'tool_call_confirm')).toBe(false)
    expect(readRun.events.some(e => e.type === 'tool_call_complete')).toBe(true)
  })

  it('compacts old context into a summary when the context window threshold is reached', async () => {
    const { session, events } = await buildSession({
      contextWindow: 100,
      compactionSettings: { enabled: true, reserveTokens: 10, keepRecentTokens: 20 },
      responses: [
        fauxAssistantMessage('第一轮回答'.repeat(20)),
        fauxAssistantMessage('第二轮回答'.repeat(20)),
        fauxAssistantMessage('SUMMARY: earlier rounds'),
        fauxAssistantMessage('第三轮回答'),
      ],
    })

    await session.prompt('第一问'.repeat(20))
    await session.prompt('第二问'.repeat(20))
    await session.prompt('第三问'.repeat(20))
    await session.close()

    // 第 3 次请求前发生压缩：摘要请求 + 正常请求共 4 次模型调用。
    expect(capturedContexts).toHaveLength(4)
    const summaryRequest = capturedContexts[2]
    expect(summaryRequest.messages.some(message => (
      message.role === 'user' && JSON.stringify(message.content).includes('第一轮回答')
    ))).toBe(true)
    const thirdRequest = capturedContexts[3]
    const system = thirdRequest.messages.find(message => message.role === 'system')
    expect(JSON.stringify(system?.content)).toContain('SUMMARY: earlier rounds')
    expect(thirdRequest.messages.some(message => (
      message.role === 'user' && JSON.stringify(message.content).includes('第一问')
    ))).toBe(false)
    expect(events.some(event => event.type === 'error')).toBe(false)
  })
})
