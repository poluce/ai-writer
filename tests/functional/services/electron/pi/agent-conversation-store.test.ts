import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'
import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context'
import { createModels, type AssistantMessage, type ToolResultMessage, type UserMessage } from '@earendil-works/pi-ai'
import type { AgentMessage } from '@earendil-works/pi-agent-core'
import {
  AssistantEntry,
  Harness,
  ToolResultEntry,
  UserEntry,
  createRegistry,
  type EntryDraft,
  type EntryRecord,
} from '@earendil-works/pi-durable'
import { openNodeJsonlStorage } from '@earendil-works/pi-durable/storage/jsonl/node'

import {
  AGENT_LANE_NAME,
  AgentConversationStore,
  DURABLE_INDEX_FILE,
  DURABLE_INDEX_VERSION,
  DURABLE_SESSIONS_DIR,
  DurableConversationSession,
  InMemoryPiSessionRepo,
  MemorySessionRepo,
  PiSession,
  SESSIONS_DIR,
  VELA_SESSION_CONFIG,
  durableEntriesToLegacyEntries,
  foldEntriesToMessages,
  laneConfig,
  legacyEntriesToDurablePlans,
  readDurableConversationEntries,
  safeDurableStorageDirName,
  type DurableConversationIndexFile,
  type DurableMessagePlan,
  type PiSessionEntry,
} from '../../../../../electron/pi/agent-conversation-store'
import { MODELS_CONFIG_PATH } from '../../../../../electron/utils/config-utils'

const roots: string[] = []

function temporaryProject(): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'vela-agent-durable-'))
  roots.push(root)
  return root
}

afterEach(() => {
  for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true })
})

const DURABLE_ROOT = (projectPath: string): string => path.join(projectPath, '.vela', DURABLE_SESSIONS_DIR)

function readIndex(projectPath: string): DurableConversationIndexFile {
  const file = path.join(DURABLE_ROOT(projectPath), DURABLE_INDEX_FILE)
  return JSON.parse(fs.readFileSync(file, 'utf8')) as DurableConversationIndexFile
}

function userPlan(content: string, timestamp: number): DurableMessagePlan {
  return {
    kind: 'user',
    message: { role: 'user', content, timestamp } as UserMessage,
  }
}

function assistantPlan(
  content: Array<Record<string, unknown>>,
  timestamp: number,
  overrides: Partial<AssistantMessage> = {},
): DurableMessagePlan {
  const message: AssistantMessage = {
    role: 'assistant',
    content: content as unknown as AssistantMessage['content'],
    api: 'openai-completions',
    provider: 'openai',
    model: 'gpt-test',
    usage: {
      input: 1,
      output: 2,
      cacheRead: 0,
      cacheWrite: 0,
      totalTokens: 3,
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
    },
    stopReason: 'stop',
    timestamp,
    ...overrides,
  }
  return { kind: 'assistant', message }
}

function toolResultPlan(toolCallId: string, toolName: string, text: string, timestamp: number, isError = false): DurableMessagePlan {
  const message: ToolResultMessage = {
    role: 'toolResult',
    toolCallId,
    toolName,
    content: [{ type: 'text', text }],
    isError,
    timestamp,
  }
  return { kind: 'toolResult', message }
}

interface DurableWriter {
  append(plans: readonly DurableMessagePlan[]): Promise<string[]>
  appendRaw(kind: string, model: NonNullable<EntryDraft['model']>): Promise<string>
  close(): Promise<void>
}

/**
 * 用真实的 pi-durable 可写 Harness 往一个会话的存储目录追加条目，模拟 AgentSession 的写入路径。
 * 调用方负责 close()；也可以在 close 前调用 store.listConversations() 验证只读并发读取。
 */
async function openDurableWriter(storageDir: string): Promise<DurableWriter> {
  const storage = await openNodeJsonlStorage(storageDir, BACKGROUND_CONTEXT)
  let harness: Harness | null = null
  try {
    harness = await Harness.open(storage, { models: createModels(), registry: createRegistry() }, BACKGROUND_CONTEXT)
    const openHarness = harness
    const conversation = await openHarness.root(BACKGROUND_CONTEXT)
    return {
      append: async plans => {
        const ids: string[] = []
        await conversation.commit(async tx => {
          ids.length = 0
          for (const plan of plans) {
            if (plan.kind === 'user') {
              const record = await tx.appendEntry(UserEntry, conversation.id, { model: [plan.message] })
              ids.push(String(record.id))
            } else if (plan.kind === 'assistant') {
              const record = await tx.appendEntry(AssistantEntry, conversation.id, { model: [plan.message] })
              ids.push(String(record.id))
            } else {
              const record = await tx.appendEntry(ToolResultEntry, conversation.id, {
                model: [plan.message],
                data: { diagnostics: [] },
              })
              ids.push(String(record.id))
            }
          }
        }, BACKGROUND_CONTEXT)
        return ids
      },
      appendRaw: async (kind, model) => {
        let id = ''
        await conversation.commit(async tx => {
          const record = await tx.appendEntry(conversation.id, { kind, model })
          id = String(record.id)
        }, BACKGROUND_CONTEXT)
        return id
      },
      close: async () => {
        await openHarness.close(BACKGROUND_CONTEXT)
        await storage.close(BACKGROUND_CONTEXT)
      },
    }
  } catch (error) {
    if (harness) await harness.close(BACKGROUND_CONTEXT).catch(() => undefined)
    await storage.close(BACKGROUND_CONTEXT).catch(() => undefined)
    throw error
  }
}

async function appendDurableMessages(session: DurableConversationSession, plans: readonly DurableMessagePlan[]): Promise<string[]> {
  const writer = await openDurableWriter(session.storageDir)
  try {
    return await writer.append(plans)
  } finally {
    await writer.close()
  }
}

const WRAPPED_AUTHOR_MESSAGE = [
  '<system_context>',
  '以下内容是应用自动附加的界面状态，不是作者的发言，也不是新的任务指令；若与本轮作者消息冲突，以作者消息为准。',
  '',
  '## 应用状态',
  '当前小说项目：已打开「测试书」',
  '</system_context>',
  '',
  '<user_message>',
  '把开头改得更紧张',
  '</user_message>',
].join('\n')

interface FixtureMessage {
  id: string
  seq: number
  role: 'user' | 'assistant' | 'toolResult'
  content: string | Array<Record<string, unknown>>
  timestamp: number
  toolCallId?: string
  toolName?: string
  isError?: boolean
}

interface LegacyFixtureOptions {
  id?: string
  createdAt?: number
  cwd: string
  name?: string
  laneConfig?: { modelId: string; provider?: string; thinkingLevel: string }
  sessionConfig?: { modelId?: string; modelName?: string; thinkingLevel?: string; assistantType?: string }
  messages?: FixtureMessage[]
}

/**
 * 按真实 v4 存档形状写一个测试 fixture：header 行 + 一行的 op 数组 +
 * 其余逐行单 op（entry / value / list 形状与旧会话实例一致）。
 * 只写入临时项目目录，绝不触碰真实用户项目。
 */
function writeLegacySession(projectPath: string, options: LegacyFixtureOptions): {
  id: string
  filePath: string
  createdAt: number
} {
  const id = options.id ?? 'legacy-conversation'
  const createdAt = options.createdAt ?? 1_700_000_000_000
  const encodedCwd = `--${options.cwd.replace(/[:\\/]/g, '-')}--`
  const dir = path.join(projectPath, '.vela', SESSIONS_DIR, encodedCwd)
  fs.mkdirSync(dir, { recursive: true })
  const filePath = path.join(dir, `2026-09-18T07-05-20-090Z_${id}.jsonl`)

  const header = { v: 4, kind: 'header', id, storageVersion: 1, createdAt, cwd: options.cwd }
  const ops: Array<Record<string, unknown>> = []
  let seq = 1
  ops.push({ kind: 'value', op: 'set', seq: seq++, namespace: 'pi.branch.tip', key: 'main', value: null })
  ops.push({
    kind: 'value',
    op: 'set',
    seq: seq++,
    namespace: 'pi.lane.state',
    key: 'main',
    value: { currentOperationId: null, lastOperationId: null, inbox: [] },
  })
  if (options.laneConfig) {
    ops.push({
      kind: 'value',
      op: 'set',
      seq: seq++,
      namespace: 'pi.lane.config',
      key: 'main',
      value: {
        model: { provider: options.laneConfig.provider ?? 'gemini', modelId: options.laneConfig.modelId },
        thinkingLevel: options.laneConfig.thinkingLevel,
        activeToolNames: ['read', 'bash'],
      },
    })
  }
  if (options.sessionConfig) {
    ops.push({
      kind: 'value',
      op: 'set',
      seq: seq++,
      namespace: 'vela',
      key: 'session-config',
      value: options.sessionConfig,
    })
  }
  if (options.name) {
    // 旧 harness 的 Session.setName 写入 pi.session.name / ''（不是 kind:'name'）。
    ops.push({ kind: 'value', op: 'set', seq: seq++, namespace: 'pi.session.name', key: '', value: options.name })
  }
  for (const msg of options.messages ?? []) {
    ops.push({
      kind: 'entry',
      id: msg.id,
      parentId: null,
      type: 'message',
      message: {
        role: msg.role,
        content: typeof msg.content === 'string' ? [{ type: 'text', text: msg.content }] : msg.content,
        timestamp: msg.timestamp,
        ...(msg.toolCallId !== undefined ? { toolCallId: msg.toolCallId } : {}),
        ...(msg.toolName !== undefined ? { toolName: msg.toolName } : {}),
        ...(msg.isError !== undefined ? { isError: msg.isError } : {}),
      },
      seq: msg.seq,
      timestamp: msg.timestamp,
    })
  }
  const lastMessage = [...(options.messages ?? [])].sort((a, b) => a.seq - b.seq).at(-1)
  ops.push({
    kind: 'value',
    op: 'set',
    seq: seq++,
    namespace: 'pi.branch.tip',
    key: 'main',
    value: lastMessage?.id ?? null,
  })

  // 第一行事务用数组包裹（真实 v4 文件既有数组行也有单 op 行）。
  const arrayCount = Math.min(2, ops.length)
  const lines = [
    JSON.stringify(header),
    JSON.stringify(ops.slice(0, arrayCount)),
    ...ops.slice(arrayCount).map(op => JSON.stringify(op)),
  ]
  fs.writeFileSync(filePath, `${lines.join('\n')}\n`, 'utf8')
  return { id, filePath, createdAt }
}

function writeModelsConfig(): void {
  fs.mkdirSync(path.dirname(MODELS_CONFIG_PATH), { recursive: true })
  fs.writeFileSync(MODELS_CONFIG_PATH, JSON.stringify([
    {
      id: 'prof-gemini-pro',
      name: 'Gemini 2.5 Pro',
      provider: 'gemini',
      protocol: 'gemini',
      modelName: 'gemini-2.5-pro',
      apiKey: 'test-key',
      baseUrl: 'https://example.com',
      temperature: 0.7,
      maxTokens: 8192,
      purposes: ['generation', 'refinement', 'summary'],
    },
  ]))
}

describe('AgentConversationStore (pi-durable backed)', () => {
  it('creates a durable conversation under .vela/agent-durable and reopens the same storage', async () => {
    const projectPath = temporaryProject()
    const store = AgentConversationStore.forProject(projectPath)
    const session = await store.open('conv-1', { create: true })
    expect(session).not.toBeNull()
    expect(session).toBeInstanceOf(DurableConversationSession)
    expect(session!.id).toBe('conv-1')
    expect(session!.metadata.id).toBe('conv-1')
    expect(session!.metadata.cwd).toBe(projectPath)
    expect(session!.metadata.createdAt).toBeGreaterThan(0)
    expect(session!.metadata.modifiedAt).toBeGreaterThanOrEqual(session!.metadata.createdAt)

    // 每个会话一个独立的 pi-durable JSONL 目录，位于旧 sessions 目录的兄弟目录下。
    const durableRoot = DURABLE_ROOT(projectPath)
    expect(session!.storageDir).toBe(path.join(durableRoot, 'conv-1'))
    expect(fs.existsSync(session!.storageDir)).toBe(true)
    expect(fs.existsSync(path.join(session!.storageDir, 'main.jsonl'))).toBe(true)
    const mainText = fs.readFileSync(path.join(session!.storageDir, 'main.jsonl'), 'utf8')
    // 根会话在 open(create:true) 时已经耐久提交，无需等第一次 Harness 运行。
    expect(mainText).toContain('"type":"conversation"')
    expect(mainText).toContain('"kind":"pi.agent"')
    const sidecarFiles = fs.readdirSync(session!.storageDir).filter(name => name.endsWith('.jsonl'))
    expect(sidecarFiles.length).toBeGreaterThanOrEqual(2)

    // 侧车索引：version 1，按 Vela 会话 id 映射到相对目录名。
    const index = readIndex(projectPath)
    expect(index.version).toBe(DURABLE_INDEX_VERSION)
    expect(index.conversations['conv-1']).toMatchObject({
      id: 'conv-1',
      storageDir: 'conv-1',
      cwd: projectPath,
      createdAt: session!.metadata.createdAt,
      modifiedAt: session!.metadata.modifiedAt,
    })
    expect(index.conversations['conv-1'].legacySources).toBeUndefined()

    // 同一 store 内重复 open 返回缓存中的同一门面。
    expect(await store.open('conv-1')).toBe(session)
    expect(await store.open('conv-1', { create: true })).toBe(session)
    await store.close()

    const reopened = AgentConversationStore.forProject(projectPath)
    const again = await reopened.open('conv-1')
    expect(again).not.toBeNull()
    expect(again).not.toBe(session)
    expect(again!.metadata.id).toBe('conv-1')
    expect(again!.metadata.cwd).toBe(projectPath)
    expect(again!.metadata.createdAt).toBe(session!.metadata.createdAt)
    expect(again!.storageDir).toBe(session!.storageDir)

    const list = await reopened.listConversations()
    expect(list).toHaveLength(1)
    expect(list[0]).toMatchObject({
      id: 'conv-1',
      title: '新对话',
      messages: [],
      mode: 'planning',
      modelId: null,
      thinkingLevel: null,
      assistantType: 'general',
    })
    expect(list[0].createdAt).toBe(session!.metadata.createdAt)
    expect((await reopened.getConversation('conv-1'))?.messages).toEqual([])
    await reopened.close()
  })

  it('hydrates a durable record with no root conversation or missing storage as empty messages without crashing', async () => {
    const projectPath = temporaryProject()
    const store = AgentConversationStore.forProject(projectPath)
    const session = await store.open('conv-no-root', { create: true })
    await session!.setValue(VELA_SESSION_CONFIG, { modelId: 'prof-sidecar', thinkingLevel: 'low' })
    // 模拟只留下空存储目录（根会话尚未写入）的情况。
    for (const entry of fs.readdirSync(session!.storageDir)) {
      fs.rmSync(path.join(session!.storageDir, entry), { recursive: true, force: true })
    }
    let list = await store.listConversations()
    expect(list).toHaveLength(1)
    expect(list[0]).toMatchObject({
      id: 'conv-no-root',
      title: '新对话',
      messages: [],
      modelId: 'prof-sidecar',
      thinkingLevel: 'low',
    })
    expect((await store.getConversation('conv-no-root'))?.messages).toEqual([])

    // 存储目录整个缺失时同样只返回空消息与默认标题。
    fs.rmSync(session!.storageDir, { recursive: true, force: true })
    list = await store.listConversations()
    expect(list[0]).toMatchObject({ id: 'conv-no-root', title: '新对话', messages: [] })
    expect((await store.getConversation('conv-no-root'))?.messages).toEqual([])

    // 关闭门面后再次 create:true 会补建缺失的 durable 存储与根会话。
    await session!.close()
    const again = await store.open('conv-no-root', { create: true })
    expect(again).not.toBeNull()
    expect(again).not.toBe(session)
    expect(fs.existsSync(path.join(again!.storageDir, 'main.jsonl'))).toBe(true)
    await store.close()
  })

  it('returns null for a conversation that was never stored', async () => {
    const projectPath = temporaryProject()
    const store = AgentConversationStore.forProject(projectPath)
    expect(await store.open('missing')).toBeNull()
    expect(await store.getConversation('missing')).toBeNull()
    expect(await store.renameConversation('missing', 'x')).toBe(false)
    await expect(store.delete('missing')).resolves.toBeUndefined()
    expect(await store.listConversations()).toEqual([])
    expect(fs.existsSync(path.join(DURABLE_ROOT(projectPath), DURABLE_INDEX_FILE))).toBe(false)
    await store.close()
  })

  it('forgets a closed session so it can be reopened from disk', async () => {
    const projectPath = temporaryProject()
    const store = AgentConversationStore.forProject(projectPath)
    const session = await store.open('conv-1', { create: true })
    await appendDurableMessages(session!, [userPlan('第一轮', 1_700_000_100_000)])
    await session!.close()
    store.forget('conv-1')

    const reopened = await store.open('conv-1')
    expect(reopened).not.toBeNull()
    expect(reopened).not.toBe(session)
    expect((await store.getConversation('conv-1'))?.messages.map(m => m.content)).toEqual(['第一轮'])

    // 即使调用方忘了 forget，关闭后再次 open 也会自动从索引/磁盘重开而不是返回已关闭对象。
    await reopened!.close()
    const third = await store.open('conv-1')
    expect(third).not.toBeNull()
    expect(third).not.toBe(reopened)
    expect((await store.getConversation('conv-1'))?.messages.map(m => m.content)).toEqual(['第一轮'])
    await store.close()
  })

  it('persists names and values in the sidecar index without opening a harness', async () => {
    const projectPath = temporaryProject()
    const store = AgentConversationStore.forProject(projectPath)
    const session = await store.open('conv-values', { create: true })
    expect(await session!.getName()).toBeUndefined()
    expect(await session!.getValue(VELA_SESSION_CONFIG)).toBeUndefined()

    const modifiedBefore = session!.metadata.modifiedAt ?? 0
    await session!.setValue(VELA_SESSION_CONFIG, { modelId: 'prof-1', thinkingLevel: 'high', assistantType: 'writer' })
    await session!.setName('我的会话')
    await session!.setValue(laneConfig(AGENT_LANE_NAME), { thinkingLevel: 'low' })

    expect(await session!.getName()).toBe('我的会话')
    expect(await session!.getValue(VELA_SESSION_CONFIG)).toEqual({
      value: { modelId: 'prof-1', thinkingLevel: 'high', assistantType: 'writer' },
    })
    expect((await session!.getValue(laneConfig(AGENT_LANE_NAME)))?.value).toEqual({ thinkingLevel: 'low' })
    expect(await session!.getValue({ namespace: 'missing', key: 'x' })).toBeUndefined()
    expect(session!.metadata.modifiedAt).toBeGreaterThanOrEqual(modifiedBefore)

    // 值只写侧车索引，不写入 transcript（存储目录里没有 harness 额外提交）。
    let index = readIndex(projectPath)
    const record = index.conversations['conv-values']
    expect(record.name).toBe('我的会话')
    expect(record.values?.vela?.['session-config']).toEqual({
      modelId: 'prof-1',
      thinkingLevel: 'high',
      assistantType: 'writer',
    })
    expect(record.values?.['pi.lane.config']?.main).toEqual({ thinkingLevel: 'low' })
    const mainText = fs.readFileSync(path.join(session!.storageDir, 'main.jsonl'), 'utf8')
    expect(mainText).not.toContain('我的会话')
    expect(mainText).not.toContain('prof-1')

    // 列表水合直接读取侧车配置，不需要任何 harness 运行记录。
    const list = await store.listConversations()
    expect(list).toHaveLength(1)
    expect(list[0]).toMatchObject({
      id: 'conv-values',
      title: '我的会话',
      modelId: 'prof-1',
      thinkingLevel: 'high',
      assistantType: 'writer',
      messages: [],
    })

    // 传 undefined 删除某个 value（与旧 PiSession 语义一致）。
    await session!.setValue(laneConfig(AGENT_LANE_NAME), undefined)
    expect(await session!.getValue(laneConfig(AGENT_LANE_NAME))).toBeUndefined()
    index = readIndex(projectPath)
    expect(index.conversations['conv-values'].values?.['pi.lane.config']).toBeUndefined()
    expect(index.conversations['conv-values'].values?.vela?.['session-config']).toBeDefined()
    await store.close()

    const reopened = AgentConversationStore.forProject(projectPath)
    const again = await reopened.open('conv-values')
    expect(again).not.toBeNull()
    expect(await again!.getName()).toBe('我的会话')
    expect(await again!.getValue(VELA_SESSION_CONFIG)).toEqual({
      value: { modelId: 'prof-1', thinkingLevel: 'high', assistantType: 'writer' },
    })
    await reopened.close()
  })

  it('hydrates user/assistant/toolResult entries read-only while a writer harness is open', async () => {
    const projectPath = temporaryProject()
    const store = AgentConversationStore.forProject(projectPath)
    const session = await store.open('conv-list-test', { create: true })
    const writer = await openDurableWriter(session!.storageDir)
    let ids: string[]
    let systemId = ''
    let compactionId = ''
    try {
      systemId = await writer.appendRaw('pi.system', [
        { role: 'system', content: '你是一个谨慎的写作助手', timestamp: 1_700_000_290_000 },
      ] as unknown as NonNullable<EntryDraft['model']>)
      ids = await writer.append([
        userPlan(WRAPPED_AUTHOR_MESSAGE, 1_700_000_300_000),
        assistantPlan([
          { type: 'text', text: '正在处理' },
          { type: 'toolCall', id: 'call-1', name: 'novel_config', arguments: { field: 'title' } },
        ], 1_700_000_310_000, { stopReason: 'toolUse' }),
        toolResultPlan('call-1', 'novel_config', '已保存', 1_700_000_320_000),
        assistantPlan([{ type: 'text', text: '最终答复' }], 1_700_000_330_000),
      ])
      compactionId = await writer.appendRaw('pi.compaction', [
        { role: 'user', content: '这是压缩摘要，不应出现在聊天气泡里', timestamp: 1_700_000_340_000 },
      ] as unknown as NonNullable<EntryDraft['model']>)

      // 关键：AgentSession 的可写 Harness 仍打开时，store 的只读 Harness 也能安全读取已提交条目。
      const list = await store.listConversations()
      expect(list).toHaveLength(1)
      const conv = list[0]
      expect(conv.id).toBe('conv-list-test')
      expect(conv.title).toBe('把开头改得更紧张')
      expect(conv.messages.map(m => m.role)).toEqual(['user', 'assistant'])
      expect(conv.messages[0].content).toBe('把开头改得更紧张')
      expect(conv.messages[0].content).not.toContain('system_context')
      expect(conv.messages[0].id).toBe(ids[0])
      expect(conv.messages[0].createdAt).toBe(1_700_000_300_000)
      // 同一回合的连续 assistant 条目（工具调用 + 最终答复）合并成一个气泡。
      expect(conv.messages[1].id).toBe(ids[1])
      expect(conv.messages[1].content).toBe('正在处理\n\n最终答复')
      const toolCalls = conv.messages[1].toolCalls as Array<Record<string, unknown>>
      expect(toolCalls).toHaveLength(1)
      expect(toolCalls[0]).toMatchObject({
        id: 'call-1',
        toolName: 'novel_config',
        arguments: { field: 'title' },
        status: 'completed',
        result: '已保存',
        source: 'builtin',
      })
      // pi.system / pi.compaction 不进入 UI 消息。
      expect(JSON.stringify(conv.messages)).not.toContain('谨慎的写作助手')
      expect(JSON.stringify(conv.messages)).not.toContain('压缩摘要')
      expect(ids).toHaveLength(4)
      expect(systemId).not.toBe(ids[0])
      expect(compactionId).not.toBe(ids[3])

      expect(conv.createdAt).toBe(session!.metadata.createdAt)
      expect(conv.updatedAt).toBeGreaterThanOrEqual(1_700_000_330_000)
      expect(conv.mode).toBe('planning')
      expect(conv.modelId).toBeNull()
      expect(conv.thinkingLevel).toBeNull()
      expect(conv.assistantType).toBe('general')

      const single = await store.getConversation('conv-list-test')
      expect(single?.messages.map(m => m.content)).toEqual(['把开头改得更紧张', '正在处理\n\n最终答复'])
    } finally {
      await writer.close()
    }
    await store.close()
  })

  it('maps an errored tool result to a failed tool call', async () => {
    const projectPath = temporaryProject()
    const store = AgentConversationStore.forProject(projectPath)
    const session = await store.open('conv-tool-error', { create: true })
    await appendDurableMessages(session!, [
      userPlan('改一下', 1_700_000_400_000),
      assistantPlan([
        { type: 'toolCall', id: 'c2', name: 'mcp__search__find', arguments: {} },
      ], 1_700_000_410_000, { stopReason: 'toolUse' }),
      toolResultPlan('c2', 'mcp__search__find', '找不到资源', 1_700_000_420_000, true),
      assistantPlan([{ type: 'text', text: '工具调用失败' }], 1_700_000_430_000),
    ])
    const conv = await store.getConversation('conv-tool-error')
    expect(conv).not.toBeNull()
    expect(conv!.messages).toHaveLength(2)
    const toolCalls = conv!.messages[1].toolCalls as Array<Record<string, unknown>>
    expect(toolCalls[0]).toMatchObject({
      id: 'c2',
      toolName: 'mcp__search__find',
      status: 'failed',
      error: '找不到资源',
      result: '找不到资源',
      source: 'mcp',
    })
    await store.close()
  })

  it('derives a truncated first-message title and falls back to 新对话 when there is no user text', async () => {
    const projectPath = temporaryProject()
    const store = AgentConversationStore.forProject(projectPath)
    const longText = '这是一个超过二十四个字符的非常非常长的第一条作者消息用来测试截断'
    const long = await store.open('conv-long-title', { create: true })
    await appendDurableMessages(long!, [userPlan(longText, 1_700_000_700_000)])
    const empty = await store.open('conv-empty', { create: true })
    await appendDurableMessages(empty!, [
      assistantPlan([{ type: 'text', text: '没有作者消息' }], 1_700_000_710_000),
    ])

    const list = await store.listConversations()
    const byId = new Map(list.map(c => [c.id, c]))
    expect(byId.get('conv-long-title')?.title).toBe(`${longText.slice(0, 24)}…`)
    expect(byId.get('conv-empty')?.title).toBe('新对话')
    expect(byId.get('conv-empty')?.messages.map(m => m.role)).toEqual(['assistant'])
    await store.close()
  })

  it('restores authoritative vela config and falls back to lane config with model-profile mapping', async () => {
    const projectPath = temporaryProject()
    writeModelsConfig()
    const store = AgentConversationStore.forProject(projectPath)

    const authoritative = await store.open('conv-config', { create: true })
    await authoritative!.setValue(VELA_SESSION_CONFIG, {
      modelId: 'prof-authoritative',
      modelName: 'some-model',
      thinkingLevel: 'high',
      assistantType: 'writer',
    })
    await authoritative!.setValue(laneConfig('main'), {
      model: { provider: 'gemini', modelId: 'other-model' },
      thinkingLevel: 'low',
      activeToolNames: [],
    })
    await appendDurableMessages(authoritative!, [userPlan('配置测试', 1_700_000_800_000)])

    const laneOnly = await store.open('architect-lane-durable', { create: true })
    await laneOnly!.setValue(laneConfig('main'), {
      model: { provider: 'google', modelId: 'gemini-2.5-pro' },
      thinkingLevel: 'high',
      activeToolNames: [],
    })
    await appendDurableMessages(laneOnly!, [userPlan('按旧 lane 配置恢复', 1_700_000_810_000)])

    const list = await store.listConversations()
    const byId = new Map(list.map(c => [c.id, c]))
    expect(byId.get('conv-config')).toMatchObject({
      modelId: 'prof-authoritative',
      thinkingLevel: 'high',
      assistantType: 'writer',
    })
    // 无 vela 快照时回退 pi.lane.config；provider 模型名按 models.json 映射回 profile id。
    expect(byId.get('architect-lane-durable')).toMatchObject({
      modelId: 'prof-gemini-pro',
      thinkingLevel: 'high',
      assistantType: 'architect',
    })
    expect(byId.get('conv-config')?.messages.map(m => m.content)).toEqual(['配置测试'])
    await store.close()
  })

  it('renames a durable conversation in the sidecar index and restores it on reopen', async () => {
    const projectPath = temporaryProject()
    const store = AgentConversationStore.forProject(projectPath)
    const session = await store.open('conv-list-test', { create: true })
    expect(session).not.toBeNull()
    await appendDurableMessages(session!, [userPlan('测试首条消息作为标题', 1_700_000_900_000)])

    const listBefore = await store.listConversations()
    expect(listBefore).toHaveLength(1)
    expect(listBefore[0].title).toBe('测试首条消息作为标题')
    const updatedBefore = listBefore[0].updatedAt

    expect(await store.renameConversation('missing-conv', 'x')).toBe(false)
    expect(await store.renameConversation('conv-list-test', '自定义新标题')).toBe(true)

    const listAfter = await store.listConversations()
    expect(listAfter).toHaveLength(1)
    expect(listAfter[0].title).toBe('自定义新标题')
    // 重命名刷新索引 modifiedAt，与旧 store 追加 name 记录后的排序语义一致。
    expect(listAfter[0].updatedAt).toBeGreaterThanOrEqual(updatedBefore)

    const index = readIndex(projectPath)
    expect(index.conversations['conv-list-test'].name).toBe('自定义新标题')
    // transcript 存储里没有额外的 name 条目；名称只在侧车索引。
    const durableEntries = await readDurableConversationEntries(session!.storageDir)
    expect(durableEntries).toHaveLength(1)
    await store.close()

    const reopened = AgentConversationStore.forProject(projectPath)
    const listReopened = await reopened.listConversations()
    expect(listReopened).toHaveLength(1)
    expect(listReopened[0].title).toBe('自定义新标题')
    const reopenedSession = await reopened.open('conv-list-test')
    expect(await reopenedSession!.getName()).toBe('自定义新标题')
    await reopened.close()
  })

  it('deletes durable storage, index record and wrapper without resurrection', async () => {
    const projectPath = temporaryProject()
    const store = AgentConversationStore.forProject(projectPath)
    const session = await store.open('conv-delete', { create: true })
    await appendDurableMessages(session!, [userPlan('待删除', 1_700_000_800_000)])
    const storageDir = session!.storageDir
    expect(fs.existsSync(storageDir)).toBe(true)
    expect((await store.getConversation('conv-delete'))?.messages.map(m => m.content)).toEqual(['待删除'])

    await store.delete('conv-delete')
    expect(fs.existsSync(storageDir)).toBe(false)
    expect(readIndex(projectPath).conversations['conv-delete']).toBeUndefined()
    expect(await store.open('conv-delete')).toBeNull()
    expect(await store.getConversation('conv-delete')).toBeNull()
    expect(await store.renameConversation('conv-delete', 'x')).toBe(false)
    expect(await store.listConversations()).toEqual([])
    expect(fs.existsSync(DURABLE_ROOT(projectPath))).toBe(true)

    // 已删除会话的旧门面不能通过写 name/value 把记录复活。
    await session!.setName('还魂？')
    await session!.setValue(VELA_SESSION_CONFIG, { modelId: 'prof-x', thinkingLevel: 'low' })
    expect(readIndex(projectPath).conversations['conv-delete']).toBeUndefined()
    expect(await store.open('conv-delete')).toBeNull()
    expect(await store.listConversations()).toEqual([])
    await store.close()

    const reopened = AgentConversationStore.forProject(projectPath)
    expect(await reopened.listConversations()).toEqual([])
    expect(await reopened.open('conv-delete')).toBeNull()
    expect(await reopened.getConversation('conv-delete')).toBeNull()
    await reopened.close()
  })

  it('closed store methods behave like before and no-op instead of throwing', async () => {
    const projectPath = temporaryProject()
    const store = AgentConversationStore.forProject(projectPath)
    const session = await store.open('conv-closed', { create: true })
    await session!.setName('关闭前')
    await appendDurableMessages(session!, [userPlan('关闭前的消息', 1_700_001_000_000)])

    await store.close()
    await store.close()
    expect(await store.open('conv-closed')).toBeNull()
    expect(await store.open('conv-new', { create: true })).toBeNull()
    expect(await store.listConversations()).toEqual([])
    expect(await store.getConversation('conv-closed')).toBeNull()
    expect(await store.renameConversation('conv-closed', 'x')).toBe(false)
    await expect(store.delete('conv-closed')).resolves.toBeUndefined()
    store.forget('conv-closed')

    // 关闭后门面的只读方法仍返回最后一次快照；写入是 no-op，不能改盘或复活。
    await session!.setName('关闭后')
    await session!.setValue(VELA_SESSION_CONFIG, { modelId: 'prof-x', thinkingLevel: 'low' })
    expect(await session!.getName()).toBe('关闭前')
    expect(await session!.getValue(VELA_SESSION_CONFIG)).toBeUndefined()

    const index = readIndex(projectPath)
    expect(index.conversations['conv-closed']).toBeDefined()
    expect(index.conversations['conv-closed'].name).toBe('关闭前')
    expect(index.conversations['conv-closed'].values).toBeUndefined()
    expect(fs.existsSync(session!.storageDir)).toBe(true)
  })

  it('survives a store that cannot be written instead of failing the caller', async () => {
    const projectPath = temporaryProject()
    // 用一个文件占住 .vela/agent-durable，创建 durable 会话必然失败。
    fs.mkdirSync(path.join(projectPath, '.vela'), { recursive: true })
    fs.writeFileSync(path.join(projectPath, '.vela', DURABLE_SESSIONS_DIR), 'not a directory')
    const store = AgentConversationStore.forProject(projectPath)
    expect(await store.open('conv-1', { create: true })).toBeNull()
    expect(await store.open('conv-1')).toBeNull()
    expect(await store.listConversations()).toEqual([])
    await store.close()
  })

  it('uses a deterministic safe storage directory for ids with unsafe path characters', async () => {
    const projectPath = temporaryProject()
    const store = AgentConversationStore.forProject(projectPath)
    const durableRoot = DURABLE_ROOT(projectPath)
    const weirdId = 'architect/..\\weird:id*'
    const expectedName = safeDurableStorageDirName(weirdId)
    expect(expectedName).not.toBe(weirdId)
    expect(expectedName).not.toContain('/')
    expect(expectedName).not.toContain('\\')
    expect(expectedName).not.toContain(':')
    expect(expectedName).not.toContain('*')

    const session = await store.open(weirdId, { create: true })
    expect(session).not.toBeNull()
    expect(path.dirname(session!.storageDir)).toBe(durableRoot)
    expect(path.basename(session!.storageDir)).toBe(expectedName)
    expect(fs.existsSync(path.join(session!.storageDir, 'main.jsonl'))).toBe(true)
    expect(readIndex(projectPath).conversations[weirdId].storageDir).toBe(expectedName)

    // 点号 id 也不能逃逸到 durable 根之外。
    const dots = await store.open('..', { create: true })
    expect(dots).not.toBeNull()
    expect(path.dirname(dots!.storageDir)).toBe(durableRoot)
    expect(path.basename(dots!.storageDir)).toBe(safeDurableStorageDirName('..'))

    expect((await store.open(weirdId))!.storageDir).toBe(session!.storageDir)
    expect((await store.listConversations()).map(c => c.id).sort()).toEqual([weirdId, '..'].sort())
    await store.close()
  })
})

describe('AgentConversationStore legacy v4 migration', () => {
  it('auto-migrates a legacy v4 session (ops arrays, toolResult, config, name) into pi-durable storage', async () => {
    const projectPath = temporaryProject()
    const fixture = writeLegacySession(projectPath, {
      id: 'legacy-review-1',
      cwd: projectPath,
      createdAt: 1_700_000_000_000,
      name: '旧审稿会话',
      laneConfig: { modelId: 'gemini-3.8-flash-high', provider: 'gemini', thinkingLevel: 'high' },
      sessionConfig: {
        modelId: 'prof-review',
        modelName: 'gemini-3.8-flash-high',
        thinkingLevel: 'medium',
        assistantType: 'writer',
      },
      messages: [
        { id: 'e-1', seq: 7, role: 'user', content: '帮我审查第一章的草稿。', timestamp: 1_700_000_010_000 },
        {
          id: 'e-2',
          seq: 11,
          role: 'assistant',
          content: [
            { type: 'text', text: '好的，我先读取第一章。' },
            { type: 'toolCall', id: 'c1', name: 'novel_config', arguments: { chapter: 1 } },
          ],
          timestamp: 1_700_000_020_000,
        },
        {
          id: 'e-3',
          seq: 12,
          role: 'toolResult',
          content: '设置已读取',
          timestamp: 1_700_000_025_000,
          toolCallId: 'c1',
          toolName: 'novel_config',
          isError: false,
        },
        {
          id: 'e-4',
          seq: 13,
          role: 'assistant',
          content: [{ type: 'text', text: '审稿完成。' }],
          timestamp: 1_700_000_030_000,
        },
      ],
    })
    expect(fixture.filePath).toContain(path.join('.vela', SESSIONS_DIR, '--'))
    const rawBefore = fs.readFileSync(fixture.filePath, 'utf8')

    // 仅 listConversations 就会自动迁移；旧文件保持原样不改写。
    const store = AgentConversationStore.forProject(projectPath)
    const list = await store.listConversations()
    expect(list).toHaveLength(1)
    const conv = list[0]
    expect(conv.id).toBe('legacy-review-1')
    expect(conv.title).toBe('旧审稿会话')
    expect(conv.createdAt).toBe(1_700_000_000_000)
    expect(conv.modelId).toBe('prof-review')
    expect(conv.thinkingLevel).toBe('medium')
    expect(conv.assistantType).toBe('writer')
    expect(conv.messages.map(m => m.role)).toEqual(['user', 'assistant'])
    expect(conv.messages[0].content).toBe('帮我审查第一章的草稿。')
    expect(conv.messages[1].content).toBe('好的，我先读取第一章。\n\n审稿完成。')
    const toolCalls = conv.messages[1].toolCalls as Array<Record<string, unknown>>
    expect(toolCalls).toHaveLength(1)
    expect(toolCalls[0]).toMatchObject({
      id: 'c1',
      toolName: 'novel_config',
      arguments: { chapter: 1 },
      status: 'completed',
      result: '设置已读取',
      source: 'builtin',
    })
    expect(conv.updatedAt).toBeGreaterThanOrEqual(1_700_000_030_000)
    expect(conv.mode).toBe('planning')

    // 旧文件未被改动；durable 存储与侧车索引已生成。
    expect(fs.readFileSync(fixture.filePath, 'utf8')).toBe(rawBefore)
    const index = readIndex(projectPath)
    const record = index.conversations['legacy-review-1']
    expect(record.storageDir).toBe('legacy-review-1')
    expect(record.legacySources).toEqual([fixture.filePath])
    expect(record.values?.vela?.['session-config']).toMatchObject({
      modelId: 'prof-review',
      thinkingLevel: 'medium',
      assistantType: 'writer',
    })
    expect(record.name).toBe('旧审稿会话')
    const durableDir = path.join(DURABLE_ROOT(projectPath), 'legacy-review-1')
    expect(fs.existsSync(path.join(durableDir, 'main.jsonl'))).toBe(true)
    // 旧文件仍留在 .vela/agent-sessions 里，没有被删除或追加。
    expect(fs.existsSync(fixture.filePath)).toBe(true)

    const session = await store.open('legacy-review-1')
    expect(session).not.toBeNull()
    expect(session).toBeInstanceOf(DurableConversationSession)
    expect(session!.metadata.id).toBe('legacy-review-1')
    expect(session!.metadata.createdAt).toBe(1_700_000_000_000)
    expect(session!.metadata.cwd).toBe(projectPath)
    expect(session!.storageDir).toBe(durableDir)
    expect(await session!.getName()).toBe('旧审稿会话')
    expect(await session!.getValue(VELA_SESSION_CONFIG)).toMatchObject({
      value: { modelId: 'prof-review', thinkingLevel: 'medium', assistantType: 'writer' },
    })

    // 幂等：重复 list / getConversation / open（含新 store 实例）不会重复导入条目。
    const durableEntriesBefore = await readDurableConversationEntries(durableDir)
    expect(durableEntriesBefore).toHaveLength(4)
    expect(durableEntriesBefore.map(entry => entry.kind)).toEqual([
      'pi.user',
      'pi.assistant',
      'pi.tool-result',
      'pi.assistant',
    ])
    const mainBefore = fs.readFileSync(path.join(durableDir, 'main.jsonl'), 'utf8')
    expect((await store.listConversations())[0].messages.map(m => m.content)).toEqual(conv.messages.map(m => m.content))
    expect((await store.getConversation('legacy-review-1'))?.messages.map(m => m.role)).toEqual(['user', 'assistant'])
    await store.close()

    const reopened = AgentConversationStore.forProject(projectPath)
    const listAgain = await reopened.listConversations()
    expect(listAgain).toHaveLength(1)
    expect(listAgain[0].messages.map(m => m.content)).toEqual(conv.messages.map(m => m.content))
    expect(await readDurableConversationEntries(durableDir)).toHaveLength(4)
    expect(fs.readFileSync(path.join(durableDir, 'main.jsonl'), 'utf8')).toBe(mainBefore)
    expect(fs.readFileSync(fixture.filePath, 'utf8')).toBe(rawBefore)
    expect(readIndex(projectPath).conversations['legacy-review-1'].legacySources).toEqual([fixture.filePath])
    await reopened.close()
  })

  it('auto-migrates app-owned vela-v1 flat session files left by the previous store', async () => {
    const projectPath = temporaryProject()
    const sessionsRoot = path.join(projectPath, '.vela', SESSIONS_DIR)
    const oldFile = path.join(sessionsRoot, 'old-vela-v1.jsonl')
    const previous = await PiSession.createFile({
      filePath: oldFile,
      id: 'old-vela-v1',
      cwd: projectPath,
      createdAt: 1_700_000_950_000,
    })
    await previous.appendMessage({ role: 'user', content: '旧版新格式消息', timestamp: 1_700_000_951_000 })
    await previous.appendMessage({ role: 'assistant', content: [{ type: 'text', text: '旧版回复' }], timestamp: 1_700_000_952_000 })
    await previous.setName('旧版标题')
    await previous.setValue(VELA_SESSION_CONFIG, { modelId: 'prof-old', thinkingLevel: 'low', assistantType: 'general' })
    await previous.close()
    const rawBefore = fs.readFileSync(oldFile, 'utf8')

    const store = AgentConversationStore.forProject(projectPath)
    const list = await store.listConversations()
    expect(list).toHaveLength(1)
    expect(list[0]).toMatchObject({
      id: 'old-vela-v1',
      title: '旧版标题',
      modelId: 'prof-old',
      thinkingLevel: 'low',
      assistantType: 'general',
      createdAt: 1_700_000_950_000,
    })
    expect(list[0].messages.map(m => m.content)).toEqual(['旧版新格式消息', '旧版回复'])
    // 旧版 vela-v1 文件同样只读不改，消息与配置已迁入 durable。
    expect(fs.readFileSync(oldFile, 'utf8')).toBe(rawBefore)
    const record = readIndex(projectPath).conversations['old-vela-v1']
    expect(record.legacySources).toEqual([oldFile])
    expect(record.values?.vela?.['session-config']).toEqual({
      modelId: 'prof-old',
      thinkingLevel: 'low',
      assistantType: 'general',
    })
    expect(fs.existsSync(path.join(DURABLE_ROOT(projectPath), 'old-vela-v1', 'main.jsonl'))).toBe(true)
    await store.close()
  })

  it('restores legacy lane configuration and maps a provider model name to a profile id', async () => {
    const projectPath = temporaryProject()
    writeModelsConfig()
    const fixture = writeLegacySession(projectPath, {
      id: 'architect-legacy-lane',
      cwd: projectPath,
      laneConfig: { modelId: 'gemini-2.5-pro', provider: 'google', thinkingLevel: 'high' },
      messages: [{ id: 'e-1', seq: 1, role: 'user', content: '规划故事架构', timestamp: 1_700_000_500_000 }],
    })
    expect(fixture.filePath).toContain(SESSIONS_DIR)

    const store = AgentConversationStore.forProject(projectPath)
    const list = await store.listConversations()
    expect(list).toHaveLength(1)
    expect(list[0].modelId).toBe('prof-gemini-pro')
    expect(list[0].thinkingLevel).toBe('high')
    // 没有 vela session-config 时，助手类型从会话 id 前缀推导。
    expect(list[0].assistantType).toBe('architect')

    // 迁移后把归一化后的配置写进侧车 vela/session-config，后续水合不再依赖旧文件。
    const record = readIndex(projectPath).conversations['architect-legacy-lane']
    expect(record.values?.vela?.['session-config']).toEqual({
      modelId: 'prof-gemini-pro',
      thinkingLevel: 'high',
    })
    await store.close()
  })

  it('restores legacy name and seq order, and keeps the legacy file untouched', async () => {
    const projectPath = temporaryProject()
    const fixture = writeLegacySession(projectPath, {
      id: 'legacy-named',
      cwd: projectPath,
      createdAt: 1_700_000_400_000,
      name: '旧会话标题',
      messages: [
        { id: 'e-3', seq: 3, role: 'user', content: '第三句（最新）', timestamp: 1_700_000_403_000 },
        { id: 'e-1', seq: 1, role: 'user', content: '第一句（最早）', timestamp: 1_700_000_401_000 },
        { id: 'e-2', seq: 2, role: 'assistant', content: '第二句', timestamp: 1_700_000_402_000 },
      ],
    })
    const rawBefore = fs.readFileSync(fixture.filePath, 'utf8')

    const store = AgentConversationStore.forProject(projectPath)
    const list = await store.listConversations()
    expect(list).toHaveLength(1)
    expect(list[0].title).toBe('旧会话标题')
    expect(list[0].messages.map(m => m.content)).toEqual(['第一句（最早）', '第二句', '第三句（最新）'])
    expect(list[0].modelId).toBeNull()
    expect(list[0].thinkingLevel).toBeNull()
    expect(list[0].assistantType).toBe('general')
    expect(fs.readFileSync(fixture.filePath, 'utf8')).toBe(rawBefore)

    const session = await store.open('legacy-named')
    expect(session).not.toBeNull()
    expect(await session!.getName()).toBe('旧会话标题')
    // 重命名只更新侧车索引，旧文件仍然保持原样（不再追加 name 记录）。
    expect(await store.renameConversation('legacy-named', '重命名后的旧会话')).toBe(true)
    expect(fs.readFileSync(fixture.filePath, 'utf8')).toBe(rawBefore)
    expect(readIndex(projectPath).conversations['legacy-named'].name).toBe('重命名后的旧会话')

    await store.close()
    const reopened = AgentConversationStore.forProject(projectPath)
    const listReopened = await reopened.listConversations()
    expect(listReopened).toHaveLength(1)
    expect(listReopened[0].title).toBe('重命名后的旧会话')
    expect(listReopened[0].messages.map(m => m.content)).toEqual(['第一句（最早）', '第二句', '第三句（最新）'])
    expect(fs.readFileSync(fixture.filePath, 'utf8')).toBe(rawBefore)
    await reopened.close()
  })

  it('migrates legacy entries sorted by seq even when file ops are out of order', async () => {
    const projectPath = temporaryProject()
    writeLegacySession(projectPath, {
      id: 'legacy-order',
      cwd: projectPath,
      createdAt: 1_700_000_600_000,
      messages: [
        { id: 'e-3', seq: 3, role: 'user', content: '第三句（最新）', timestamp: 1_700_000_603_000 },
        { id: 'e-1', seq: 1, role: 'user', content: '第一句（最早）', timestamp: 1_700_000_601_000 },
        { id: 'e-2', seq: 2, role: 'assistant', content: '第二句', timestamp: 1_700_000_602_000 },
      ],
    })

    const store = AgentConversationStore.forProject(projectPath)
    const conv = (await store.listConversations())[0]
    expect(conv.title).toBe('第一句（最早）')
    expect(conv.messages.map(m => m.content)).toEqual(['第一句（最早）', '第二句', '第三句（最新）'])
    await store.close()
  })

  it('migrates legacy assistant messages that lack api/provider/model/usage metadata', async () => {
    const projectPath = temporaryProject()
    writeLegacySession(projectPath, {
      id: 'legacy-minimal',
      cwd: projectPath,
      laneConfig: { modelId: 'some-model', provider: 'openai', thinkingLevel: 'low' },
      messages: [
        { id: 'e-1', seq: 1, role: 'user', content: [{ type: 'text', text: '你好' }], timestamp: 1_700_000_650_000 },
        { id: 'e-2', seq: 2, role: 'assistant', content: [{ type: 'text', text: '你好，作者。' }], timestamp: 1_700_000_651_000 },
      ],
    })
    const store = AgentConversationStore.forProject(projectPath)
    const conv = (await store.listConversations())[0]
    expect(conv.messages.map(m => m.content)).toEqual(['你好', '你好，作者。'])
    const entries = await readDurableConversationEntries(path.join(DURABLE_ROOT(projectPath), 'legacy-minimal'))
    const assistant = entries.find(entry => entry.kind === 'pi.assistant')
    expect(assistant).toBeDefined()
    const message = assistant!.model![0] as unknown as Record<string, unknown>
    expect(message).toMatchObject({
      role: 'assistant',
      api: 'legacy',
      provider: 'openai',
      model: 'some-model',
      stopReason: 'stop',
      timestamp: 1_700_000_651_000,
    })
    expect(message.usage).toEqual({
      input: 0,
      output: 0,
      cacheRead: 0,
      cacheWrite: 0,
      totalTokens: 0,
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
    })
    await store.close()
  })

  it('deletes a migrated legacy session and its durable storage without resurrecting it', async () => {
    const projectPath = temporaryProject()
    const fixture = writeLegacySession(projectPath, {
      id: 'legacy-delete',
      cwd: projectPath,
      messages: [{ id: 'e-1', seq: 1, role: 'user', content: '待删除', timestamp: 1_700_000_800_000 }],
    })
    const store = AgentConversationStore.forProject(projectPath)
    expect(await store.listConversations()).toHaveLength(1)
    const durableDir = path.join(DURABLE_ROOT(projectPath), 'legacy-delete')
    expect(fs.existsSync(durableDir)).toBe(true)

    await store.delete('legacy-delete')
    expect(fs.existsSync(fixture.filePath)).toBe(false)
    expect(fs.existsSync(durableDir)).toBe(false)
    expect(readIndex(projectPath).conversations['legacy-delete']).toBeUndefined()
    expect(await store.listConversations()).toEqual([])
    expect(await store.open('legacy-delete')).toBeNull()
    expect(await store.getConversation('legacy-delete')).toBeNull()
    await store.close()

    const reopened = AgentConversationStore.forProject(projectPath)
    expect(await reopened.listConversations()).toEqual([])
    expect(await reopened.open('legacy-delete')).toBeNull()
    expect(await reopened.open('legacy-delete', { create: true })).not.toBeNull()
    expect((await reopened.listConversations()).map(c => c.id)).toEqual(['legacy-delete'])
    await reopened.close()
  })

  it('deletes an un-migrated legacy session directly as well', async () => {
    const projectPath = temporaryProject()
    const fixture = writeLegacySession(projectPath, {
      id: 'legacy-direct-delete',
      cwd: projectPath,
      messages: [{ id: 'e-1', seq: 1, role: 'user', content: '直接删除', timestamp: 1_700_000_850_000 }],
    })
    const store = AgentConversationStore.forProject(projectPath)
    await store.delete('legacy-direct-delete')
    expect(fs.existsSync(fixture.filePath)).toBe(false)
    expect(await store.listConversations()).toEqual([])
    expect(await store.open('legacy-direct-delete')).toBeNull()
    await store.close()
  })

  it('lists both durable and legacy sessions newest first, auto-migrating the legacy ones', async () => {
    const projectPath = temporaryProject()
    const legacy = writeLegacySession(projectPath, {
      id: 'legacy-old',
      cwd: projectPath,
      createdAt: 1_600_000_000_000,
      messages: [{ id: 'le-1', seq: 1, role: 'user', content: '旧会话', timestamp: 1_600_000_000_500 }],
    })
    const oldDate = new Date(1_600_000_000_000)
    fs.utimesSync(legacy.filePath, oldDate, oldDate)

    const store = AgentConversationStore.forProject(projectPath)
    const session = await store.open('new-durable', { create: true })
    await appendDurableMessages(session!, [userPlan('新会话', Date.now())])

    const list = await store.listConversations()
    expect(list.map(c => c.id)).toEqual(['new-durable', 'legacy-old'])
    expect(list[0].title).toBe('新会话')
    expect(list[1].title).toBe('旧会话')
    expect((await store.getConversation('legacy-old'))?.messages.map(m => m.content)).toEqual(['旧会话'])
    expect((await store.getConversation('new-durable'))?.messages.map(m => m.content)).toEqual(['新会话'])
    // 旧会话已经迁入 durable 存储，但旧目录与旧文件保持原样。
    expect(fs.existsSync(legacy.filePath)).toBe(true)
    expect(fs.existsSync(path.join(DURABLE_ROOT(projectPath), 'legacy-old', 'main.jsonl'))).toBe(true)
    expect(fs.existsSync(path.join(DURABLE_ROOT(projectPath), 'new-durable', 'main.jsonl'))).toBe(true)
    await store.close()
  })

  it('uses the latest of index modifiedAt/createdAt, migration mtime and last message time for updatedAt', async () => {
    const projectPath = temporaryProject()
    const messageWins = writeLegacySession(projectPath, {
      id: 'legacy-updated-message',
      cwd: projectPath,
      createdAt: 1_700_000_000_000,
      messages: [{ id: 'e-1', seq: 1, role: 'user', content: '最后一条消息更晚', timestamp: 1_700_000_050_000 }],
    })
    const olderDate = new Date(1_700_000_010_000)
    fs.utimesSync(messageWins.filePath, olderDate, olderDate)

    const mtimeWins = writeLegacySession(projectPath, {
      id: 'legacy-updated-mtime',
      cwd: projectPath,
      createdAt: 1_700_000_000_000,
      messages: [{ id: 'e-2', seq: 1, role: 'user', content: '文件写入时间更晚', timestamp: 1_700_000_020_000 }],
    })
    const newerDate = new Date(1_700_000_090_000)
    fs.utimesSync(mtimeWins.filePath, newerDate, newerDate)

    const store = AgentConversationStore.forProject(projectPath)
    const byId = new Map((await store.listConversations()).map(c => [c.id, c]))
    expect(byId.get('legacy-updated-message')?.updatedAt).toBe(1_700_000_050_000)
    expect(byId.get('legacy-updated-mtime')?.updatedAt).toBe(fs.statSync(mtimeWins.filePath).mtimeMs)
    expect(byId.get('legacy-updated-mtime')?.updatedAt).toBeGreaterThanOrEqual(1_700_000_090_000)

    // durable 会话：index.modifiedAt 之外，最后一条消息的时间也会参与 updatedAt。
    const durable = await store.open('durable-future-message', { create: true })
    const futureTimestamp = Date.now() + 5_000_000
    await appendDurableMessages(durable!, [userPlan('未来的消息时间', futureTimestamp)])
    const list = await store.listConversations()
    const durableConv = list.find(c => c.id === 'durable-future-message')
    expect(durableConv?.updatedAt).toBeGreaterThanOrEqual(futureTimestamp)
    await store.close()
  })
})

function userMessage(content: string, timestamp = Date.now()): AgentMessage {
  return { role: 'user', content, timestamp }
}

async function appendToSession(session: PiSession, message: unknown): Promise<void> {
  const branch = await session.branch('main')
  expect(branch).toBeDefined()
  await branch!.appendMessage(message)
}

async function entriesOf(session: PiSession): Promise<PiSessionEntry[]> {
  const branch = await session.branch('main')
  return (await branch?.findEntries({ order: 'oldestFirst' })) ?? []
}

describe('pi-durable entry mapping', () => {
  it('maps durable message entries in order and ignores non-message kinds', () => {
    const fallback = 1_700_000_000_000
    const entries = [
      {
        id: 7,
        conversationId: 1,
        kind: 'pi.system',
        model: [{ role: 'system', content: 'prompt', timestamp: fallback }],
      },
      {
        id: 8,
        conversationId: 1,
        kind: 'pi.user',
        model: [{ role: 'user', content: '你好', timestamp: fallback + 10 }],
      },
      {
        id: 9,
        conversationId: 1,
        kind: 'pi.assistant',
        model: [{ role: 'assistant', content: [{ type: 'text', text: '在' }], timestamp: fallback + 20 }],
      },
      {
        id: 10,
        conversationId: 1,
        kind: 'pi.compaction',
        model: [{ role: 'user', content: '摘要', timestamp: fallback + 25 }],
      },
      {
        id: 11,
        conversationId: 1,
        kind: 'pi.tool-result',
        model: [{ role: 'toolResult', toolCallId: 'c1', toolName: 'read', content: [], isError: false, timestamp: fallback + 30 }],
        data: { diagnostics: [] },
      },
      {
        id: 12,
        conversationId: 1,
        kind: 'pi.reset',
        model: [{ role: 'user', content: 'handoff', timestamp: fallback + 35 }],
      },
    ] as unknown as EntryRecord[]

    const legacy = durableEntriesToLegacyEntries(entries, fallback)
    expect(legacy.map(entry => entry.id)).toEqual(['8', '9', '11'])
    expect(legacy.map(entry => entry.seq)).toEqual([0, 1, 2])
    expect(legacy.map(entry => entry.timestamp)).toEqual([fallback + 10, fallback + 20, fallback + 30])
    expect(legacy.map(entry => (entry.message as { role?: unknown }).role)).toEqual(['user', 'assistant', 'toolResult'])

    const folded = foldEntriesToMessages(legacy)
    expect(folded.map(message => message.role)).toEqual(['user', 'assistant'])
    expect(folded[0].content).toBe('你好')
  })

  it('uses the fallback timestamp when a durable message has no timestamp', () => {
    const entries = [
      { id: 21, conversationId: 1, kind: 'pi.user', model: [{ role: 'user', content: '无时间戳' }] },
    ] as unknown as EntryRecord[]
    const legacy = durableEntriesToLegacyEntries(entries, 1_700_000_123_000)
    expect(legacy[0].timestamp).toBe(1_700_000_123_000)
    expect(foldEntriesToMessages(legacy)[0].createdAt).toBe(1_700_000_123_000)
  })

  it('normalizes legacy messages into complete durable message plans', () => {
    const entries: PiSessionEntry[] = [
      {
        id: 'u',
        seq: 1,
        timestamp: 1_700_000_000_000,
        type: 'message',
        message: userMessage('写大纲') as unknown as AgentMessage,
      },
      {
        id: 'a',
        seq: 2,
        timestamp: 1_700_000_001_000,
        type: 'message',
        message: {
          role: 'assistant',
          content: [
            { type: 'text', text: '正在处理' },
            { type: 'toolCall', id: 'c1', name: 'novel_config', arguments: { x: 1 } },
          ],
          timestamp: 1_700_000_001_000,
        } as unknown as AgentMessage,
      },
      {
        id: 't',
        seq: 3,
        timestamp: 1_700_000_002_000,
        type: 'message',
        message: {
          role: 'tool',
          toolCallId: 'c1',
          toolName: 'novel_config',
          content: [{ type: 'text', text: 'ok' }],
          isError: false,
          timestamp: 1_700_000_002_000,
        } as unknown as AgentMessage,
      },
      {
        id: 'sys',
        seq: 4,
        timestamp: 1_700_000_003_000,
        type: 'message',
        message: { role: 'system', content: 'ignore', timestamp: 1_700_000_003_000 } as unknown as AgentMessage,
      },
    ]

    const plans = legacyEntriesToDurablePlans(entries, {
      fallbackTimestamp: 1_700_000_000_000,
      modelHint: { provider: 'openai', modelId: 'gpt-test' },
    })
    expect(plans.map(plan => plan.kind)).toEqual(['user', 'assistant', 'toolResult'])

    const user = plans[0].message as UserMessage
    expect(user).toMatchObject({ role: 'user', content: '写大纲', timestamp: 1_700_000_000_000 })

    const assistant = plans[1].message as AssistantMessage
    expect(assistant).toMatchObject({
      role: 'assistant',
      api: 'legacy',
      provider: 'openai',
      model: 'gpt-test',
      stopReason: 'toolUse',
      timestamp: 1_700_000_001_000,
    })
    expect(assistant.content).toEqual([
      { type: 'text', text: '正在处理' },
      { type: 'toolCall', id: 'c1', name: 'novel_config', arguments: { x: 1 } },
    ])
    expect(assistant.usage).toMatchObject({ input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0 })

    const toolResult = plans[2].message as ToolResultMessage
    expect(toolResult).toMatchObject({
      role: 'toolResult',
      toolCallId: 'c1',
      toolName: 'novel_config',
      isError: false,
      timestamp: 1_700_000_002_000,
    })
    expect(toolResult.content).toEqual([{ type: 'text', text: 'ok' }])
  })
})

describe('MemorySessionRepo', () => {
  it('creates in-memory sessions with the same PiSession and branch API', async () => {
    const repo = new MemorySessionRepo({ now: () => 1_700_000_900_000 })
    const session = await repo.create({ id: 'mem-1', cwd: '/project' })
    expect(session.metadata).toMatchObject({
      id: 'mem-1',
      cwd: '/project',
      createdAt: 1_700_000_900_000,
      modifiedAt: 1_700_000_900_000,
    })

    const branch = await session.branch('main')
    expect(branch).toBeDefined()
    expect(await branch!.findEntries({ order: 'oldestFirst' })).toEqual([])
    expect(await session.branch('other')).toBeUndefined()

    await branch!.appendMessage(userMessage('第一条', 1_700_000_901_000))
    await session.appendMessage(userMessage('第二条', 1_700_000_902_000))
    await session.setName('内存会话')
    await session.setValue(VELA_SESSION_CONFIG, { modelId: 'prof-mem', thinkingLevel: 'low', assistantType: 'general' })

    const oldest = await branch!.findEntries({ order: 'oldestFirst' })
    expect(oldest.map(entry => (entry.message as { content?: unknown }).content)).toEqual(['第一条', '第二条'])
    expect(oldest.map(entry => entry.seq)).toEqual([1, 2])
    // 默认 newestFirst 与旧 harness 一致；fold 引擎两种顺序都接受。
    const newest = await branch!.findEntries()
    expect(newest.map(entry => (entry.message as { content?: unknown }).content)).toEqual(['第二条', '第一条'])
    expect(await session.getName()).toBe('内存会话')
    expect(await session.getValue(VELA_SESSION_CONFIG)).toEqual({
      value: { modelId: 'prof-mem', thinkingLevel: 'low', assistantType: 'general' },
    })

    expect(await repo.open('mem-1')).toBe(session)
    expect(await repo.open({ id: 'mem-1' })).toBe(session)
    expect(await repo.open('missing')).toBeUndefined()
    expect((await repo.list()).map(metadata => metadata.id)).toContain('mem-1')
    expect(await repo.create({ id: 'mem-2' })).not.toBe(session)
    await expect(repo.create({ id: 'mem-1' })).rejects.toThrow()

    await repo.delete('mem-1')
    expect(await repo.open('mem-1')).toBeUndefined()
    await repo.close()
    await expect(repo.create({ id: 'mem-3' })).rejects.toThrow()
  })

  it('exposes InMemoryPiSessionRepo as an alias of MemorySessionRepo', async () => {
    const repo = new InMemoryPiSessionRepo()
    expect(repo).toBeInstanceOf(MemorySessionRepo)
    const session = await repo.create({ id: 'alias-1' })
    await appendToSession(session, userMessage('别名会话'))
    expect((await entriesOf(session)).length).toBe(1)
    await repo.close()
  })
})

describe('foldEntriesToMessages', () => {
  it('folds raw entries into UI messages with toolCalls', () => {
    const entries: PiSessionEntry[] = [
      {
        id: 'e-1',
        seq: 1,
        timestamp: 1000,
        type: 'message',
        message: {
          role: 'user',
          content: [{ type: 'text', text: '写大纲' }],
          timestamp: 1000,
        } as unknown as AgentMessage,
      },
      {
        id: 'e-2',
        seq: 2,
        timestamp: 1100,
        type: 'message',
        message: {
          role: 'assistant',
          content: [
            { type: 'text', text: '正在处理' },
            { type: 'toolCall', id: 'c1', name: 'novel_config', arguments: {} },
          ],
          timestamp: 1100,
        } as unknown as AgentMessage,
      },
      {
        id: 'e-3',
        seq: 3,
        timestamp: 1200,
        type: 'message',
        message: {
          role: 'toolResult',
          toolCallId: 'c1',
          toolName: 'novel_config',
          content: [{ type: 'text', text: 'ok' }],
          isError: false,
          timestamp: 1200,
        } as unknown as AgentMessage,
      },
    ]

    const folded = foldEntriesToMessages(entries)
    expect(folded).toHaveLength(2)
    expect(folded[0].role).toBe('user')
    expect(folded[0].content).toBe('写大纲')
    expect(folded[1].role).toBe('assistant')
    expect(folded[1].content).toContain('正在处理')
    const toolCalls = folded[1].toolCalls as Array<Record<string, unknown>>
    expect(toolCalls).toHaveLength(1)
    expect(toolCalls[0].toolName).toBe('novel_config')
    expect(toolCalls[0].status).toBe('completed')
  })

  it('restores only the author text from messages that persist the app-context block', () => {
    const entries: PiSessionEntry[] = [
      {
        id: 'e-1',
        seq: 1,
        timestamp: 1000,
        type: 'message',
        message: { role: 'user', content: WRAPPED_AUTHOR_MESSAGE, timestamp: 1000 } as unknown as AgentMessage,
      },
    ]

    const folded = foldEntriesToMessages(entries)
    expect(folded[0].content).toBe('把开头改得更紧张')
    expect(folded[0].content).not.toContain('system_context')
  })

  it('strictly preserves chronological order (oldest first) even if entries are passed newest first', () => {
    const reversedEntries: PiSessionEntry[] = [
      {
        id: 'e-3',
        seq: 3,
        timestamp: 3000,
        type: 'message',
        message: { role: 'assistant', content: [{ type: 'text', text: '第三句（最新）' }] } as unknown as AgentMessage,
      },
      {
        id: 'e-2',
        seq: 2,
        timestamp: 2000,
        type: 'message',
        message: { role: 'user', content: [{ type: 'text', text: '第二句' }] } as unknown as AgentMessage,
      },
      {
        id: 'e-1',
        seq: 1,
        timestamp: 1000,
        type: 'message',
        message: { role: 'user', content: [{ type: 'text', text: '第一句（最早）' }] } as unknown as AgentMessage,
      },
    ]

    const folded = foldEntriesToMessages(reversedEntries)
    expect(folded).toHaveLength(3)
    expect(folded[0].content).toBe('第一句（最早）')
    expect(folded[1].content).toBe('第二句')
    expect(folded[2].content).toBe('第三句（最新）')
  })
})
