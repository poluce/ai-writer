import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'

import { afterEach, describe, expect, it, vi } from 'vitest'

import { AgentConversationStore } from '../../../../../electron/pi/agent-conversation-store'
import { AgentSession } from '../../../../../electron/pi/agent-session'
import { AgentSessionManager } from '../../../../../electron/pi/agent-session-manager'
import { projectExecutionEnv } from '../../../../../electron/pi/execution-tools'
import { createPiModels } from '../../../../../electron/pi/pi-models'
import { createManageSkillsTool } from '../../../../../electron/pi/tools/manage-skills.tool.ts'
import { LLMHistoryRepository } from '../../../../../electron/repositories/llm-repository'
import type { PiAgentEvent } from '../../../../../electron/pi/agent-session'
import type { ModelProfile } from '../../../../../src/shared/ipc-channels'

const roots: string[] = []
const closeables: Array<() => Promise<void>> = []

afterEach(async () => {
  vi.restoreAllMocks()
  for (const close of closeables.splice(0).reverse()) {
    try {
      await close()
    } catch {
      // best effort
    }
  }
  for (const root of roots.splice(0)) {
    try {
      fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 })
    } catch {
      // best effort
    }
  }
})

interface ProviderRequest {
  url: string
  body: Record<string, unknown>
}

interface SseReply {
  kind: 'sse'
  chunks: unknown[]
  /** Hold the open HTTP stream after the first chunk (for abort tests). */
  afterFirstChunk?: Promise<void>
}

interface JsonReply {
  kind: 'json'
  status: number
  body: unknown
}

type ProviderReply = SseReply | JsonReply

interface LocalOpenAiProvider {
  baseUrl: string
  requests: ProviderRequest[]
  replies: ProviderReply[]
}

function chunkBase(model: string): Record<string, unknown> {
  return {
    id: `chatcmpl-${Math.random().toString(36).slice(2)}`,
    object: 'chat.completion.chunk',
    created: Math.floor(Date.now() / 1000),
    model,
  }
}

function usageOf(prompt: number, completion: number): Record<string, unknown> {
  return {
    prompt_tokens: prompt,
    completion_tokens: completion,
    total_tokens: prompt + completion,
  }
}

function textReply(text: string, usage: { prompt: number; completion: number }): SseReply {
  const model = 'mock-chat-model'
  const pieces = [text.slice(0, 3), text.slice(3, 9), text.slice(9)].filter(piece => piece.length > 0)
  const chunks: unknown[] = []
  pieces.forEach((piece, index) => {
    chunks.push({
      ...chunkBase(model),
      choices: [{
        index: 0,
        delta: index === 0 ? { role: 'assistant', content: piece } : { content: piece },
        finish_reason: null,
      }],
    })
  })
  chunks.push({
    ...chunkBase(model),
    choices: [{ index: 0, delta: {}, finish_reason: 'stop' }],
  })
  chunks.push({
    ...chunkBase(model),
    choices: [],
    usage: usageOf(usage.prompt, usage.completion),
  })
  return { kind: 'sse', chunks }
}

function toolCallReply(toolName: string, args: Record<string, unknown>, usage: { prompt: number; completion: number }): SseReply {
  const model = 'mock-chat-model'
  const rawArguments = JSON.stringify(args)
  const firstHalf = rawArguments.slice(0, Math.ceil(rawArguments.length / 2))
  const secondHalf = rawArguments.slice(Math.ceil(rawArguments.length / 2))
  const callId = `call_${toolName}_1`
  const chunks: unknown[] = [
    {
      ...chunkBase(model),
      choices: [{
        index: 0,
        delta: {
          role: 'assistant',
          content: null,
          tool_calls: [{ index: 0, id: callId, type: 'function', function: { name: toolName, arguments: '' } }],
        },
        finish_reason: null,
      }],
    },
    {
      ...chunkBase(model),
      choices: [{
        index: 0,
        delta: { tool_calls: [{ index: 0, function: { arguments: firstHalf } }] },
        finish_reason: null,
      }],
    },
    {
      ...chunkBase(model),
      choices: [{
        index: 0,
        delta: { tool_calls: [{ index: 0, function: { arguments: secondHalf } }] },
        finish_reason: null,
      }],
    },
    {
      ...chunkBase(model),
      choices: [{ index: 0, delta: {}, finish_reason: 'tool_calls' }],
    },
    {
      ...chunkBase(model),
      choices: [],
      usage: usageOf(usage.prompt, usage.completion),
    },
  ]
  return { kind: 'sse', chunks }
}

async function startLocalProvider(): Promise<LocalOpenAiProvider> {
  const state: LocalOpenAiProvider = { baseUrl: '', requests: [], replies: [] }
  const server = http.createServer((request, response) => {
    const urlParts: Buffer[] = []
    request.on('data', (part: Buffer) => urlParts.push(part))
    request.on('end', () => {
      let body: Record<string, unknown> = {}
      try {
        body = JSON.parse(Buffer.concat(urlParts).toString('utf8')) as Record<string, unknown>
      } catch {
        body = {}
      }
      state.requests.push({ url: request.url ?? '', body })
      const reply = state.replies.shift()
      if (!reply) {
        response.writeHead(500, { 'Content-Type': 'application/json' })
        response.end(JSON.stringify({ error: { message: 'no mock reply queued' } }))
        return
      }
      if (reply.kind === 'json') {
        response.writeHead(reply.status, { 'Content-Type': 'application/json' })
        response.end(JSON.stringify(reply.body))
        return
      }
      response.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        Connection: 'keep-alive',
      })
      void (async () => {
        for (let index = 0; index < reply.chunks.length; index += 1) {
          if (response.destroyed) return
          response.write(`data: ${JSON.stringify(reply.chunks[index])}\n\n`)
          if (index === 0 && reply.afterFirstChunk) await reply.afterFirstChunk
        }
        if (!response.destroyed) response.end('data: [DONE]\n\n')
      })()
    })
  })
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => resolve())
  })
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('mock provider did not bind a TCP port')
  state.baseUrl = `http://127.0.0.1:${address.port}/v1`
  closeables.push(async () => {
    server.closeAllConnections()
    await new Promise<void>((resolve) => server.close(() => resolve()))
  })
  return state
}

function temporaryProject(): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'vela-durable-local-provider-'))
  roots.push(root)
  return root
}

function profileFor(provider: LocalOpenAiProvider): ModelProfile {
  return {
    id: 'profile-local-mock',
    name: 'Local Mock Chat',
    provider: 'openai',
    protocol: 'openai',
    modelName: 'mock-chat-model',
    apiKey: 'local-mock-key',
    baseUrl: provider.baseUrl,
    temperature: 0.3,
    maxTokens: 2048,
    purposes: ['generation', 'summary'],
    capabilities: {
      toolCalling: true,
      reasoning: false,
      structuredOutput: true,
      usage: true,
      contextWindowTokens: 32_000,
      maxOutputTokens: 2048,
    },
  }
}

describe('AgentSession over the real pi-ai HTTP provider stack', () => {
  it('streams SSE text and a real tool call through pi-durable into the durable store and usage ledger', async () => {
    const provider = await startLocalProvider()
    const projectPath = temporaryProject()
    provider.replies.push(
      toolCallReply('manage_skills', { action: 'list' }, { prompt: 120, completion: 20 }),
      textReply('真实 HTTP 提供方路径完成。', { prompt: 150, completion: 12 }),
    )
    const logCall = vi.spyOn(LLMHistoryRepository, 'logCall').mockImplementation(() => {})
    const { models, model } = createPiModels(profileFor(provider))
    const store = AgentConversationStore.forProject(projectPath)
    const durable = await store.open('conv-local-provider', { create: true })
    expect(durable).not.toBeNull()
    const events: PiAgentEvent[] = []
    const session = await AgentSession.create({
      models,
      model,
      modelIdentity: { modelId: 'profile-local-mock', modelName: 'mock-chat-model' },
      systemPrompt: 'You are a real HTTP mock assistant.',
      tools: [createManageSkillsTool('zh-CN', [], [])] as never,
      language: 'zh-CN',
      emit: event => events.push(event),
      session: durable!,
      conversationId: 'conv-local-provider',
    })
    try {
      await session.prompt('请先列出技能')
    } finally {
      await session.close()
    }

    // Two real HTTP requests: initial generation, then the follow-up after the tool result.
    expect(provider.requests).toHaveLength(2)
    expect(provider.requests[0].url).toBe('/v1/chat/completions')
    expect(provider.requests[0].body).toMatchObject({
      model: 'mock-chat-model',
      stream: true,
    })
    // 助手会话不再把模型档案里的温度/产品侧预算写进请求。
    expect(provider.requests[0].body).not.toHaveProperty('temperature')
    expect(provider.requests[0].body).not.toHaveProperty('reasoning_effort')
    const offeredTools = provider.requests[0].body.tools as Array<{ function?: { name?: string } }>
    expect(offeredTools.some(tool => tool.function?.name === 'manage_skills')).toBe(true)
    const firstRequestMessages = provider.requests[0].body.messages as Array<{ role?: string; content?: unknown }>
    expect(firstRequestMessages.some(message => message.role === 'system')).toBe(true)
    expect(firstRequestMessages.some(message => message.role === 'user')).toBe(true)
    // The second request includes the durable tool result the real tool produced.
    const secondRequestText = JSON.stringify(provider.requests[1].body.messages)
    expect(secondRequestText).toContain('tool')
    expect(secondRequestText).toContain('当前未安装任何技能')

    expect(events.some(event => event.type === 'tool_call_start')).toBe(true)
    expect(events.some(event => event.type === 'tool_call_complete')).toBe(true)
    const completed = events.find(event => event.type === 'tool_call_complete')
    if (completed?.type === 'tool_call_complete') {
      expect(completed.call.toolName).toBe('manage_skills')
      expect(completed.call.status).toBe('completed')
      expect(completed.call.result).toEqual({ skills: [] })
    }
    expect(events.some(event => event.type === 'error')).toBe(false)
    const deltas = events.filter(event => event.type === 'text_delta')
    expect(deltas.map(event => (event.type === 'text_delta' ? event.delta : '')).join('')).toBe('真实 HTTP 提供方路径完成。')
    const done = events.find(event => event.type === 'done')
    expect(done?.type === 'done' && done.fullText).toBe('真实 HTTP 提供方路径完成。')

    // Both real provider responses produced usage rows through the hooks.
    expect(logCall.mock.calls.map(call => call[0])).toEqual([
      expect.objectContaining({
        purpose: 'agent',
        modelId: 'profile-local-mock',
        modelName: 'mock-chat-model',
        success: true,
        promptTokens: 120,
        completionTokens: 20,
        totalTokens: 140,
      }),
      expect.objectContaining({
        purpose: 'agent',
        modelId: 'profile-local-mock',
        modelName: 'mock-chat-model',
        success: true,
        promptTokens: 150,
        completionTokens: 12,
        totalTokens: 162,
      }),
    ])
    logCall.mockRestore()

    const list = await store.listConversations()
    await store.close()
    const conversation = list.find(item => item.id === 'conv-local-provider')
    expect(conversation?.messages.map(message => message.role)).toEqual(['user', 'assistant'])
    expect(conversation?.messages[0].content).toBe('请先列出技能')
    expect(conversation?.messages[1].content).toBe('真实 HTTP 提供方路径完成。')
    expect(conversation?.modelId).toBe('profile-local-mock')
  }, 30000)

  it('reports a real HTTP provider error once and records a failed llm_calls row', async () => {
    const provider = await startLocalProvider()
    const projectPath = temporaryProject()
    provider.replies.push({
      kind: 'json',
      status: 400,
      body: { error: { message: 'mock provider rejected the request', type: 'invalid_request_error' } },
    })
    const logCall = vi.spyOn(LLMHistoryRepository, 'logCall').mockImplementation(() => {})
    const { models, model } = createPiModels(profileFor(provider))
    const store = AgentConversationStore.forProject(projectPath)
    const durable = await store.open('conv-local-error', { create: true })
    const events: PiAgentEvent[] = []
    const session = await AgentSession.create({
      models,
      model,
      modelIdentity: { modelId: 'profile-local-mock', modelName: 'mock-chat-model' },
      systemPrompt: 'You are a real HTTP mock assistant.',
      tools: [],
      retrySettings: { enabled: false },
      language: 'zh-CN',
      emit: event => events.push(event),
      session: durable!,
      conversationId: 'conv-local-error',
    })
    try {
      await session.prompt('这次请求会被拒绝')
    } finally {
      await session.close()
    }
    const errorEvent = events.find(event => event.type === 'error')
    expect(errorEvent?.type).toBe('error')
    if (errorEvent?.type === 'error') {
      expect(errorEvent.message).toContain('mock provider rejected the request')
    }
    expect(events.some(event => event.type === 'done')).toBe(false)
    expect(logCall).toHaveBeenCalledTimes(1)
    expect(logCall.mock.calls[0][0]).toMatchObject({ purpose: 'agent', success: false })
    expect(String(logCall.mock.calls[0][0].errorMessage)).toContain('mock provider rejected the request')
    logCall.mockRestore()
    await store.close()
  }, 30000)

  it('aborts a live HTTP stream and settles the prompt as stopped without a done event', async () => {
    const provider = await startLocalProvider()
    const projectPath = temporaryProject()
    let releaseStream: () => void = () => {}
    const hold = new Promise<void>((resolve) => { releaseStream = resolve })
    const reply = textReply('这是一段缓慢的流式回答。', { prompt: 80, completion: 9 })
    reply.afterFirstChunk = hold
    provider.replies.push(reply)
    const { models, model } = createPiModels(profileFor(provider))
    const store = AgentConversationStore.forProject(projectPath)
    const durable = await store.open('conv-local-abort', { create: true })
    const events: PiAgentEvent[] = []
    let deltaSeen: () => void = () => {}
    const firstDelta = new Promise<void>((resolve) => { deltaSeen = resolve })
    const session = await AgentSession.create({
      models,
      model,
      modelIdentity: { modelId: 'profile-local-mock', modelName: 'mock-chat-model' },
      systemPrompt: 'You are a real HTTP mock assistant.',
      tools: [],
      language: 'zh-CN',
      emit: (event) => {
        events.push(event)
        if (event.type === 'text_delta') deltaSeen()
      },
      session: durable!,
      conversationId: 'conv-local-abort',
    })
    let promptSettled = false
    try {
      const pending = session.prompt('请慢慢回答').then(() => { promptSettled = true })
      await firstDelta
      expect(events.some(event => event.type === 'text_delta')).toBe(true)
      session.abort()
      await pending
      expect(promptSettled).toBe(true)
      const errorEvent = events.find(event => event.type === 'error')
      expect(errorEvent?.type).toBe('error')
      if (errorEvent?.type === 'error') expect(errorEvent.message).toBe('生成已中断')
      expect(events.some(event => event.type === 'done')).toBe(false)
    } finally {
      releaseStream()
      await session.close()
      await store.close()
    }
  }, 30000)

  it('drives the production AgentSessionManager path with real tools, confirmation, listing, rename and delete', async () => {
    const provider = await startLocalProvider()
    const projectPath = temporaryProject()
    fs.writeFileSync(path.join(projectPath, 'note.txt'), 'manager-tool-ok', 'utf8')
    provider.replies.push(
      toolCallReply('bash', { command: 'type note.txt' }, { prompt: 200, completion: 15 }),
      textReply('经理路径完成：manager-tool-ok', { prompt: 230, completion: 11 }),
    )
    const store = AgentConversationStore.forProject(projectPath)
    const events: Array<{ conversationId: string; event: PiAgentEvent }> = []
    let manager: AgentSessionManager | null = null
    manager = new AgentSessionManager({
      resolveModel: () => profileFor(provider),
      resolveSystemPrompt: () => 'Manager system prompt.',
      resolveLanguage: () => 'zh-CN',
      emit: (conversationId, event) => {
        events.push({ conversationId, event })
        if (event.type === 'tool_call_confirm') {
          manager?.confirm(conversationId, event.call.id, true)
        }
      },
      rendererAction: () => undefined,
      resolveConversationStore: () => store,
      resolveToolEnvironment: () => projectExecutionEnv(projectPath),
      resolveSkillRoots: () => [],
    })
    try {
      const result = await manager.prompt(
        'conv-manager',
        '读取项目里的 note.txt',
        'profile-local-mock',
        undefined,
        undefined,
        undefined,
        undefined,
        'plan',
        'general',
      )
      expect(result).toEqual({ success: true })
      expect(provider.requests).toHaveLength(2)
      // The system prompt updated through setSystemPrompt is part of the real request.
      expect(JSON.stringify(provider.requests[0].body.messages)).toContain('Manager system prompt.')
      // Real assistant tools plus execution tools are offered to the model.
      const offeredTools = (provider.requests[0].body.tools as Array<{ function?: { name?: string } }>)
        .map(tool => tool.function?.name)
      expect(offeredTools).toContain('bash')
      expect(offeredTools).toContain('manage_skills')
      expect(offeredTools).toContain('read_project_state')

      const confirmations = events.filter(item => item.event.type === 'tool_call_confirm')
      expect(confirmations).toHaveLength(1)
      expect(confirmations[0].event.type === 'tool_call_confirm' && confirmations[0].event.call.toolName).toBe('bash')
      const completed = events.find(item => item.event.type === 'tool_call_complete')
      expect(completed?.event.type === 'tool_call_complete' && completed.event.call.status).toBe('completed')
      expect(events.some(item => item.event.type === 'done')).toBe(true)
      expect(events.some(item => item.event.type === 'error')).toBe(false)

      const listed = await manager.listConversations()
      expect(listed.activeConversationId).toBe('conv-manager')
      expect(listed.conversations).toHaveLength(1)
      expect(listed.conversations[0]).toMatchObject({
        id: 'conv-manager',
        title: '读取项目里的 note.txt',
        modelId: 'profile-local-mock',
        assistantType: 'general',
      })
      expect(listed.conversations[0].messages.map(message => message.role)).toEqual(['user', 'assistant'])
      expect(listed.conversations[0].messages[1].content).toBe('经理路径完成：manager-tool-ok')

      expect(await manager.renameConversation('conv-manager', '重命名后的会话')).toEqual({ success: true })
      const renamed = await manager.listConversations()
      expect(renamed.conversations[0].title).toBe('重命名后的会话')

      expect(await manager.discard('conv-manager')).toEqual({ success: true })
      expect((await manager.listConversations()).conversations).toEqual([])
      expect(fs.existsSync(path.join(projectPath, '.vela', 'agent-durable', 'conv-manager'))).toBe(false)
    } finally {
      await store.close()
    }
    // A fresh store must not resurrect the deleted conversation.
    const reopened = AgentConversationStore.forProject(projectPath)
    expect(await reopened.listConversations()).toEqual([])
    await reopened.close()
  }, 30000)
})
