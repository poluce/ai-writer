import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { afterEach, describe, expect, it, vi } from 'vitest'

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context'
import type { AgentTool } from '@earendil-works/pi-agent-core'
import { createModels, type TranscriptContext } from '@earendil-works/pi-ai'
import { Harness, ROOT_CONVERSATION_ID, createRegistry } from '@earendil-works/pi-durable'
import { openNodeJsonlStorage } from '@earendil-works/pi-durable/storage/jsonl/node'
import { Type } from 'typebox'
import {
  fauxAssistantMessage,
  fauxProvider,
  fauxToolCall,
  type FauxResponseStep,
} from '@earendil-works/pi-ai/providers/faux'

import { fauxChatModel } from './faux-model'

import { AgentSession, VELA_SESSION_CONFIG } from '../../../../../electron/pi/agent-session'
import type { DurableConversationSession } from '../../../../../electron/pi/agent-conversation-store'
import { LLMHistoryRepository } from '../../../../../electron/repositories/llm-repository'
import { extractAuthorMessageText } from '../../../../../electron/pi/agent-l1-context'
import { ConfinedExecutionEnv } from '../../../../../electron/pi/confined-execution-env'
import { LocalExecutionEnv } from '../../../../../electron/pi/local-execution-env'
import { BACKGROUND_CONTEXT as VELA_CONTEXT } from '../../../../../electron/pi/runtime-context'
import type { ExecutionEnv } from '../../../../../electron/pi/execution-env'
import type { PiAgentEvent } from '../../../../../electron/pi/agent-session'
import { closeProjectDatabase, initProjectDatabase } from '../../../../../electron/database'
import { ProjectCoreRepository } from '../../../../../electron/repositories/project-core-repository'
import { UpdateLedgerRepository } from '../../../../../electron/repositories/update-ledger-repository'
import { TOOL_RESULT_MAX_LINES } from '../../../../../electron/pi/tool-result'

const capturedContexts: TranscriptContext[] = []
const roots: string[] = []

afterEach(() => {
  for (const root of roots.splice(0)) {
    try {
      fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 })
    } catch {
      // best-effort cleanup
    }
  }
})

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

/** Minimal DurableConversationSession backed by a temp pi-durable JSONL storage dir. */
function fakeSession(storageDir: string, id = 'conv-1'): DurableConversationSession {
  const values = new Map<string, unknown>()
  return {
    id,
    metadata: { id, createdAt: Date.now(), cwd: os.tmpdir() } as const,
    storageDir,
    getName: async () => undefined,
    setName: async () => {},
    getValue: async (name: { namespace: string; key: string }) => {
      const key = `${name.namespace}/${name.key}`
      return values.has(key) ? { value: values.get(key) } : undefined
    },
    setValue: async (name: { namespace: string; key: string }, value: unknown) => {
      values.set(`${name.namespace}/${name.key}`, value)
    },
    close: async () => {},
  } as unknown as DurableConversationSession
}

interface HarnessHandle {
  session: AgentSession
  events: PiAgentEvent[]
  directory: string
  durableSession: ReturnType<typeof fakeSession>
}

async function buildSession(options: {
  decision?: (callId: string) => boolean
  tools?: AgentTool<never, unknown>[]
  confirmationToolNames?: ReadonlySet<string>
  systemPrompt?: string
  responses?: FauxResponseStep[]
  compactionSettings?: { enabled: boolean; reserveTokens: number; keepRecentTokens: number }
  retrySettings?: { enabled?: boolean; maxRetries?: number; baseDelayMs?: number }
  contextWindow?: number
  withExecutionEnv?: boolean
  executionEnv?: ExecutionEnv
  thinkingLevel?: 'off' | 'low' | 'medium' | 'high'
  /** Pre-existing durable storage directory (for reopen tests). */
  directory?: string
} = {}): Promise<HarnessHandle> {
  const directory = options.directory ?? fs.mkdtempSync(path.join(os.tmpdir(), 'vela-durable-session-'))
  if (!options.directory) roots.push(directory)
  const faux = fauxProvider()
  const models = createModels()
  models.setProvider(faux.provider)
  const model = fauxChatModel(faux)
  if (options.contextWindow !== undefined) model.contextWindow = options.contextWindow
  capturedContexts.length = 0

  const scripted = options.responses ?? [
    fauxAssistantMessage([fauxToolCall('add_numbers', { a: 12, b: 7 })], { stopReason: 'toolUse' }),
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

  const durableSession = fakeSession(directory)
  const events: PiAgentEvent[] = []
  const harness: HarnessHandle = {
    session: undefined as unknown as AgentSession,
    events,
    directory,
    durableSession,
  }
  harness.session = await AgentSession.create({
    models,
    model,
    modelIdentity: { modelId: 'faux-model', modelName: 'faux-model' },
    systemPrompt: options.systemPrompt ?? 'You are a calculator.',
    tools: (options.tools ?? [addTool]) as never,
    ...(options.confirmationToolNames ? { confirmationToolNames: options.confirmationToolNames } : {}),
    ...(options.compactionSettings ? { compactionSettings: options.compactionSettings } : {}),
    ...(options.retrySettings ? { retrySettings: options.retrySettings } : {}),
    ...(options.thinkingLevel ? { thinkingLevel: options.thinkingLevel } : {}),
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
    session: durableSession as never,
    conversationId: 'conv-1',
  })
  return harness
}

/** Read the durable entries persisted to a temp JSONL storage dir. */
async function readDurableEntries(directory: string) {
  const storage = await openNodeJsonlStorage(directory, BACKGROUND_CONTEXT, { readOnly: true })
  const harness = await Harness.open(storage, {
    models: createModels(),
    registry: createRegistry(),
    readOnly: true,
  }, BACKGROUND_CONTEXT)
  try {
    const conversation = await harness.conversation(ROOT_CONVERSATION_ID, BACKGROUND_CONTEXT)
    if (!conversation) return []
    const page = await conversation.entries({ order: 'ascending' }, 500, undefined, BACKGROUND_CONTEXT)
    return page.items
  } finally {
    await harness.close(BACKGROUND_CONTEXT).catch(() => {})
  }
}

describe('AgentSession (pi-durable)', () => {
  it('emits the full event sequence and executes a confirmed tool', async () => {
    const { session, events } = await buildSession({
      confirmationToolNames: new Set(['add_numbers']),
    })

    await session.prompt('What is 12 + 7?')
    await session.close()

    const types = events.map((e) => e.type)
    expect(types).toContain('turn_start')
    expect(types).toContain('text_delta')
    expect(types).toContain('tool_call_start')
    expect(types).toContain('tool_call_confirm')
    expect(types).toContain('tool_call_complete')
    expect(types).toContain('done')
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
    expect(types.indexOf('tool_call_start')).toBeLessThan(types.indexOf('tool_call_confirm'))
    expect(types.indexOf('tool_call_confirm')).toBeLessThan(types.indexOf('tool_call_status'))
  })

  it('blocks a declined tool and reports it as failed', async () => {
    const { session, events } = await buildSession({
      confirmationToolNames: new Set(['add_numbers']),
      decision: () => false,
    })

    await session.prompt('What is 12 + 7?')
    await session.close()

    const status = events.find((e) => e.type === 'tool_call_status')
    expect(status?.type).toBe('tool_call_status')
    if (status?.type === 'tool_call_status') {
      expect(status.call.status).toBe('failed')
      expect(status.call.error).toContain('用户拒绝执行')
    }

    const complete = events.find((e) => e.type === 'tool_call_complete')
    expect(complete).toBeDefined()
    if (complete?.type === 'tool_call_complete') {
      expect(complete.call.status).toBe('failed')
      expect(complete.call.error).toContain('用户拒绝执行')
    }
  })

  it('persists every turn in the pi-durable conversation', async () => {
    const { session, directory } = await buildSession({
      tools: [],
      confirmationToolNames: new Set(),
      responses: [fauxAssistantMessage('你好呀')],
    })

    await session.prompt('你好')
    await session.close()

    const entries = await readDurableEntries(directory)
    const kinds = entries.map(entry => entry.kind)
    expect(kinds).toContain('pi.user')
    expect(kinds).toContain('pi.assistant')
    const assistantTexts = entries
      .filter(entry => entry.kind === 'pi.assistant')
      .map(entry => (entry.model?.[0] as { content?: Array<{ text?: string }> })?.content?.map(b => b.text).join('') ?? '')
    expect(assistantTexts.join('')).toContain('你好呀')
  })

  it('counts existing entries and seeds legacy text history only once', async () => {
    const { session, directory } = await buildSession({ tools: [], systemPrompt: 's' })

    expect(await session.transcriptLength()).toBe(0)
    await session.seedHistory([
      { role: 'user', content: '上一本的问题' },
      { role: 'assistant', content: '上一本的回答' },
    ])
    expect(await session.transcriptLength()).toBe(2)
    await session.close()
    // 重新打开同一个 durable 会话：历史仍在，seed 不会重复。
    const entries = await readDurableEntries(directory)
    expect(entries.filter(entry => entry.kind === 'pi.user' || entry.kind === 'pi.assistant')).toHaveLength(2)
  })

  it('从会话恢复上下文，并把预置的上下文快照嵌入当前用户消息', async () => {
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
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'vela-durable-l1-'))
    roots.push(directory)
    const events: PiAgentEvent[] = []
    const session = await AgentSession.create({
      models,
      model: fauxChatModel(faux),
      modelIdentity: { modelId: 'faux-model', modelName: 'faux-model' },
      systemPrompt: 'You are a calculator.',
      tools: [],
      language: 'zh-CN',
      emit: (event) => events.push(event),
      session: fakeSession(directory) as never,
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
      if (!system) return ''
      const sections = (system as { sections?: Record<string, string | null> }).sections
      return [
        textOf(system.content),
        ...Object.values(sections ?? {}).filter((part): part is string => typeof part === 'string'),
      ].join('\n')
    }
    expect(systemPromptOf(captured[0])).toContain('You are a calculator.')
    expect(systemPromptOf(captured[1])).toContain('You are a calculator.')
    const conversationMessages = (context: TranscriptContext) =>
      context.messages.filter(message => message.role !== 'system')
    const firstUser = conversationMessages(captured[0]).find(message => message.role === 'user')!
    const firstText = textOf(firstUser.content)
    expect(firstText).toContain('<system_context>')
    expect(firstText).toContain('测试书')
    expect(firstText).toContain('<user_message>')
    expect(firstText).toContain('第一问')
    expect(firstText.indexOf('<system_context>')).toBeLessThan(firstText.indexOf('第一问'))
    expect(conversationMessages(captured[1]).some(message => (
      message.role === 'user' && textOf(message.content).includes('第一问')
    ))).toBe(true)
    expect(extractAuthorMessageText(firstText)).toBe('第一问')
  })

  it('mounts the app-owned execution tools only when an environment is given', async () => {
    const toolsOf = (context: TranscriptContext | undefined) => context?.messages
      .flatMap(message => message.role === 'system' ? (message.toolsAdded ?? []) : [])
      .map(tool => tool.name) ?? []
    const withoutEnv = await buildSession({
      tools: [],
      confirmationToolNames: new Set(),
      responses: [fauxAssistantMessage('你好')],
    })
    await withoutEnv.session.prompt('你好')
    await withoutEnv.session.close()
    expect(toolsOf(capturedContexts.at(-1))).not.toContain('bash')

    const withEnv = await buildSession({
      tools: [],
      withExecutionEnv: true,
      confirmationToolNames: new Set(),
      responses: [fauxAssistantMessage('你好')],
    })
    await withEnv.session.prompt('你好')
    await withEnv.session.close()
    const names = toolsOf(capturedContexts.at(-1))
    expect(names).toContain('read')
    expect(names).toContain('write')
    expect(names).toContain('edit')
    expect(names).toContain('bash')
  })

  it('confirms execution write tools like domain write tools', async () => {
    const { session, events } = await buildSession({
      tools: [],
      withExecutionEnv: true,
      confirmationToolNames: new Set(['bash']),
      decision: () => false,
      responses: [
        fauxAssistantMessage([fauxToolCall('bash', { command: 'echo hi' })], { stopReason: 'toolUse' }),
        fauxAssistantMessage('已取消'),
      ],
    })
    await session.prompt('跑命令')
    await session.close()
    const confirm = events.find(event => event.type === 'tool_call_confirm')
    expect(confirm).toBeDefined()
    if (confirm?.type === 'tool_call_confirm') expect(confirm.call.toolName).toBe('bash')
    const complete = events.find(event => event.type === 'tool_call_complete')
    expect(complete?.type === 'tool_call_complete' && complete.call.status).toBe('failed')
  })

  it('keeps execution tools after a per-turn domain tool refresh', async () => {
    const { session, events } = await buildSession({
      tools: [],
      withExecutionEnv: true,
      confirmationToolNames: new Set(),
      responses: [fauxAssistantMessage('完成')],
    })
    await session.setTools([addTool] as never)
    await session.prompt('你好')
    await session.close()
    expect(events.some(event => event.type === 'error')).toBe(false)
    expect(events.some(event => event.type === 'done')).toBe(true)
    const names = capturedContexts.at(-1)?.messages
      .flatMap(message => message.role === 'system' ? (message.toolsAdded ?? []) : [])
      .map(tool => tool.name) ?? []
    expect(names).toContain('add_numbers')
    expect(names).toContain('bash')
  })

  it('persists the requested thinking level in the session configuration snapshot', async () => {
    const { session, durableSession, events } = await buildSession({
      thinkingLevel: 'medium',
      responses: [fauxAssistantMessage('你好')],
      tools: [],
      confirmationToolNames: new Set(),
    })
    await session.prompt('你好')
    const stored = await durableSession.getValue(VELA_SESSION_CONFIG, VELA_CONTEXT)
    await session.close()
    expect((stored?.value as { thinkingLevel?: string } | undefined)?.thinkingLevel).toBe('medium')
    expect(events.some(event => event.type === 'error')).toBe(false)
  })

  it('ignores a stale persisted lane configuration and runs with the current model and tools', async () => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'vela-durable-stale-'))
    roots.push(directory)
    const sessionObject = fakeSession(directory, 'conv-stale')
    await sessionObject.setValue(VELA_SESSION_CONFIG, {
      modelId: 'removed-model',
      modelName: 'removed-model',
      thinkingLevel: 'off',
      assistantType: 'general',
    })
    const faux = fauxProvider()
    const models = createModels()
    models.setProvider(faux.provider)
    const model = fauxChatModel(faux)
    faux.setResponses([fauxAssistantMessage('你好')])
    const events: PiAgentEvent[] = []
    const session = await AgentSession.create({
      models,
      model,
      modelIdentity: { modelId: 'faux-model', modelName: 'faux-model' },
      systemPrompt: 'sys',
      tools: [addTool] as never,
      language: 'zh-CN',
      emit: event => events.push(event),
      session: sessionObject as never,
      conversationId: 'conv-stale',
    })
    await session.setTools([addTool] as never)
    await session.prompt('你好')
    await session.close()
    expect(events.some(event => event.type === 'error')).toBe(false)
    expect(events.some(event => event.type === 'done')).toBe(true)
  })

  it('terminates the turn when an app-owned write tool leaves an unknown commit state', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'vela-unknown-commit-'))
    roots.push(root)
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
          fauxAssistantMessage([fauxToolCall('write', { path: 'note.md', content: '正文' })], { stopReason: 'toolUse' }),
          fauxAssistantMessage('第二回合不该被请求'),
        ],
      })
      await session.prompt('写文件')
      await session.close()
      const complete = events.find((e) => e.type === 'tool_call_complete')
      expect(complete?.type === 'tool_call_complete' && complete.call.status).toBe('failed')
      if (complete?.type === 'tool_call_complete') {
        expect(complete.call.error).toContain('提交态未知')
        expect(complete.call.result).toMatchObject({ commitState: 'unknown' })
      }
      expect(capturedContexts).toHaveLength(1)
    } finally {
      // roots cleanup in afterEach
    }
  })

  it('bypasses confirmation for creative tools in writing mode while keeping confirmation in plan mode', async () => {
    const planRun = await buildSession({
      tools: [addTool] as never,
      confirmationToolNames: new Set(['add_numbers']),
      decision: () => true,
    })
    planRun.session.setExecutionMode('plan')
    await planRun.session.prompt('加一下')
    await planRun.session.close()
    expect(planRun.events.some(event => event.type === 'tool_call_confirm')).toBe(true)

    const writingRun = await buildSession({
      tools: [addTool] as never,
      confirmationToolNames: new Set(['add_numbers']),
      responses: [
        fauxAssistantMessage([fauxToolCall('add_numbers', { a: 1, b: 2 })], { stopReason: 'toolUse' }),
        fauxAssistantMessage('计算完成'),
      ],
    })
    writingRun.session.setExecutionMode('writing')
    await writingRun.session.prompt('加一下')
    await writingRun.session.close()
    expect(writingRun.events.some(event => event.type === 'tool_call_confirm')).toBe(false)
    expect(writingRun.events.some(event => event.type === 'tool_call_complete')).toBe(true)
  })

  it('keeps confirmation for bash even in writing mode', async () => {
    const bashRun = await buildSession({
      tools: [],
      withExecutionEnv: true,
      confirmationToolNames: new Set(['bash']),
      decision: () => true,
      responses: [
        fauxAssistantMessage([fauxToolCall('bash', { command: 'echo 42' })], { stopReason: 'toolUse' }),
        fauxAssistantMessage('执行完毕'),
      ],
    })
    bashRun.session.setExecutionMode('writing')
    await bashRun.session.prompt('跑命令')
    await bashRun.session.close()
    expect(bashRun.events.some(event => event.type === 'tool_call_confirm')).toBe(true)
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
    const addRun = await buildSession({
      tools: [manageMcpTool] as never,
      confirmationToolNames: new Set(['manage_mcp']),
      decision: () => true,
      responses: [
        fauxAssistantMessage([fauxToolCall('manage_mcp', { action: 'add', server_id: 's' })], { stopReason: 'toolUse' }),
        fauxAssistantMessage('已添加'),
      ],
    })
    addRun.session.setExecutionMode('writing')
    await addRun.session.prompt('添加一个 MCP 服务器')
    await addRun.session.close()
    expect(addRun.events.some(event => event.type === 'tool_call_confirm')).toBe(true)

    const listRun = await buildSession({
      tools: [manageMcpTool] as never,
      confirmationToolNames: new Set(['manage_mcp']),
      responses: [
        fauxAssistantMessage([fauxToolCall('manage_mcp', { action: 'list' })], { stopReason: 'toolUse' }),
        fauxAssistantMessage('列表如下'),
      ],
    })
    listRun.session.setExecutionMode('writing')
    await listRun.session.prompt('列出 MCP 服务器')
    await listRun.session.close()
    expect(listRun.events.some(event => event.type === 'tool_call_confirm')).toBe(false)
    expect(listRun.events.some(event => event.type === 'tool_call_complete')).toBe(true)
  })

  it('keeps confirmation for assistant model changes even in writing mode, but bypasses listing', async () => {
    const ModelSchema = Type.Object({
      action: Type.Optional(Type.String()),
      assistant: Type.Optional(Type.String()),
      model_id: Type.Optional(Type.String()),
    })
    const manageModelsTool: AgentTool<typeof ModelSchema, unknown> = {
      name: 'manage_assistant_models',
      label: 'Manage Assistant Models',
      description: 'Manage assistant models.',
      parameters: ModelSchema,
      execute: async () => ({ content: [{ type: 'text', text: 'ok' }], details: {} }),
    }
    const setRun = await buildSession({
      tools: [manageModelsTool] as never,
      confirmationToolNames: new Set(['manage_assistant_models']),
      decision: () => true,
      responses: [
        fauxAssistantMessage([fauxToolCall('manage_assistant_models', { action: 'set', assistant: 'writer', model_id: 'deepseek-fast' })], { stopReason: 'toolUse' }),
        fauxAssistantMessage('已更换'),
      ],
    })
    setRun.session.setExecutionMode('writing')
    await setRun.session.prompt('给写作助手换模型')
    await setRun.session.close()
    expect(setRun.events.some(event => event.type === 'tool_call_confirm')).toBe(true)

    const listRun = await buildSession({
      tools: [manageModelsTool] as never,
      confirmationToolNames: new Set(['manage_assistant_models']),
      responses: [
        fauxAssistantMessage([fauxToolCall('manage_assistant_models', { action: 'list' })], { stopReason: 'toolUse' }),
        fauxAssistantMessage('列表如下'),
      ],
    })
    listRun.session.setExecutionMode('writing')
    await listRun.session.prompt('列出助手模型')
    await listRun.session.close()
    expect(listRun.events.some(event => event.type === 'tool_call_confirm')).toBe(false)
    expect(listRun.events.some(event => event.type === 'tool_call_complete')).toBe(true)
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
    const writeRun = await buildSession({
      tools: [mockNovelConfigTool] as never,
      confirmationToolNames: new Set(['novel_config']),
      decision: () => true,
      responses: [
        fauxAssistantMessage([fauxToolCall('novel_config', { field: 'coreOutline', old_text: '旧设定', new_text: '新设定' })], { stopReason: 'toolUse' }),
        fauxAssistantMessage('替换完成'),
      ],
    })
    writeRun.session.setExecutionMode('plan')
    await writeRun.session.prompt('修改设定')
    await writeRun.session.close()
    expect(writeRun.events.some(event => event.type === 'tool_call_confirm')).toBe(true)

    const readRun = await buildSession({
      tools: [mockNovelConfigTool] as never,
      confirmationToolNames: new Set(['novel_config']),
      responses: [
        fauxAssistantMessage([fauxToolCall('novel_config', { field: 'coreOutline' })], { stopReason: 'toolUse' }),
        fauxAssistantMessage('核心大纲内容'),
      ],
    })
    readRun.session.setExecutionMode('plan')
    await readRun.session.prompt('查看设定')
    await readRun.session.close()
    expect(readRun.events.some(event => event.type === 'tool_call_confirm')).toBe(false)
    expect(readRun.events.some(event => event.type === 'tool_call_complete')).toBe(true)
  })

  it('aborts a running conversation and reports it as stopped', async () => {
    capturedContexts.length = 0
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'vela-durable-abort-'))
    roots.push(directory)
    const faux = fauxProvider()
    const models = createModels()
    models.setProvider(faux.provider)
    const model = fauxChatModel(faux)
    faux.setResponses([
      fauxAssistantMessage([fauxToolCall('add_numbers', { a: 1, b: 2 })], { stopReason: 'toolUse' }),
      fauxAssistantMessage('不应到达'),
    ])
    const events: PiAgentEvent[] = []
    let confirmationSeen = false
    let resolveSeen: (() => void) | null = null
    const seen = new Promise<void>((resolve) => { resolveSeen = resolve })
    const session = await AgentSession.create({
      models,
      model,
      modelIdentity: { modelId: 'faux-model', modelName: 'faux-model' },
      systemPrompt: 'sys',
      tools: [addTool] as never,
      confirmationToolNames: new Set(['add_numbers']),
      language: 'zh-CN',
      emit: (event) => {
        events.push(event)
        if (event.type === 'tool_call_confirm') {
          confirmationSeen = true
          resolveSeen?.()
        }
      },
      session: fakeSession(directory) as never,
      conversationId: 'conv-1',
    })
    const pending = session.prompt('长任务')
    await seen
    expect(confirmationSeen).toBe(true)
    session.abort()
    await pending
    await session.close()
    expect(events.some(event => event.type === 'error')).toBe(true)
    expect(faux.getPendingResponseCount()).toBe(1)
  }, 20000)

  it('工具等待确认时插入引导，不会中止当前工具调用', async () => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'vela-durable-steer-'))
    roots.push(directory)
    const faux = fauxProvider()
    const models = createModels()
    models.setProvider(faux.provider)
    const model = fauxChatModel(faux)
    faux.setResponses([
      fauxAssistantMessage([fauxToolCall('add_numbers', { a: 1, b: 2 })], { stopReason: 'toolUse' }),
      fauxAssistantMessage('已按引导继续。'),
    ])
    const events: PiAgentEvent[] = []
    let resolveSeen: (() => void) | null = null
    const seen = new Promise<void>((resolve) => { resolveSeen = resolve })
    let confirmId = ''
    const session = await AgentSession.create({
      models,
      model,
      modelIdentity: { modelId: 'faux-model', modelName: 'faux-model' },
      systemPrompt: 'sys',
      tools: [addTool] as never,
      confirmationToolNames: new Set(['add_numbers']),
      language: 'zh-CN',
      emit: (event) => {
        events.push(event)
        if (event.type === 'tool_call_confirm') {
          confirmId = event.call.id
          resolveSeen?.()
        }
      },
      session: fakeSession(directory) as never,
      conversationId: 'conv-steer',
    })
    const pending = session.prompt('先算一下')
    await seen
    await session.steer('算完后告诉我结果就行')
    session.confirm(confirmId, true)
    await pending
    await session.close()
    expect(events.some(event => event.type === 'error')).toBe(false)
    expect(events.some(event => event.type === 'tool_call_complete')).toBe(true)
    expect(events.some(event => event.type === 'done')).toBe(true)
    const entries = await readDurableEntries(directory)
    expect(JSON.stringify(entries)).toContain('算完后告诉我结果就行')
  }, 20000)

  it('records one successful llm_calls row per model turn with its usage', async () => {
    const logCall = vi.spyOn(LLMHistoryRepository, 'logCall').mockImplementation(() => {})
    try {
      const { session, events } = await buildSession({
        confirmationToolNames: new Set(['add_numbers']),
      })
      await session.prompt('What is 12 + 7?')
      await session.close()
      expect(events.some(event => event.type === 'done')).toBe(true)
      expect(logCall).toHaveBeenCalledTimes(2)
      for (const call of logCall.mock.calls) {
        expect(call[0]).toMatchObject({
          purpose: 'agent',
          success: true,
          modelId: 'faux-model',
          modelName: 'faux-model',
        })
        expect(call[0].totalTokens).toBeGreaterThanOrEqual(0)
        expect(call[0].durationMs).toBeGreaterThanOrEqual(0)
      }
    } finally {
      logCall.mockRestore()
    }
  })

  it('surfaces a provider failure once and records it as a failed llm_calls row', async () => {
    const logCall = vi.spyOn(LLMHistoryRepository, 'logCall').mockImplementation(() => {})
    try {
      const { session, events } = await buildSession({
        tools: [],
        confirmationToolNames: new Set(),
        retrySettings: { enabled: false },
        responses: [
          fauxAssistantMessage('', { stopReason: 'error', errorMessage: 'provider exploded' }),
        ],
      })
      await session.prompt('会失败的请求')
      expect(session.getLastRunFailure()).toContain('provider exploded')
      await session.close()
      const errorEvent = events.find(event => event.type === 'error')
      expect(errorEvent?.type).toBe('error')
      if (errorEvent?.type === 'error') {
        expect(errorEvent.message).toContain('provider exploded')
      }
      expect(events.some(event => event.type === 'done')).toBe(false)
      expect(logCall).toHaveBeenCalledTimes(1)
      expect(logCall.mock.calls[0][0]).toMatchObject({
        purpose: 'agent',
        success: false,
      })
      expect(String(logCall.mock.calls[0][0].errorMessage)).toContain('provider exploded')
    } finally {
      logCall.mockRestore()
    }
  }, 20000)

  it('compacts old context through pi-durable and accounts for the summarization request', async () => {
    const logCall = vi.spyOn(LLMHistoryRepository, 'logCall').mockImplementation(() => {})
    try {
      const { session, directory, events } = await buildSession({
        tools: [],
        confirmationToolNames: new Set(),
        contextWindow: 300,
        compactionSettings: { enabled: true, reserveTokens: 100, keepRecentTokens: 20 },
        responses: [
          fauxAssistantMessage('这是旧对话的压缩摘要。'),
          fauxAssistantMessage('基于摘要的回答。'),
        ],
      })
      await session.seedHistory([
        { role: 'user', content: '旧问题一：' + '甲'.repeat(300) },
        { role: 'assistant', content: '旧回答一：' + '乙'.repeat(300) },
        { role: 'user', content: '旧问题二：' + '丙'.repeat(300) },
        { role: 'assistant', content: '旧回答二：' + '丁'.repeat(300) },
      ])
      await session.prompt('现在的新问题')
      await session.close()

      expect(events.some(event => event.type === 'error')).toBe(false)
      expect(events.some(event => event.type === 'done')).toBe(true)
      const entries = await readDurableEntries(directory)
      expect(entries.some(entry => entry.kind === 'pi.compaction')).toBe(true)

      // 读取压缩后的生成请求上下文：系统摘要被带入，旧原文不再全部出现。
      const generationContext = capturedContexts.at(-1)
      expect(generationContext).toBeDefined()
      const messages = generationContext?.messages ?? []
      const flatten = (message: { content: unknown }): string =>
        typeof message.content === 'string'
          ? message.content
          : Array.isArray(message.content)
            ? message.content
              .map(part => (part && typeof part === 'object' && 'text' in part ? String((part as { text: unknown }).text) : ''))
              .join('')
            : ''
      const joined = messages.map(flatten).join('\n')
      expect(joined).toContain('这是旧对话的压缩摘要。')
      expect(joined).toContain('现在的新问题')
      expect(joined).not.toContain('旧问题一')

      // 两次成功请求：压缩摘要 + 最终生成回答。
      expect(logCall).toHaveBeenCalledTimes(2)
      for (const call of logCall.mock.calls) {
        expect(call[0]).toMatchObject({ purpose: 'agent', success: true })
      }
    } finally {
      logCall.mockRestore()
    }
  }, 30000)
})

describe('AgentSession project-information notices', () => {
  let projectRoot = ''

  afterEach(() => {
    closeProjectDatabase()
    if (projectRoot) fs.rmSync(projectRoot, { recursive: true, force: true })
    projectRoot = ''
  })

  function textOf(content: unknown): string {
    return typeof content === 'string'
      ? content
      : Array.isArray(content)
        ? content.map(part => (
          part && typeof part === 'object' && 'text' in part
            ? String((part as { text: unknown }).text)
            : ''
        )).join('')
        : ''
  }

  it('repeats the unread project-information sentence on every turn until the conversation reads it', async () => {
    projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'vela-session-unread-'))
    initProjectDatabase(projectRoot)
    ProjectCoreRepository.init('测试书')
    UpdateLedgerRepository.ensureInitialized()

    const { session } = await buildSession({
      tools: [],
      confirmationToolNames: new Set(),
      responses: [fauxAssistantMessage('收到'), fauxAssistantMessage('仍未读')],
    })
    await session.prompt('第一问')
    await session.prompt('第二问')
    await session.close()

    const firstUser = capturedContexts[0]?.messages.find(message => message.role === 'user')
    const secondUser = capturedContexts[1]?.messages.filter(message => message.role === 'user').at(-1)
    expect(textOf(firstUser?.content)).toContain('本会话尚未读取项目信息')
    expect(textOf(secondUser?.content)).toContain('本会话尚未读取项目信息')
  })

  it('treats a discarded conversation id as a new session after the cursor is deleted', async () => {
    projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'vela-session-clear-'))
    initProjectDatabase(projectRoot)
    ProjectCoreRepository.init('测试书')
    UpdateLedgerRepository.advanceConversationRead('conv-1', 'project_information')

    const first = await buildSession({
      tools: [],
      confirmationToolNames: new Set(),
      responses: [fauxAssistantMessage('已读')],
    })
    await first.session.prompt('先读过')
    await first.session.close()
    expect(textOf(capturedContexts[0]?.messages.find(message => message.role === 'user')?.content))
      .not.toContain('本会话尚未读取项目信息')

    UpdateLedgerRepository.deleteConversationCursor('conv-1')
    const second = await buildSession({
      tools: [],
      confirmationToolNames: new Set(),
      responses: [fauxAssistantMessage('清空后')],
    })
    await second.session.prompt('清空后再问')
    await second.session.close()
    expect(textOf(capturedContexts.at(-1)?.messages.find(message => message.role === 'user')?.content))
      .toContain('本会话尚未读取项目信息')
  })

  it('puts update notices in a system_context block at the start of the tool result after truncation, and does not add interface notices mid-turn', async () => {
    projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'vela-session-notice-'))
    initProjectDatabase(projectRoot)
    ProjectCoreRepository.init('测试书')
    UpdateLedgerRepository.ensureInitialized()
    UpdateLedgerRepository.advanceConversationRead('conv-1', 'project_information')

    const longTool = {
      name: 'long_read',
      label: 'Long Read',
      description: 'Return a long body.',
      parameters: Type.Object({}),
      execute: async () => {
        ProjectCoreRepository.update({ coreOutline: '回合中被改掉的大纲' })
        return {
          content: [{
            type: 'text',
            text: Array.from({ length: TOOL_RESULT_MAX_LINES + 20 }, (_, index) => `line ${index + 1}`).join('\n'),
          }],
          details: {},
        }
      },
    }

    const { session } = await buildSession({
      tools: [longTool] as never,
      confirmationToolNames: new Set(),
      responses: [
        fauxAssistantMessage([fauxToolCall('long_read', {})], { stopReason: 'toolUse' }),
        fauxAssistantMessage('看完了'),
      ],
    })
    session.setEditorSnapshot({
      tabs: [],
      project: { open: true, name: '测试书', path: projectRoot },
    })
    await session.prompt('读一下')
    session.setEditorSnapshot({
      tabs: [{ name: 'notes.md', type: 'project-file', active: true, unsaved: true }],
      project: { open: true, name: '测试书', path: projectRoot },
    })
    await session.close()

    const toolText = capturedContexts[1]?.messages
      .map(message => textOf((message as { content?: unknown }).content))
      .join('\n') ?? ''
    expect(toolText).toContain('<system_context>')
    expect(toolText).toContain('项目信息已更新到修订')
    expect(toolText).toContain('line 1')
    expect(toolText).not.toContain(`line ${TOOL_RESULT_MAX_LINES + 20}`)
    expect(toolText.indexOf('<system_context>')).toBeLessThan(toolText.indexOf('项目信息已更新到修订'))
    expect(toolText.indexOf('项目信息已更新到修订')).toBeLessThan(toolText.indexOf('line 1'))
    expect(toolText).not.toContain('未保存')
  })

  it('still puts a system_context block at the start of a tool result when nothing changed', async () => {
    projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'vela-session-notice-none-'))
    initProjectDatabase(projectRoot)
    ProjectCoreRepository.init('测试书')
    UpdateLedgerRepository.ensureInitialized()
    UpdateLedgerRepository.advanceConversationRead('conv-1', 'project_information')

    const readTool = {
      name: 'short_read',
      label: 'Short Read',
      description: 'Return a short body.',
      parameters: Type.Object({}),
      execute: async () => ({
        content: [{ type: 'text', text: '正文还在' }],
        details: {},
      }),
    }

    const { session } = await buildSession({
      tools: [readTool] as never,
      confirmationToolNames: new Set(),
      responses: [
        fauxAssistantMessage([fauxToolCall('short_read', {})], { stopReason: 'toolUse' }),
        fauxAssistantMessage('看完了'),
      ],
    })
    await session.prompt('读一下')
    await session.close()

    const toolText = capturedContexts[1]?.messages
      .map(message => textOf((message as { content?: unknown }).content))
      .join('\n') ?? ''
    expect(toolText).toContain('<system_context>\n无\n</system_context>')
    expect(toolText.indexOf('<system_context>')).toBeLessThan(toolText.indexOf('正文还在'))
    expect(toolText).not.toContain('项目信息已更新到修订')
  })

  it('puts an unread project update into the next user turn when the assistant is idle', async () => {
    projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'vela-session-idle-'))
    initProjectDatabase(projectRoot)
    ProjectCoreRepository.init('测试书')
    UpdateLedgerRepository.ensureInitialized()
    UpdateLedgerRepository.advanceConversationRead('conv-1', 'project_information')

    const { session } = await buildSession({
      tools: [],
      confirmationToolNames: new Set(),
      responses: [fauxAssistantMessage('先回答'), fauxAssistantMessage('看到更新')],
    })
    await session.prompt('第一问')
    ProjectCoreRepository.update({ coreOutline: '闲置期间改掉的大纲' })
    await session.prompt('第二问')
    await session.close()

    const secondUser = capturedContexts[1]?.messages.filter(message => message.role === 'user').at(-1)
    expect(textOf(secondUser?.content)).toContain('项目信息已更新到修订')
    expect(textOf(secondUser?.content)).toContain('read_project_information')
  })

  it('notifies a conversation of the same revision only once when two tools finish together', async () => {
    projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'vela-session-parallel-'))
    initProjectDatabase(projectRoot)
    ProjectCoreRepository.init('测试书')
    UpdateLedgerRepository.ensureInitialized()
    UpdateLedgerRepository.advanceConversationRead('conv-1', 'project_information')
    ProjectCoreRepository.update({ coreOutline: '并行读取前已更新' })

    const readTool = (name: string) => ({
      name,
      label: name,
      description: 'Return a short body.',
      parameters: Type.Object({}),
      execute: async () => ({
        content: [{ type: 'text', text: `${name} done` }],
        details: {},
      }),
    })

    const { session } = await buildSession({
      tools: [readTool('read_left'), readTool('read_right')] as never,
      confirmationToolNames: new Set(),
      responses: [
        fauxAssistantMessage([
          fauxToolCall('read_left', {}),
          fauxToolCall('read_right', {}),
        ], { stopReason: 'toolUse' }),
        fauxAssistantMessage('看完了'),
      ],
    })
    await session.prompt('同时读')
    await session.close()

    const toolText = capturedContexts[1]?.messages
      .map(message => textOf((message as { content?: unknown }).content))
      .join('\n') ?? ''
    expect(toolText.match(/项目信息已更新到修订/g)?.length).toBe(1)
  })

  it('omits the UI snapshot when interface state is off, but still sends unread project information and update notices', async () => {
    projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'vela-session-ui-off-'))
    initProjectDatabase(projectRoot)
    ProjectCoreRepository.init('测试书')
    UpdateLedgerRepository.ensureInitialized()
    UpdateLedgerRepository.saveWatchSettings({
      projectInformation: true,
      architecture: false,
      blueprint: false,
      characters: false,
      narrativeThreads: false,
      interfaceState: false,
      files: [],
    })

    const { session } = await buildSession({
      tools: [],
      confirmationToolNames: new Set(),
      responses: [fauxAssistantMessage('收到'), fauxAssistantMessage('看到更新')],
    })
    session.setEditorSnapshot({
      tabs: [{ name: 'secret-ui-tab.md', type: 'project-file', active: true, unsaved: true }],
      project: { open: true, name: '测试书', path: projectRoot },
      layout: {
        sidebarView: 'project',
        rightView: 'agent',
        bottomPanelOpen: false,
        bottomTab: 'output',
        settingsOpen: false,
        newProjectOpen: false,
      },
    })
    await session.prompt('第一问')
    ProjectCoreRepository.update({ coreOutline: '关掉界面状态后改掉的大纲' })
    await session.prompt('第二问')
    await session.close()

    const firstUser = capturedContexts[0]?.messages.find(message => message.role === 'user')
    const firstText = textOf(firstUser?.content)
    expect(firstText).toContain('第一问')
    expect(firstText).toContain('本会话尚未读取项目信息')
    expect(firstText).not.toContain('secret-ui-tab.md')
    expect(firstText).not.toContain('## 应用状态')
    expect(firstText).not.toContain('未保存')

    const secondUser = capturedContexts[1]?.messages.filter(message => message.role === 'user').at(-1)
    const secondText = textOf(secondUser?.content)
    expect(secondText).toContain('第二问')
    expect(secondText).toContain('项目信息已更新到修订')
    expect(secondText).toContain('read_project_information')
    expect(secondText).not.toContain('secret-ui-tab.md')
    expect(secondText).not.toContain('## 应用状态')
  })
})
