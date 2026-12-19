import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AgentTool } from '@earendil-works/pi-agent-core'
import { createModels, type TranscriptContext } from '@earendil-works/pi-ai'
import { Type } from 'typebox'
import {
  fauxAssistantMessage,
  fauxProvider,
  fauxToolCall,
} from '@earendil-works/pi-ai/providers/faux'

import { fauxChatModel } from './faux-model'

import { AgentConversationStore, SESSIONS_DIR } from '../../../../../electron/pi/agent-conversation-store'
import { AgentSession } from '../../../../../electron/pi/agent-session'
import { projectExecutionEnv } from '../../../../../electron/pi/execution-tools'
import { confirmationToolNames } from '../../../../../electron/pi/tool-builder'
import { createManageSkillsTool } from '../../../../../electron/pi/tools/manage-skills.tool.ts'
import { LLMHistoryRepository } from '../../../../../electron/repositories/llm-repository'
import type { PiAgentEvent } from '../../../../../electron/pi/agent-session'

const roots: string[] = []

afterEach(() => {
  for (const root of roots.splice(0)) {
    try {
      fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 })
    } catch {
      // best effort cleanup
    }
  }
})

function tempProject(): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'vela-durable-integration-'))
  roots.push(root)
  return root
}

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

async function createRealSession(options: {
  projectPath: string
  conversationId: string
  model: ReturnType<typeof fauxChatModel>
  models: ReturnType<typeof createModels>
  onEvent?: (event: PiAgentEvent) => void
}) {
  const store = AgentConversationStore.forProject(options.projectPath)
  const durable = await store.open(options.conversationId, { create: true })
  if (!durable) throw new Error('failed to open durable conversation')
  let session: AgentSession | null = null
  const events: PiAgentEvent[] = []
  session = await AgentSession.create({
    models: options.models,
    model: options.model,
    modelIdentity: { modelId: 'faux-model', modelName: 'faux-model' },
    systemPrompt: 'You are a calculator.',
    tools: [addTool] as never,
    confirmationToolNames: new Set(['add_numbers']),
    language: 'zh-CN',
    emit: (event) => {
      events.push(event)
      options.onEvent?.(event)
      if (event.type === 'tool_call_confirm') session?.confirm(event.call.id, true)
    },
    session: durable,
    conversationId: options.conversationId,
  })
  return { store, session, events, durable }
}

describe('durable store + AgentSession integration', () => {
  it('persists a real tool round into the durable store, hydrates it while open, and resumes it after reopen', async () => {
    const projectPath = tempProject()
    const logCall = vi.spyOn(LLMHistoryRepository, 'logCall').mockImplementation(() => {})
    try {
      const faux = fauxProvider()
      const models = createModels()
      models.setProvider(faux.provider)
      const model = fauxChatModel(faux)
      const contexts: TranscriptContext[] = []
      const responseQueue = [
        fauxAssistantMessage([fauxToolCall('add_numbers', { a: 12, b: 7 })], { stopReason: 'toolUse' }),
        fauxAssistantMessage('The sum is 19.'),
        fauxAssistantMessage('I remember the sum was 19.'),
      ]
      faux.setResponses(responseQueue.map(step => (context: TranscriptContext) => {
        contexts.push(context)
        return step
      }))

      const first = await createRealSession({ projectPath, conversationId: 'conv-integration', model, models })
      await first.session.prompt('What is 12 + 7?')
      expect(first.events.some(event => event.type === 'tool_call_confirm')).toBe(true)
      expect(first.events.some(event => event.type === 'tool_call_complete')).toBe(true)
      expect(first.events.some(event => event.type === 'done')).toBe(true)

      // The durable transcript is immediately readable through the store even before the session closes.
      const liveList = await first.store.listConversations()
      const live = liveList.find(conversation => conversation.id === 'conv-integration')
      expect(live).toBeDefined()
      expect(live?.title).toBe('What is 12 + 7?')
      expect(live?.messages.map(message => message.role)).toEqual(['user', 'assistant'])
      expect(live?.messages[0].content).toBe('What is 12 + 7?')
      expect(live?.messages[1].content).toBe('The sum is 19.')
      const liveToolCalls = live?.messages[1].toolCalls as Array<Record<string, unknown>> | undefined
      expect(liveToolCalls?.[0]).toMatchObject({
        toolName: 'add_numbers',
        status: 'completed',
        result: '19',
      })
      expect(live?.modelId).toBe('faux-model')

      // First answer was a real tool round, so two provider responses were recorded.
      expect(logCall).toHaveBeenCalledTimes(2)
      await first.session.close()
      first.store.forget('conv-integration')
      await first.store.close()

      // Reopen from disk and continue the same durable conversation.
      const second = await createRealSession({ projectPath, conversationId: 'conv-integration', model, models })
      await second.session.prompt('What was the previous sum?')
      await second.session.close()
      second.store.forget('conv-integration')
      await second.store.close()

      expect(second.events.some(event => event.type === 'done')).toBe(true)
      expect(contexts.length).toBeGreaterThanOrEqual(3)
      const followUpMessages = (contexts.at(-1)?.messages ?? [])
        .filter(message => message.role !== 'system')
      const textOf = (content: unknown): string =>
        typeof content === 'string'
          ? content
          : Array.isArray(content)
            ? content.map((part) => (
                part && typeof part === 'object' && 'text' in part ? String((part as { text: unknown }).text) : ''
              )).join('')
            : ''
      expect(followUpMessages.some(message => message.role === 'user' && textOf(message.content).includes('What is 12 + 7?'))).toBe(true)
      expect(followUpMessages.some(message => message.role === 'assistant' && textOf(message.content).includes('The sum is 19.'))).toBe(true)
      expect(followUpMessages.some(message => message.role === 'toolResult' && textOf(message.content).includes('19'))).toBe(true)

      // Verify the physical layout: per-conversation pi-durable JSONL + sidecar index; no legacy writes.
      const durableDir = path.join(projectPath, '.vela', 'agent-durable', 'conv-integration')
      expect(fs.existsSync(path.join(durableDir, 'main.jsonl'))).toBe(true)
      const index = JSON.parse(fs.readFileSync(path.join(projectPath, '.vela', 'agent-durable', 'index.json'), 'utf8')) as {
        conversations: Record<string, { storageDir: string; values?: Record<string, Record<string, unknown>> }>
      }
      expect(index.conversations['conv-integration'].storageDir).toBe('conv-integration')
      expect(index.conversations['conv-integration'].values?.vela?.['session-config']).toMatchObject({
        modelId: 'faux-model',
        thinkingLevel: 'off',
      })
      expect(fs.existsSync(path.join(projectPath, '.vela', SESSIONS_DIR))).toBe(false)

      // Reopening the store again hydrates both turns.
      const thirdStore = AgentConversationStore.forProject(projectPath)
      const reloaded = (await thirdStore.listConversations()).find(conversation => conversation.id === 'conv-integration')
      await thirdStore.close()
      expect(reloaded?.messages.map(message => message.role)).toEqual(['user', 'assistant', 'user', 'assistant'])
      expect(reloaded?.messages.at(-1)?.content).toBe('I remember the sum was 19.')
    } finally {
      logCall.mockRestore()
    }
  }, 30000)

  it('auto-migrates a legacy v4 session and can continue it through the durable AgentSession', async () => {
    const projectPath = tempProject()
    const id = 'legacy-conv'
    const createdAt = 1_700_000_000_000
    const legacyDir = path.join(projectPath, '.vela', SESSIONS_DIR, '--legacy--')
    fs.mkdirSync(legacyDir, { recursive: true })
    const legacyFile = path.join(legacyDir, `2026-09-18T07-05-20-090Z_${id}.jsonl`)
    const header = { v: 4, kind: 'header', id, storageVersion: 1, createdAt, cwd: projectPath }
    const ops = [
      {
        kind: 'value', op: 'set', seq: 1, namespace: 'pi.lane.config', key: 'main',
        value: { model: { provider: 'gemini', modelId: 'legacy-model' }, thinkingLevel: 'medium', activeToolNames: [] },
      },
      {
        kind: 'entry', id: 'legacy-user-1', parentId: null, type: 'message', seq: 2, timestamp: createdAt + 10,
        message: { role: 'user', content: [{ type: 'text', text: '旧会话里的问题' }], timestamp: createdAt + 10 },
      },
      {
        kind: 'entry', id: 'legacy-assistant-1', parentId: 'legacy-user-1', type: 'message', seq: 3, timestamp: createdAt + 20,
        message: {
          role: 'assistant',
          content: [{ type: 'text', text: '旧会话里的回答' }],
          timestamp: createdAt + 20,
        },
      },
      { kind: 'value', op: 'set', seq: 4, namespace: 'pi.session.name', key: '', value: '旧标题' },
      { kind: 'value', op: 'set', seq: 5, namespace: 'vela', key: 'session-config', value: { modelId: 'legacy-model-profile', thinkingLevel: 'high' } },
    ]
    const lines = [JSON.stringify(header), JSON.stringify(ops.slice(0, 2)), ...ops.slice(2).map(op => JSON.stringify(op))]
    fs.writeFileSync(legacyFile, `${lines.join('\n')}\n`, 'utf8')
    const legacyBefore = fs.readFileSync(legacyFile, 'utf8')

    const store = AgentConversationStore.forProject(projectPath)
    const conversations = await store.listConversations()
    expect(conversations.map(conversation => conversation.id)).toEqual([id])
    expect(conversations[0]).toMatchObject({
      title: '旧标题',
      modelId: 'legacy-model-profile',
      thinkingLevel: 'high',
    })
    expect(conversations[0].messages.map(message => message.content)).toEqual(['旧会话里的问题', '旧会话里的回答'])
    const durableDir = path.join(projectPath, '.vela', 'agent-durable', id)
    expect(fs.existsSync(path.join(durableDir, 'main.jsonl'))).toBe(true)
    expect(fs.readFileSync(legacyFile, 'utf8')).toBe(legacyBefore)

    const durable = await store.open(id, { create: true })
    expect(durable).not.toBeNull()
    const faux = fauxProvider()
    const models = createModels()
    models.setProvider(faux.provider)
    const model = fauxChatModel(faux)
    const contexts: TranscriptContext[] = []
    faux.setResponses([
      (context: TranscriptContext) => {
        contexts.push(context)
        return fauxAssistantMessage('继续旧会话的回答')
      },
    ])
    const events: PiAgentEvent[] = []
    const session = await AgentSession.create({
      models,
      model,
      modelIdentity: { modelId: 'faux-model', modelName: 'faux-model' },
      systemPrompt: 'sys',
      tools: [],
      language: 'zh-CN',
      emit: event => events.push(event),
      session: durable!,
      conversationId: id,
    })
    await session.prompt('新的问题')
    await session.close()

    expect(events.some(event => event.type === 'done')).toBe(true)
    expect(contexts).toHaveLength(1)
    const nonSystem = contexts[0].messages.filter(message => message.role !== 'system')
    const textOf = (content: unknown): string =>
      typeof content === 'string'
        ? content
        : Array.isArray(content)
          ? content.map((part) => (
              part && typeof part === 'object' && 'text' in part ? String((part as { text: unknown }).text) : ''
            )).join('')
          : ''
    expect(nonSystem.some(message => message.role === 'user' && textOf(message.content).includes('旧会话里的问题'))).toBe(true)
    expect(nonSystem.some(message => message.role === 'assistant' && textOf(message.content).includes('旧会话里的回答'))).toBe(true)

    const after = await store.listConversations()
    expect(after[0].messages.map(message => message.content)).toEqual([
      '旧会话里的问题',
      '旧会话里的回答',
      '新的问题',
      '继续旧会话的回答',
    ])
    expect(fs.readFileSync(legacyFile, 'utf8')).toBe(legacyBefore)
    await store.close()
  }, 30000)

  it('runs real Vela domain and restricted execution tools through pi-durable validation and confirmation', async () => {
    const projectPath = tempProject()
    fs.writeFileSync(path.join(projectPath, 'note.txt'), 'real-tool-ok', 'utf8')
    const store = AgentConversationStore.forProject(projectPath)
    const durable = await store.open('conv-real-tools', { create: true })
    expect(durable).not.toBeNull()
    const faux = fauxProvider()
    const models = createModels()
    models.setProvider(faux.provider)
    const model = fauxChatModel(faux)
    faux.setResponses([
      fauxAssistantMessage([fauxToolCall('manage_skills', { action: 'list' })], { stopReason: 'toolUse' }),
      fauxAssistantMessage([fauxToolCall('bash', { command: 'type note.txt' })], { stopReason: 'toolUse' }),
      fauxAssistantMessage('工具都执行完成了'),
    ])
    const events: PiAgentEvent[] = []
    let session: AgentSession | null = null
    session = await AgentSession.create({
      models,
      model,
      modelIdentity: { modelId: 'real-tools-model', modelName: 'real-tools-model' },
      systemPrompt: 'You are a tool-using assistant.',
      tools: [createManageSkillsTool('zh-CN', [], [])] as never,
      confirmationToolNames: confirmationToolNames(),
      executionEnv: projectExecutionEnv(projectPath),
      language: 'zh-CN',
      emit: (event) => {
        events.push(event)
        if (event.type === 'tool_call_confirm') session?.confirm(event.call.id, true)
      },
      session: durable!,
      conversationId: 'conv-real-tools',
    })
    await session.prompt('先列出技能，再读取 note.txt 的内容')
    await session.close()

    const confirmations = events.filter(event => event.type === 'tool_call_confirm')
    expect(confirmations).toHaveLength(1)
    if (confirmations[0]?.type === 'tool_call_confirm') {
      expect(confirmations[0].call.toolName).toBe('bash')
    }
    const completed = events.filter(event => event.type === 'tool_call_complete')
    expect(completed.map(event => event.type === 'tool_call_complete' ? [event.call.toolName, event.call.status] : []))
      .toEqual([['manage_skills', 'completed'], ['bash', 'completed']])
    if (completed[0]?.type === 'tool_call_complete') {
      expect(completed[0].call.result).toEqual({ skills: [] })
    }
    expect(events.some(event => event.type === 'done')).toBe(true)
    expect(events.some(event => event.type === 'error')).toBe(false)

    const list = await store.listConversations()
    const conversation = list.find(item => item.id === 'conv-real-tools')
    const toolCalls = conversation?.messages[1].toolCalls as Array<Record<string, unknown>> | undefined
    expect(toolCalls?.map(call => call.toolName)).toEqual(['manage_skills', 'bash'])
    expect(conversation?.messages[1].content).toBe('工具都执行完成了')
    await store.close()
  }, 30000)
})
