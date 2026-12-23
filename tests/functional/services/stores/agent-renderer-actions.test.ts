import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { handleRendererAction } from '../../../../src/application/agent/renderer-actions'
import { applyToolCallResult } from '../../../../src/stores/agent-store'
import { resetEditorSessionStores, useEditorStore } from '../../../../src/stores/editor-store'
import { useLayoutStore } from '../../../../src/stores/layout-store'
import { useProjectStore } from '../../../../src/stores/project-store'
import { useLocaleStore } from '../../../../src/stores/locale-store'
import { useLLMStore } from '../../../../src/stores/llm-store'
import { useAgentStore } from '../../../../src/stores/agent-store'
import { globalEventBus } from '../../../../src/shared/event-bus'

const PROJECT_PATH = 'C:\\novels\\renderer-actions'
const originalEditorState = useEditorStore.getState()
const originalLayoutState = useLayoutStore.getState()
const originalProjectState = useProjectStore.getState()
const originalLocaleState = useLocaleStore.getState()
const originalLLMState = useLLMStore.getState()
const originalAgentState = useAgentStore.getState()

beforeEach(() => {
  useLocaleStore.setState({ locale: 'zh-CN', initialized: true })
  useProjectStore.setState({
    currentProject: {
      id: 'renderer-actions',
      name: 'Renderer actions',
      path: PROJECT_PATH,
      novelConfig: { writingLanguage: 'zh-CN' },
    } as never,
  })
  resetEditorSessionStores()
  useLayoutStore.setState({ sidebarOpen: true, sidebarView: 'project', activeRailItem: 'project' })
})

afterEach(() => {
  vi.unstubAllGlobals()
  useEditorStore.setState(originalEditorState)
  useLayoutStore.setState(originalLayoutState)
  useProjectStore.setState(originalProjectState)
  useLocaleStore.setState(originalLocaleState)
  useLLMStore.setState(originalLLMState)
  useAgentStore.setState(originalAgentState)
})

function activeTab() {
  const state = useEditorStore.getState()
  return state.tabs.find(tab => tab.id === state.activeTabId)
}

describe('agent renderer actions', () => {
  it.each([
    ['blueprints', 'chapter-card', '章节细纲'],
    ['characters', 'character', '角色管理'],
    ['architecture', 'world-building', '故事架构'],
    ['synopsis', 'synopsis', '故事大纲'],
  ] as const)('opens the %s builtin editor without reading a file', async (editor, type, name) => {
    await handleRendererAction({ type: 'open_editor', target: 'builtin', editor })

    expect(activeTab()).toMatchObject({ type, name, projectKey: PROJECT_PATH })
  })

  it('opens the novel configuration page as a project-scoped tab', async () => {
    await handleRendererAction({ type: 'open_editor', target: 'builtin', editor: 'config' })

    expect(activeTab()).toMatchObject({ type: 'config', name: '作品设定', projectKey: PROJECT_PATH })
    expect(useEditorStore.getState().tabs.filter(tab => tab.type === 'config')).toHaveLength(1)
  })

  it('opens a project file as a read-only view with its content', async () => {
    await handleRendererAction({
      type: 'open_editor',
      target: 'file',
      filePath: `${PROJECT_PATH}\\notes.md`,
      content: '笔记正文',
      fileName: 'notes.md',
    })

    expect(activeTab()).toMatchObject({
      type: 'outline',
      name: 'notes.md',
      filePath: `${PROJECT_PATH}\\notes.md`,
      content: '笔记正文',
      projectKey: PROJECT_PATH,
    })
  })

  it('saves a dirty chapter draft before AI review reads the database', async () => {
    const invoke = vi.fn(async () => ({ success: true }))
    vi.stubGlobal('window', {
      velaAPI: {
        invoke,
        on: vi.fn(() => () => {}),
        once: vi.fn(),
        send: vi.fn(),
        setZoomLevel: vi.fn(),
        setZoomFactor: vi.fn(),
        getZoomLevel: vi.fn(() => 0),
      },
    })
    useEditorStore.getState().openFile({
      id: 'review-draft-tab',
      name: '第一章',
      type: 'chapter',
      filePath: 'vela://draft/7',
      content: '旧正文',
      savedContent: '旧正文',
      draftId: 7,
      chapterNumber: 1,
      draftStatus: 'draft',
      projectKey: PROJECT_PATH,
      contentRevision: 0,
    })
    const reviewTabId = activeTab()!.id
    useEditorStore.getState().updateTabContent(reviewTabId, '未保存的新正文')
    expect(activeTab()?.dirty).toBe(true)

    const result = await handleRendererAction({ type: 'save_draft_for_ai', chapterNumber: 1 })

    expect(result).toMatchObject({ ok: true })
    expect(invoke).toHaveBeenCalledTimes(1)
    const [channel, draftId, content, , projectPath] = invoke.mock.calls[0] as unknown[]
    expect(channel).toBe('db:draft-update-content')
    expect(draftId).toBe(7)
    expect(content).toBe('未保存的新正文')
    expect(projectPath).toBe(PROJECT_PATH)
    expect(activeTab()).toMatchObject({ dirty: false, savedContent: '未保存的新正文' })
  })

  it('reports a save failure instead of silently reviewing the old draft', async () => {
    const invoke = vi.fn(async () => ({ success: false, error: '磁盘写入失败' }))
    vi.stubGlobal('window', {
      velaAPI: {
        invoke,
        on: vi.fn(() => () => {}),
        once: vi.fn(),
        send: vi.fn(),
        setZoomLevel: vi.fn(),
        setZoomFactor: vi.fn(),
        getZoomLevel: vi.fn(() => 0),
      },
    })
    useEditorStore.getState().openFile({
      id: 'review-draft-fail',
      name: '第一章',
      type: 'chapter',
      filePath: 'vela://draft/8',
      content: '旧正文',
      savedContent: '旧正文',
      draftId: 8,
      chapterNumber: 1,
      draftStatus: 'draft',
      projectKey: PROJECT_PATH,
      contentRevision: 0,
    })
    const reviewTabId = activeTab()!.id
    useEditorStore.getState().updateTabContent(reviewTabId, '未保存的新正文')

    const result = await handleRendererAction({ type: 'save_draft_for_ai', chapterNumber: 1 })

    expect(result).toEqual({ ok: false, error: '磁盘写入失败' })
    expect(activeTab()?.dirty).toBe(true)
  })

  it('localizes builtin page names for an English project', async () => {
    useLocaleStore.setState({ locale: 'en-US', initialized: true })
    await handleRendererAction({ type: 'open_editor', target: 'builtin', editor: 'synopsis' })

    expect(activeTab()).toMatchObject({ name: 'Story outline' })
  })

  it('ignores unrelated actions', async () => {
    await handleRendererAction({ type: 'refresh_project_config' })

    expect(useEditorStore.getState().tabs).toEqual([])
  })

  it('reloads assistant model routing and updates open conversations after the lead assistant changes a model', async () => {
    useLLMStore.setState({
      loaded: true,
      reloadTaskRouting: async () => {},
      defaultModelId: 'deepseek-fast',
      models: [
        { id: 'deepseek-fast', name: 'DeepSeek Fast', modelName: 'deepseek-fast', provider: 'deepseek', protocol: 'openai', apiKey: '', baseUrl: '', temperature: 0.7, maxTokens: 100, purposes: ['generation'] },
        { id: 'gemini-flash', name: 'Gemini Flash', modelName: 'gemini-flash', provider: 'gemini', protocol: 'gemini', apiKey: '', baseUrl: '', temperature: 0.7, maxTokens: 100, purposes: ['generation'] },
      ],
      taskModelRouting: { drafting: { modelId: 'deepseek-fast' } },
    })
    useAgentStore.setState({
      conversations: [{
        id: 'writer-1',
        title: '写作',
        assistantType: 'writer',
        modelId: 'gemini-flash',
        thinkingLevel: null,
        mode: 'planning',
        messages: [],
        createdAt: 1,
        updatedAt: 1,
      }],
    })

    await handleRendererAction({ type: 'refresh_model_routing' })

    expect(useAgentStore.getState().conversations[0]?.modelId).toBe('deepseek-fast')
  })
})

describe('tool completion → artifact cards', () => {
  const session = { projectId: 'renderer-actions', projectPath: PROJECT_PATH }
  const context = { projectPath: PROJECT_PATH, projectSession: session }

  it('appends an editor tab card and updates the tool call card in place', () => {
    const message = {
      id: 'm1',
      role: 'assistant' as const,
      content: '',
      createdAt: 0,
      toolCalls: [{
        id: 'call-1',
        toolName: 'open_editor',
        arguments: { target: 'synopsis' },
        status: 'running' as const,
      }],
      artifacts: [],
    }

    const next = applyToolCallResult(message, {
      id: 'call-1',
      toolName: 'open_editor',
      arguments: { target: 'synopsis' },
      status: 'completed',
      result: { name: '故事大纲' },
    }, context)

    expect(next.toolCalls?.[0]).toMatchObject({ id: 'call-1', status: 'completed', source: 'builtin' })
    expect(next.artifacts).toEqual([
      expect.objectContaining({ type: 'tab_opened', name: '故事大纲' }),
    ])
  })

  it('carries Pi tool details into the renderer card model', () => {
    const message = {
      id: 'm2', role: 'assistant' as const, content: '', createdAt: 0,
      toolCalls: [{ id: 'call-2', toolName: 'write', arguments: {}, status: 'running' as const }],
      artifacts: [],
    }

    const next = applyToolCallResult(message, {
      id: 'call-2',
      toolName: 'write',
      arguments: {},
      status: 'completed',
      result: { path: `${PROJECT_PATH}\\notes.md`, name: 'notes.md', commitState: 'committed' },
    }, context)

    expect(next.toolCalls?.[0].details).toMatchObject({ name: 'notes.md', commitState: 'committed' })
    expect(next.artifacts?.[0]).toMatchObject({ type: 'file_modified', name: 'notes.md' })
  })

  it('adds no card for read-only tools or when no project session is frozen', () => {
    const base = {
      id: 'm3', role: 'assistant' as const, content: '', createdAt: 0,
      toolCalls: [{ id: 'call-3', toolName: 'read_project_state', arguments: {}, status: 'running' as const }],
      artifacts: [],
    }

    const readOnly = applyToolCallResult(base, {
      id: 'call-3', toolName: 'read_project_state', arguments: {}, status: 'completed', result: { sections: ['config'] },
    }, context)
    expect(readOnly.artifacts).toEqual([])

    const noSession = applyToolCallResult(base, {
      id: 'call-3', toolName: 'write', arguments: {}, status: 'completed',
      result: { name: 'notes.md', path: 'x', commitState: 'committed' },
    }, null)
    expect(noSession.artifacts).toEqual([])
  })

  it('marks external tool protocol (MCP) tools with their own source badge', () => {
    const message = {
      id: 'm4', role: 'assistant' as const, content: '', createdAt: 0,
      toolCalls: [{ id: 'call-4', toolName: 'mcp__docs__search', arguments: {}, status: 'running' as const }],
      artifacts: [],
    }

    const next = applyToolCallResult(message, {
      id: 'call-4', toolName: 'mcp__docs__search', arguments: {}, status: 'completed', result: 'hit',
    }, context)

    expect(next.toolCalls?.[0].source).toBe('mcp')
  })
})

describe('agent renderer actions — review report lifecycle', () => {
  it('closes only the review tab that matches the requested review id', async () => {
    useEditorStore.getState().openFile({
      id: 'review-a',
      name: '审查报告：第1章',
      type: 'review-report',
      content: '{}',
      filePath: 'vela://draft/1',
      chapterNumber: 1,
      reviewId: 11,
      projectKey: PROJECT_PATH,
    })
    useEditorStore.getState().openFile({
      id: 'review-b',
      name: '审查报告：第1章',
      type: 'review-report',
      content: '{}',
      filePath: 'vela://draft/1',
      chapterNumber: 1,
      reviewId: 12,
      projectKey: PROJECT_PATH,
    })

    await handleRendererAction({ type: 'close_editor_tab', target: 'review-report', reviewId: 11 })

    const remainingReviewIds = useEditorStore.getState().tabs
      .filter(tab => tab.type === 'review-report')
      .map(tab => tab.reviewId)
    expect(remainingReviewIds).toEqual([12])
  })

  it('closes review tabs by chapter number when no review id is provided', async () => {
    useEditorStore.getState().openFile({
      id: 'review-c1',
      name: '审查报告：第1章',
      type: 'review-report',
      content: '{}',
      filePath: 'vela://draft/1',
      chapterNumber: 1,
      reviewId: 21,
      projectKey: PROJECT_PATH,
    })
    useEditorStore.getState().openFile({
      id: 'review-c2',
      name: '审查报告：第2章',
      type: 'review-report',
      content: '{}',
      filePath: 'vela://draft/2',
      chapterNumber: 2,
      reviewId: 22,
      projectKey: PROJECT_PATH,
    })

    await handleRendererAction({ type: 'close_editor_tab', target: 'review-report', chapterNumber: 1 })

    expect(useEditorStore.getState().tabs.some(tab => tab.reviewId === 21)).toBe(false)
    expect(useEditorStore.getState().tabs.some(tab => tab.reviewId === 22)).toBe(true)
  })

  it('refreshes review nodes through the resource event', async () => {
    const payloads: Array<{ resources: string[]; projectPath: string }> = []
    const dispose = globalEventBus.on('REFRESH_RESOURCE', payload => {
      payloads.push({ resources: [...payload.resources], projectPath: payload.projectPath })
    })
    try {
      await handleRendererAction({ type: 'refresh_reviews' })
    } finally {
      dispose()
    }

    expect(payloads).toHaveLength(1)
    expect(payloads[0].resources).toEqual(['reviews'])
    expect(payloads[0].projectPath).toBe(PROJECT_PATH)
  })
})
