import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'
import type { AgentMessage } from '@earendil-works/pi-agent-core'

import {
  AGENT_LANE_NAME,
  AgentConversationStore,
  InMemoryPiSessionRepo,
  MemorySessionRepo,
  PiSession,
  VELA_SESSION_CONFIG,
  foldEntriesToMessages,
  laneConfig,
  type PiSessionEntry,
} from '../agent-conversation-store'
import { MODELS_CONFIG_PATH } from '../../utils/config-utils'

const roots: string[] = []

function temporaryProject(): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'vela-agent-sessions-'))
  roots.push(root)
  return root
}

afterEach(() => {
  for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true })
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

function readJsonl(filePath: string): Array<Record<string, unknown>> {
  return fs.readFileSync(filePath, 'utf8')
    .split(/\r?\n/)
    .filter(line => line.trim().length > 0)
    .map(line => JSON.parse(line) as Record<string, unknown>)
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
 * 其余逐行单 op（entry / value / list 形状与 `D:\novel_document\...` 实例一致）。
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
  const dir = path.join(projectPath, '.vela', 'agent-sessions', encodedCwd)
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

describe('AgentConversationStore', () => {
  it('creates a session inside the project file tree and reopens the same file', async () => {
    const projectPath = temporaryProject()
    const store = AgentConversationStore.forProject(projectPath)
    const session = await store.open('conv-1', { create: true })
    expect(session).not.toBeNull()
    expect(session!.metadata.id).toBe('conv-1')
    expect(session!.metadata.cwd).toBe(projectPath)
    expect(session!.metadata.modifiedAt).toBeGreaterThanOrEqual(session!.metadata.createdAt)

    // 即使还没有任何条目，main 分支也返回分支对象。
    const emptyBranch = await session!.branch('main')
    expect(emptyBranch).toBeDefined()
    expect(await emptyBranch!.findEntries({ order: 'oldestFirst' })).toEqual([])
    expect(await session!.branch('other')).toBeUndefined()

    await emptyBranch!.appendMessage(userMessage('看看第三章', 1_700_000_100_000))
    await store.close()

    // 存档落在项目 .vela/agent-sessions/<id>.jsonl。
    const filePath = path.join(projectPath, '.vela', 'agent-sessions', 'conv-1.jsonl')
    expect(fs.existsSync(filePath)).toBe(true)
    const records = readJsonl(filePath)
    expect(records[0]).toMatchObject({
      kind: 'header',
      format: 'vela-agent-session',
      version: 1,
      id: 'conv-1',
      cwd: projectPath,
    })
    expect(records[1]).toMatchObject({ kind: 'entry', type: 'message', timestamp: 1_700_000_100_000, seq: 1 })
    expect((records[1].message as Record<string, unknown>).content).toBe('看看第三章')

    const reopened = AgentConversationStore.forProject(projectPath)
    const again = await reopened.open('conv-1')
    expect(again).not.toBeNull()
    expect(again!.metadata.id).toBe('conv-1')
    expect(again!.metadata.cwd).toBe(projectPath)
    expect(again!.metadata.createdAt).toBe(session!.metadata.createdAt)
    const entries = await entriesOf(again!)
    expect(entries.map(entry => entry.type)).toEqual(['message'])
    expect(entries).toHaveLength(1)
    expect((entries[0].message as { content?: unknown }).content).toBe('看看第三章')
    await reopened.close()
  })

  it('returns null for a conversation that was never stored', async () => {
    const store = AgentConversationStore.forProject(temporaryProject())
    expect(await store.open('missing')).toBeNull()
    expect(await store.getConversation('missing')).toBeNull()
    await store.close()
  })

  it('forgets a closed session so it can be reopened from disk', async () => {
    const projectPath = temporaryProject()
    const store = AgentConversationStore.forProject(projectPath)
    const session = await store.open('conv-1', { create: true })
    await appendToSession(session!, userMessage('第一轮'))
    await session!.close()
    store.forget('conv-1')

    const reopened = await store.open('conv-1')
    expect(reopened).not.toBeNull()
    expect(reopened).not.toBe(session)
    expect((await entriesOf(reopened!)).length).toBe(1)

    // 即使调用方忘了 forget，关闭后再次 open 也会自动从磁盘重开而不是返回已关闭对象。
    await reopened!.close()
    const third = await store.open('conv-1')
    expect(third).not.toBeNull()
    expect(third).not.toBe(reopened)
    expect((await entriesOf(third!)).length).toBe(1)
    await store.close()
  })

  it('deletes the stored session with the conversation', async () => {
    const projectPath = temporaryProject()
    const store = AgentConversationStore.forProject(projectPath)
    const session = await store.open('conv-1', { create: true })
    await appendToSession(session!, userMessage('hi'))
    const filePath = path.join(projectPath, '.vela', 'agent-sessions', 'conv-1.jsonl')
    expect(fs.existsSync(filePath)).toBe(true)

    await store.delete('conv-1')
    expect(fs.existsSync(filePath)).toBe(false)
    expect(await store.open('conv-1')).toBeNull()
    expect(fs.existsSync(path.join(projectPath, '.vela', 'agent-sessions'))).toBe(true)
    await store.close()
  })

  it('survives a store that cannot be written instead of failing the caller', async () => {
    const projectPath = temporaryProject()
    // 用一个文件占住 .vela/agent-sessions，打开会话必然失败。
    fs.mkdirSync(path.join(projectPath, '.vela'), { recursive: true })
    fs.writeFileSync(path.join(projectPath, '.vela', 'agent-sessions'), 'not a directory')
    const store = AgentConversationStore.forProject(projectPath)
    expect(await store.open('conv-1', { create: true })).toBeNull()
    await store.close()
  })

  it('persists values and names on a new session and restores them after reopening', async () => {
    const projectPath = temporaryProject()
    const store = AgentConversationStore.forProject(projectPath)
    const session = await store.open('conv-values', { create: true })
    expect(await session!.getName()).toBeUndefined()
    expect(await session!.getValue(VELA_SESSION_CONFIG)).toBeUndefined()

    const modifiedBefore = session!.metadata.modifiedAt ?? 0
    await session!.setValue(VELA_SESSION_CONFIG, { modelId: 'prof-1', thinkingLevel: 'high', assistantType: 'writer' })
    await session!.setName('我的会话')
    await appendToSession(session!, userMessage('第一轮', 1_700_000_200_000))
    expect(await session!.getName()).toBe('我的会话')
    expect(await session!.getValue(VELA_SESSION_CONFIG)).toEqual({
      value: { modelId: 'prof-1', thinkingLevel: 'high', assistantType: 'writer' },
    })
    // 任意 `{ namespace, key }` 地址同样可读写，不存在的地址返回 undefined。
    await session!.setValue(laneConfig(AGENT_LANE_NAME), { thinkingLevel: 'low' })
    expect((await session!.getValue(laneConfig(AGENT_LANE_NAME)))?.value).toEqual({ thinkingLevel: 'low' })
    expect(await session!.getValue({ namespace: 'missing', key: 'x' })).toBeUndefined()
    expect(session!.metadata.modifiedAt).toBeGreaterThanOrEqual(modifiedBefore)
    await store.close()

    const reopened = AgentConversationStore.forProject(projectPath)
    const again = await reopened.open('conv-values')
    expect(again).not.toBeNull()
    expect(await again!.getName()).toBe('我的会话')
    expect(await again!.getValue(VELA_SESSION_CONFIG)).toEqual({
      value: { modelId: 'prof-1', thinkingLevel: 'high', assistantType: 'writer' },
    })
    expect((await entriesOf(again!)).length).toBe(1)
    await reopened.close()
  })

  it('lists and hydrates a conversation, stripping the app-context block from the author message', async () => {
    const projectPath = temporaryProject()
    const store = AgentConversationStore.forProject(projectPath)
    const session = await store.open('conv-list-test', { create: true })
    await appendToSession(session!, userMessage(WRAPPED_AUTHOR_MESSAGE, 1_700_000_300_000))
    await appendToSession(session!, {
      role: 'assistant',
      content: [{ type: 'text', text: '好的，我会更紧张。' }],
      timestamp: 1_700_000_310_000,
    })

    const list = await store.listConversations()
    expect(list).toHaveLength(1)
    const conv = list[0]
    expect(conv.id).toBe('conv-list-test')
    expect(conv.title).toBe('把开头改得更紧张')
    expect(conv.messages.map(m => m.role)).toEqual(['user', 'assistant'])
    expect(conv.messages[0].content).toBe('把开头改得更紧张')
    expect(conv.messages[0].content).not.toContain('system_context')
    expect(conv.messages[1].content).toBe('好的，我会更紧张。')
    expect(conv.createdAt).toBe(session!.metadata.createdAt)
    expect(conv.updatedAt).toBeGreaterThanOrEqual(1_700_000_310_000)
    expect(conv.mode).toBe('planning')
    expect(conv.modelId).toBeNull()
    expect(conv.thinkingLevel).toBeNull()
    expect(conv.assistantType).toBe('general')
    await store.close()
  })

  it('restores the authoritative model configuration written through VELA_SESSION_CONFIG', async () => {
    const projectPath = temporaryProject()
    const store = AgentConversationStore.forProject(projectPath)
    const session = await store.open('conv-config', { create: true })
    await session!.setValue(VELA_SESSION_CONFIG, {
      modelId: 'prof-authoritative',
      modelName: 'some-model',
      thinkingLevel: 'high',
      assistantType: 'writer',
    })
    // 同时存在旧 lane 配置时，VELA_SESSION_CONFIG 仍然优先。
    await session!.setValue(laneConfig('main'), {
      model: { provider: 'gemini', modelId: 'other-model' },
      thinkingLevel: 'low',
      activeToolNames: [],
    })
    await appendToSession(session!, userMessage('配置测试'))

    const list = await store.listConversations()
    expect(list).toHaveLength(1)
    expect(list[0].modelId).toBe('prof-authoritative')
    expect(list[0].thinkingLevel).toBe('high')
    expect(list[0].assistantType).toBe('writer')
    await store.close()
  })

  it('derives a truncated first-message title and falls back to 新对话 when there is no user text', async () => {
    const projectPath = temporaryProject()
    const store = AgentConversationStore.forProject(projectPath)
    const longText = '这是一个超过二十四个字符的非常非常长的第一条作者消息用来测试截断'
    const long = await store.open('conv-long-title', { create: true })
    await appendToSession(long!, userMessage(longText, 1_700_000_700_000))
    const empty = await store.open('conv-empty', { create: true })
    await appendToSession(empty!, {
      role: 'assistant',
      content: [{ type: 'text', text: '没有作者消息' }],
      timestamp: 1_700_000_710_000,
    })

    const list = await store.listConversations()
    const byId = new Map(list.map(c => [c.id, c]))
    expect(byId.get('conv-long-title')?.title).toBe(`${longText.slice(0, 24)}…`)
    expect(byId.get('conv-empty')?.title).toBe('新对话')
    expect(byId.get('conv-empty')?.messages.map(m => m.role)).toEqual(['assistant'])
    await store.close()
  })

  it('renames a new conversation, persists the name record and restores it on reopen', async () => {
    const projectPath = temporaryProject()
    const store = AgentConversationStore.forProject(projectPath)
    const session = await store.open('conv-list-test', { create: true })
    expect(session).not.toBeNull()
    await appendToSession(session!, userMessage('测试首条消息作为标题'))

    // 默认标题提取首条消息
    const listBefore = await store.listConversations()
    expect(listBefore).toHaveLength(1)
    expect(listBefore[0].title).toBe('测试首条消息作为标题')

    // 重命名
    expect(await store.renameConversation('missing-conv', 'x')).toBe(false)
    const renameOk = await store.renameConversation('conv-list-test', '自定义新标题')
    expect(renameOk).toBe(true)

    // 再次列出，标题已更新
    const listAfter = await store.listConversations()
    expect(listAfter).toHaveLength(1)
    expect(listAfter[0].title).toBe('自定义新标题')

    const filePath = path.join(projectPath, '.vela', 'agent-sessions', 'conv-list-test.jsonl')
    expect(readJsonl(filePath).at(-1)).toMatchObject({ kind: 'name', value: '自定义新标题' })
    await store.close()

    const reopened = AgentConversationStore.forProject(projectPath)
    const listReopened = await reopened.listConversations()
    expect(listReopened).toHaveLength(1)
    expect(listReopened[0].title).toBe('自定义新标题')
    await reopened.close()
  })
})

describe('AgentConversationStore legacy v4 sessions', () => {
  it('lists and hydrates a legacy v4 session stored in a nested directory (ops-array format)', async () => {
    const projectPath = temporaryProject()
    const fixture = writeLegacySession(projectPath, {
      id: 'legacy-review-1',
      cwd: projectPath,
      createdAt: 1_700_000_000_000,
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
          content: [{ type: 'text', text: '好的，我先读取第一章。' }],
          timestamp: 1_700_000_020_000,
        },
      ],
    })
    expect(fixture.filePath).toContain(path.join('.vela', 'agent-sessions', '--'))
    const rawBefore = fs.readFileSync(fixture.filePath, 'utf8')

    const store = AgentConversationStore.forProject(projectPath)
    const list = await store.listConversations()
    expect(list).toHaveLength(1)
    const conv = list[0]
    expect(conv.id).toBe('legacy-review-1')
    expect(conv.title).toBe('帮我审查第一章的草稿。')
    expect(conv.createdAt).toBe(1_700_000_000_000)
    expect(conv.modelId).toBe('prof-review')
    expect(conv.thinkingLevel).toBe('medium')
    expect(conv.assistantType).toBe('writer')
    expect(conv.messages.map(m => m.role)).toEqual(['user', 'assistant'])
    expect(conv.messages[0].content).toBe('帮我审查第一章的草稿。')
    expect(conv.messages[1].content).toBe('好的，我先读取第一章。')
    expect(conv.updatedAt).toBeGreaterThanOrEqual(1_700_000_020_000)
    expect(conv.mode).toBe('planning')

    // 旧文件也能通过 open() 拿到条目，且 listConversations 只读不改写。
    const session = await store.open('legacy-review-1')
    expect(session).not.toBeNull()
    expect(session!.metadata.createdAt).toBe(1_700_000_000_000)
    expect(session!.metadata.cwd).toBe(projectPath)
    const entries = await entriesOf(session!)
    expect(entries.map(entry => entry.id)).toEqual(['e-1', 'e-2'])
    expect(entries.map(entry => entry.seq)).toEqual([7, 11])
    expect(fs.readFileSync(fixture.filePath, 'utf8')).toBe(rawBefore)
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
    expect(fixture.filePath).toContain('agent-sessions')

    const store = AgentConversationStore.forProject(projectPath)
    const list = await store.listConversations()
    expect(list).toHaveLength(1)
    expect(list[0].modelId).toBe('prof-gemini-pro')
    expect(list[0].thinkingLevel).toBe('high')
    // 没有 vela session-config 时，助手类型从会话 id 前缀推导。
    expect(list[0].assistantType).toBe('architect')
    await store.close()
  })

  it('sorts legacy entries by seq even when file ops are out of order', async () => {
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
    const session = await store.open('legacy-order')
    expect(session).not.toBeNull()
    expect((await entriesOf(session!)).map(entry => entry.id)).toEqual(['e-1', 'e-2', 'e-3'])

    const conv = (await store.listConversations())[0]
    expect(conv.title).toBe('第一句（最早）')
    expect(conv.messages.map(m => m.content)).toEqual(['第一句（最早）', '第二句', '第三句（最新）'])
    expect(conv.modelId).toBeNull()
    expect(conv.thinkingLevel).toBeNull()
    expect(conv.assistantType).toBe('general')
    await store.close()
  })

  it('reads legacy pi.session.name, appends to the existing file and renames without rewriting original lines', async () => {
    const projectPath = temporaryProject()
    const fixture = writeLegacySession(projectPath, {
      id: 'legacy-named',
      cwd: projectPath,
      createdAt: 1_700_000_400_000,
      name: '旧会话标题',
      messages: [{ id: 'e-1', seq: 1, role: 'user', content: '第一条', timestamp: 1_700_000_400_500 }],
    })
    const originalLines = fs.readFileSync(fixture.filePath, 'utf8').trimEnd().split('\n')

    const store = AgentConversationStore.forProject(projectPath)
    expect((await store.listConversations())[0].title).toBe('旧会话标题')

    // 迁移后的新消息直接追加到旧文件（旧 header 保持不变）。
    const session = await store.open('legacy-named')
    expect(session).not.toBeNull()
    expect(await session!.getName()).toBe('旧会话标题')
    await appendToSession(session!, userMessage('迁移后的新消息', 1_700_000_410_000))
    expect(await store.renameConversation('legacy-named', '重命名后的旧会话')).toBe(true)
    await store.close()

    const linesAfter = fs.readFileSync(fixture.filePath, 'utf8').trimEnd().split('\n')
    expect(linesAfter.slice(0, originalLines.length)).toEqual(originalLines)
    expect(JSON.parse(linesAfter[0])).toMatchObject({ v: 4, kind: 'header', id: 'legacy-named' })
    const appended = linesAfter.slice(originalLines.length).map(line => JSON.parse(line) as Record<string, unknown>)
    expect(appended[0]).toMatchObject({ kind: 'entry', type: 'message' })
    expect((appended[0].message as Record<string, unknown>).content).toBe('迁移后的新消息')
    expect(appended.at(-1)).toMatchObject({ kind: 'name', value: '重命名后的旧会话' })

    const reopened = AgentConversationStore.forProject(projectPath)
    const list = await reopened.listConversations()
    expect(list).toHaveLength(1)
    expect(list[0].title).toBe('重命名后的旧会话')
    expect(list[0].messages.map(m => m.content)).toEqual(['第一条', '迁移后的新消息'])
    await reopened.close()
  })

  it('deletes a legacy session stored in a nested directory', async () => {
    const projectPath = temporaryProject()
    const fixture = writeLegacySession(projectPath, {
      id: 'legacy-delete',
      cwd: projectPath,
      messages: [{ id: 'e-1', seq: 1, role: 'user', content: '待删除', timestamp: 1_700_000_800_000 }],
    })
    const store = AgentConversationStore.forProject(projectPath)
    expect(await store.listConversations()).toHaveLength(1)
    await store.delete('legacy-delete')
    expect(fs.existsSync(fixture.filePath)).toBe(false)
    expect(await store.listConversations()).toEqual([])
    expect(await store.open('legacy-delete')).toBeNull()
    await store.close()
  })

  it('lists both new flat files and legacy nested files, newest first', async () => {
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
    const session = await store.open('new-flat', { create: true })
    await appendToSession(session!, userMessage('新会话', 1_700_000_600_000))

    const list = await store.listConversations()
    expect(list.map(c => c.id)).toEqual(['new-flat', 'legacy-old'])
    expect(list[0].title).toBe('新会话')
    expect(list[1].title).toBe('旧会话')
    expect((await store.getConversation('legacy-old'))?.messages.map(m => m.content)).toEqual(['旧会话'])
    expect((await store.getConversation('new-flat'))?.messages.map(m => m.content)).toEqual(['新会话'])
    await store.close()
  })

  it('uses the latest of file modification time, session creation time and last message time for updatedAt', async () => {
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
    await store.close()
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
