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
  AgentConversationStore,
  DURABLE_INDEX_FILE,
  DURABLE_INDEX_VERSION,
  DURABLE_SESSIONS_DIR,
  DurableConversationSession,
  durableEntriesToSessionEntries,
  foldEntriesToMessages,
  readDurableConversationEntries,
  safeDurableStorageDirName,
  type DurableConversationIndexFile,
  type DurableMessagePlan,
  type PiSessionEntry,
} from '../../../../../electron/pi/agent-conversation-store'
import { AGENT_LANE_NAME } from '../../../../../electron/pi/agent-conversation/session-entry'
import { VELA_SESSION_CONFIG } from '../../../../../electron/pi/agent-session'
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
 * 用真实的 pi-durable 可写会话运行器往一个会话的存储目录追加条目，模拟 AgentSession 的写入路径。
 * 调用方负责 close()；也可以在 close 前调用 store.listConversations() 验证并发只读读取。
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


function laneConfig(name: string = AGENT_LANE_NAME): { namespace: string; key: string } {
  return { namespace: 'pi.lane.config', key: name }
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

    // 每个会话一个独立的 pi-durable JSONL 目录。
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

    // 传 undefined 删除某个 value。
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
    // 重命名刷新索引 modifiedAt。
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

  it('打开项目时忽略残留的旧会话目录，不会把其中的文件导入 durable 存储', async () => {
    const projectPath = temporaryProject()
    const leftoverDir = path.join(projectPath, '.vela', 'agent-sessions', '--legacy--')
    fs.mkdirSync(leftoverDir, { recursive: true })
    const leftoverFile = path.join(leftoverDir, '2026-09-18T07-05-20-090Z_legacy-conv.jsonl')
    fs.writeFileSync(leftoverFile, '{"v":4,"kind":"header","id":"legacy-conv"}\n', 'utf8')
    const leftoverBefore = fs.readFileSync(leftoverFile, 'utf8')

    const store = AgentConversationStore.forProject(projectPath)
    expect(await store.listConversations()).toEqual([])
    expect(await store.open('legacy-conv')).toBeNull()
    expect(await store.getConversation('legacy-conv')).toBeNull()
    expect(fs.readFileSync(leftoverFile, 'utf8')).toBe(leftoverBefore)
    expect(fs.existsSync(path.join(DURABLE_ROOT(projectPath), DURABLE_INDEX_FILE))).toBe(false)
    await store.close()
  })

  it('侧车索引里残留的旧迁移来源字段会被忽略，已保存的 durable 会话仍能列出', async () => {
    const projectPath = temporaryProject()
    const store = AgentConversationStore.forProject(projectPath)
    const session = await store.open('conv-legacy-index', { create: true })
    await appendDurableMessages(session!, [userPlan('已迁入 durable 的会话', 1_700_000_200_000)])
    await store.close()

    const indexFile = path.join(DURABLE_ROOT(projectPath), DURABLE_INDEX_FILE)
    const index = JSON.parse(fs.readFileSync(indexFile, 'utf8')) as DurableConversationIndexFile & {
      conversations: Record<string, DurableConversationIndexFile['conversations'][string] & { legacySources?: string[] }>
    }
    index.conversations['conv-legacy-index'].legacySources = ['/legacy/old.jsonl']
    fs.writeFileSync(indexFile, JSON.stringify(index, null, 2) + '\n', 'utf8')

    const reopened = AgentConversationStore.forProject(projectPath)
    const list = await reopened.listConversations()
    expect(list).toHaveLength(1)
    expect(list[0].id).toBe('conv-legacy-index')
    expect(list[0].messages.map(message => message.content)).toEqual(['已迁入 durable 的会话'])
    await reopened.close()
  })

  it('会话更新时间取索引修改时间与最后一条消息时间中的较晚者', async () => {
    const projectPath = temporaryProject()
    const store = AgentConversationStore.forProject(projectPath)
    const durable = await store.open('durable-future-message', { create: true })
    const futureTimestamp = Date.now() + 5_000_000
    await appendDurableMessages(durable!, [userPlan('未来的消息时间', futureTimestamp)])
    const list = await store.listConversations()
    const durableConv = list.find(c => c.id === 'durable-future-message')
    expect(durableConv?.updatedAt).toBeGreaterThanOrEqual(futureTimestamp)
    await store.close()
  })
})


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

    const mapped = durableEntriesToSessionEntries(entries, fallback)
    expect(mapped.map(entry => entry.id)).toEqual(['8', '9', '11'])
    expect(mapped.map(entry => entry.seq)).toEqual([0, 1, 2])
    expect(mapped.map(entry => entry.timestamp)).toEqual([fallback + 10, fallback + 20, fallback + 30])
    expect(mapped.map(entry => (entry.message as { role?: unknown }).role)).toEqual(['user', 'assistant', 'toolResult'])

    const folded = foldEntriesToMessages(mapped)
    expect(folded.map(message => message.role)).toEqual(['user', 'assistant'])
    expect(folded[0].content).toBe('你好')
  })

  it('uses the fallback timestamp when a durable message has no timestamp', () => {
    const entries = [
      { id: 21, conversationId: 1, kind: 'pi.user', model: [{ role: 'user', content: '无时间戳' }] },
    ] as unknown as EntryRecord[]
    const mapped = durableEntriesToSessionEntries(entries, 1_700_000_123_000)
    expect(mapped[0].timestamp).toBe(1_700_000_123_000)
    expect(foldEntriesToMessages(mapped)[0].createdAt).toBe(1_700_000_123_000)
  })
})


describe('foldEntriesToMessages', () => {
  it('folds raw entries into interface messages with toolCalls', () => {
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
