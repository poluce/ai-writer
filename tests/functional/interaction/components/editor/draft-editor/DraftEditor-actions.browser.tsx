import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { page } from 'vitest/browser'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { setActiveProjectSessionContext } from '../../../../../../src/shared/project-session-context'
import { useEditorStore } from '../../../../../../src/stores/editor-store'
import { useAgentStore } from '../../../../../../src/stores/agent-store'
import { useLayoutStore } from '../../../../../../src/stores/layout-store'
import { useProjectStore } from '../../../../../../src/stores/project-store'
import { useWorkflowStore } from '../../../../../../src/stores/workflow-store'
import DraftEditor from '../../../../../../src/components/editor/DraftEditor'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const PROJECT_PATH = 'C:\\novels\\draft-actions'
const PROJECT_SESSION = Object.freeze({
  projectId: 'draft-actions-project',
  projectPath: PROJECT_PATH,
})
const TAB_ID = 'draft-actions-tab'
const FILE_PATH = 'vela://draft/7'
const BODY = '第 1 章的正文。'
const CHAPTER_TITLE = '初遇'
const FINALIZATION_ID = 'finalization-1'

let root: Root
let container: HTMLDivElement
let invoke: ReturnType<typeof vi.fn>
let startWorkflow: ReturnType<typeof vi.fn>
const originalEditorState = useEditorStore.getState()
const originalProjectState = useProjectStore.getState()
const originalWorkflowState = useWorkflowStore.getState()
const originalAgentState = useAgentStore.getState()
const originalLayoutState = useLayoutStore.getState()

async function defaultInvoke(channel: string, ...args: unknown[]): Promise<unknown> {
  if (channel === 'db:draft-get-meta') {
    return {
      id: 7,
      chapterNumber: 1,
      version: 2,
      status: 'draft',
      source: 'write',
      contentId: 70,
      wordCount: BODY.length,
      createdAt: '2026-09-06T00:00:00.000Z',
      updatedAt: '2026-09-06T00:00:00.000Z',
    }
  }
  if (channel === 'db:blueprint-get-all') return [{ chapterNumber: 1, title: CHAPTER_TITLE }]
  if (channel === 'db:draft-list') return [{ id: 7, version: 2, status: 'draft' }]
  if (channel === 'db:revision-get-pending' || channel === 'db:review-list') return []
  if (channel === 'db:draft-update-content') return { success: true }
  if (channel === 'db:draft-list-annotations') return []
  if (channel === 'db:draft-replace-annotations') return { success: true }
  if (channel === 'finalization:retry') {
    return {
      success: true,
      committed: true,
      draftId: 7,
      finalizationId: FINALIZATION_ID,
      publicationStatus: 'published',
    }
  }
  throw new Error(`Unexpected IPC channel: ${channel} (${args.length} args)`)
}

beforeEach(async () => {
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)

  invoke = vi.fn((channel: string, ...args: unknown[]) => defaultInvoke(channel, ...args))
  Object.defineProperty(window, 'velaAPI', {
    configurable: true,
    value: {
      invoke,
      on: vi.fn(() => () => {}),
      once: vi.fn(),
      send: vi.fn(),
      setZoomLevel: vi.fn(),
      setZoomFactor: vi.fn(),
      getZoomLevel: vi.fn(() => 0),
    },
  })

  useProjectStore.setState({
    currentProject: {
      id: PROJECT_SESSION.projectId,
      name: 'Draft actions',
      path: PROJECT_PATH,
      novelConfig: {
        writingLanguage: 'zh-CN',
        genre: 'fantasy',
        subGenre: '',
        targetAudience: 'all',
        totalChapters: 10,
        wordsPerChapter: 3000,
        plotStructure: 'three_act',
        narrativePOV: 'third_limited',
        coreOutline: '',
        worldSetting: '',
        goldenFinger: '',
        protagonistProfile: '',
        globalGuidance: '',
      },
      characterStates: '',
      createdAt: '',
      updatedAt: '',
    },
  })
  setActiveProjectSessionContext(PROJECT_SESSION)
  useEditorStore.setState({
    tabs: [{
      id: TAB_ID,
      name: 'Chapter 1',
      type: 'chapter',
      filePath: FILE_PATH,
      content: BODY,
      savedContent: BODY,
      dirty: false,
      draftId: 7,
      draftStatus: 'draft',
      chapterNumber: 1,
      projectKey: PROJECT_PATH,
      contentRevision: 0,
    }],
    activeTabId: TAB_ID,
  })
  startWorkflow = vi.fn(async () => 'captured-workflow')
  useWorkflowStore.setState({
    activeRuns: [],
    startWorkflow: startWorkflow as never,
  })

  await act(async () => root.render(
    <DraftEditor
      tabId={TAB_ID}
      filePath={FILE_PATH}
      content={BODY}
      projectKey={PROJECT_PATH}
    />,
  ))
  await expect.element(page.getByText(`第 1 章 — ${CHAPTER_TITLE}`)).toBeVisible()
})

afterEach(async () => {
  await act(async () => root.unmount())
  container.remove()
  useEditorStore.setState(originalEditorState)
  useProjectStore.setState(originalProjectState)
  useWorkflowStore.setState(originalWorkflowState)
  useAgentStore.setState(originalAgentState)
  useLayoutStore.setState(originalLayoutState)
  setActiveProjectSessionContext(null)
  Reflect.deleteProperty(window, 'velaAPI')
})

describe('DraftEditor action lifecycles', () => {
  it('passes only the selected review dimensions into the review assistant prompt', async () => {
    const sendMessage = vi.fn(async () => {})
    useAgentStore.setState({ sendMessage })

    await act(async () => page.getByRole('button', { name: 'AI 审稿' }).click())
    await expect.element(page.getByText('剧情合理性')).toBeVisible()
    // 取消勾选「剧情合理性」与「角色状态」，只保留连贯性和前后串联。
    await act(async () => page.getByText('剧情合理性').click())
    await act(async () => page.getByText('角色状态').click())
    await act(async () => page.getByRole('button', { name: '确认执行' }).click())

    await vi.waitFor(() => expect(sendMessage).toHaveBeenCalled())
    const [prompt, assistantType] = sendMessage.mock.calls[0] as unknown as [string, string]
    expect(assistantType).toBe('review')
    expect(prompt).toContain('请审查第 1 章《初遇》的草稿（draft_id: 7）')
    expect(prompt).toContain('重点检查维度：剧情连贯性、前后章节串联')
    expect(prompt).not.toContain('剧情合理性')
    expect(prompt).not.toContain('角色状态')
    expect(prompt).toContain('submit_chapter_review')
    expect(useLayoutStore.getState().rightView).toBe('review')
    // 干净草稿无需先落盘；审稿只读交接，不启动定稿工作流。
    expect(invoke.mock.calls.some(([channel]) => channel === 'db:draft-update-content')).toBe(false)
    expect(startWorkflow).not.toHaveBeenCalled()
  })

  it('freezes the visible body and fills missing draft identity before starting finalization', async () => {
    // 模拟旧 Tab：数据库身份尚未写入，元数据已从草稿解析得到。
    await act(async () => {
      useEditorStore.setState(state => ({
        tabs: state.tabs.map(tab => ({
          ...tab,
          draftId: undefined,
          chapterNumber: undefined,
        })),
      }))
    })

    await act(async () => page.getByRole('button', { name: '定稿' }).click())
    const confirmButton = await vi.waitFor(() => {
      const button = Array.from(document.querySelectorAll('button'))
        .find(element => element.textContent?.trim() === '确认定稿')
      if (!button) throw new Error('finalization confirm button is missing')
      return button
    })
    await act(async () => { confirmButton.click() })

    await vi.waitFor(() => expect(startWorkflow).toHaveBeenCalled(), { timeout: 3000 })
    const [definition, autoStart] = startWorkflow.mock.calls[0] as unknown as [
      { type: string; projectPath: string; title: string; steps: unknown[] },
      boolean,
    ]
    expect(autoStart).toBe(false)
    expect(definition.type).toBe('chapter_finalize')
    expect(definition.projectPath).toBe(PROJECT_PATH)
    expect(definition.title).toContain('第1章')
    expect(definition.title).toContain(CHAPTER_TITLE)
    expect(definition.steps).toHaveLength(1)
    expect(invoke.mock.calls.some(([channel]) => channel === 'finalization:commit')).toBe(false)
    expect(useEditorStore.getState().tabs[0]).toMatchObject({
      draftId: 7,
      chapterNumber: 1,
      content: BODY,
      dirty: false,
    })
    expect(useEditorStore.getState().tabs[0]?.finalizationConflict).toBeUndefined()
  })

  it('retries manuscript publication with only the submitted finalization id and marks the tab published', async () => {
    await act(async () => {
      useEditorStore.setState(state => ({
        tabs: state.tabs.map(tab => ({
          ...tab,
          finalizationId: FINALIZATION_ID,
          finalizationPublication: 'pending' as const,
        })),
      }))
    })

    await act(async () => page.getByRole('button', { name: '重试实体稿' }).click())

    await vi.waitFor(() => {
      expect(useEditorStore.getState().tabs[0]?.finalizationPublication).toBe('published')
    })
    expect(invoke.mock.calls.find(([channel]) => channel === 'finalization:retry'))
      .toEqual(['finalization:retry', FINALIZATION_ID, PROJECT_SESSION])
    expect(useEditorStore.getState().tabs[0]?.finalizationId).toBe(FINALIZATION_ID)
    expect(page.getByRole('button', { name: '重试实体稿' }).elements()).toHaveLength(0)
  })
})
