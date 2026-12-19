import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { EditorView } from '@codemirror/view'
import { page } from 'vitest/browser'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { setActiveProjectSessionContext } from '../../../../../src/shared/project-session-context'
import { useEditorStore } from '../../../../../src/stores/editor-store'
import { useAgentStore } from '../../../../../src/stores/agent-store'
import { useLayoutStore } from '../../../../../src/stores/layout-store'
import { useProjectStore } from '../../../../../src/stores/project-store'
import { useWorkflowStore } from '../../../../../src/stores/workflow-store'
import DraftEditor from '../../../../../src/components/editor/DraftEditor'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const PROJECT_PATH = 'C:\\novels\\draft-ai-snapshot'
const PROJECT_SESSION = Object.freeze({
  projectId: 'draft-ai-snapshot-project',
  projectPath: PROJECT_PATH,
})
const TAB_ID = 'draft-ai-snapshot-tab'
const FILE_PATH = 'vela://draft/7'
const SAVED_BODY = '数据库中的旧稿正文'
const SCREEN_BODY = '屏幕上的未保存正文'

let root: Root
let container: HTMLDivElement
async function defaultInvoke(channel: string, ...args: unknown[]): Promise<unknown> {
  if (channel === 'db:draft-get-meta') {
    // 桩按请求的草稿 id 回答：用例切章时读到的才是新章的数据。
    const id = typeof args[0] === 'number' ? args[0] : 7
    return {
      id,
      chapterNumber: id === 7 ? 1 : 2,
      version: 1,
      status: 'draft',
      source: 'write',
      contentId: 70,
      wordCount: SAVED_BODY.length,
      createdAt: '2026-09-06T00:00:00.000Z',
      updatedAt: '2026-09-06T00:00:00.000Z',
    }
  }
  if (channel === 'db:blueprint-get-all') return []
  if (channel === 'db:draft-list') return [{ id: 7, version: 1 }]
  if (channel === 'db:revision-get-pending' || channel === 'db:review-list') return []
  if (channel === 'db:draft-update-content') return { success: true }
  if (channel === 'db:draft-list-annotations') return []
  if (channel === 'db:draft-replace-annotations') return { success: true }
  throw new Error(`Unexpected IPC channel: ${channel}`)
}

let invoke: ReturnType<typeof vi.fn>
let startWorkflow: ReturnType<typeof vi.fn>
const originalEditorState = useEditorStore.getState()
const originalProjectState = useProjectStore.getState()
const originalWorkflowState = useWorkflowStore.getState()
const originalAgentState = useAgentStore.getState()
const originalLayoutState = useLayoutStore.getState()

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
      name: 'Draft AI snapshot',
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
      content: SAVED_BODY,
      savedContent: SAVED_BODY,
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
      content={SAVED_BODY}
      projectKey={PROJECT_PATH}
    />,
  ))
  await expect.element(page.getByRole('button', { name: 'AI 审稿' })).toBeVisible()

  const view = EditorView.findFromDOM(container.querySelector('.cm-editor')!)!
  await act(async () => view.dispatch({
    changes: { from: 0, to: view.state.doc.length, insert: SCREEN_BODY },
  }))
  expect(useEditorStore.getState().tabs[0]).toMatchObject({
    content: SCREEN_BODY,
    dirty: true,
  })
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

describe('DraftEditor AI review handoff', () => {
  it('hands AI 审稿 off to the review assistant after persisting the dirty body', async () => {
    const sendMessage = vi.fn(async () => {})
    useAgentStore.setState({ sendMessage })

    await act(async () => page.getByRole('button', { name: 'AI 审稿' }).click())
    await act(async () => page.getByRole('button', { name: '确认执行' }).click())

    await vi.waitFor(() => expect(sendMessage).toHaveBeenCalled())
    expect(useLayoutStore.getState().rightView).toBe('review')
    const [prompt, assistantType] = sendMessage.mock.calls[0] as unknown as [string, string]
    expect(assistantType).toBe('review')
    expect(prompt).toContain('第 1 章')
    expect(prompt).toContain('submit_chapter_review')
    expect(invoke.mock.calls).toContainEqual([
      'db:draft-update-content',
      7,
      SCREEN_BODY,
      SCREEN_BODY.length,
      PROJECT_PATH,
      PROJECT_SESSION,
    ])
    expect(startWorkflow).not.toHaveBeenCalled()
  })

  it('keeps annotations with their own draft when the editor switches chapters', async () => {
    const annotation = {
      id: 'a1',
      from: 0,
      to: 5,
      quote: '数据库中的',
      note: '这段要重写',
      createdAt: 1,
    }
    // 延迟放行的闸门：用来制造"第 8 章的批注还没读回来"的窗口。
    let openDraftEightGate: () => void = () => {}
    const draftEightGate = new Promise<void>((resolve) => { openDraftEightGate = resolve })
    invoke.mockImplementation(async (channel: string, ...args: unknown[]) => {
      if (channel === 'db:draft-list-annotations') {
        if (args[0] === 8) {
          // 第 8 章的批注读取挂住：这一段正是"上一章批注还在内存里"的窗口。
          await draftEightGate
          return []
        }
        return args[0] === 7 ? [annotation] : []
      }
      return defaultInvoke(channel, ...args)
    })
    const loadsFor = (draftId: number) => invoke.mock.calls.some(
      ([channel, id]) => channel === 'db:draft-list-annotations' && id === draftId,
    )

    const switchToDraft = async (draftId: number) => {
      const tabId = `draft-ai-snapshot-tab-${draftId}`
      const filePath = `vela://draft/${draftId}`
      await act(async () => useEditorStore.setState(state => ({
        tabs: [{ ...state.tabs[0], id: tabId, filePath, draftId, chapterNumber: draftId === 7 ? 1 : 2 }],
        activeTabId: tabId,
      })))
      await act(async () => root.render(
        <DraftEditor tabId={tabId} filePath={filePath} content={SAVED_BODY} projectKey={PROJECT_PATH} />,
      ))
      await vi.waitFor(() => expect(loadsFor(draftId)).toBe(true))
    }

    // 先离开第 7 章再回来，逼出一次真正的重新加载（mount 那次走的是默认桩）。
    await switchToDraft(9)
    expect(container.querySelectorAll('.cm-draft-annotation')).toHaveLength(0)
    await switchToDraft(7)
    await vi.waitFor(() => {
      expect(container.querySelectorAll('.cm-draft-annotation')).toHaveLength(1)
    })

    // 切到第 8 章：它的批注还没读回来，但第 7 章的批注已经不属于这个编辑目标。
    await switchToDraft(8)
    expect(container.querySelectorAll('.cm-draft-annotation')).toHaveLength(0)

    openDraftEightGate()
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 20)) })
    expect(container.querySelectorAll('.cm-draft-annotation')).toHaveLength(0)
  })

  it('switches to an older draft version read-only and back to the latest', async () => {
    const originalInvoke = invoke.getMockImplementation() as
      | ((channel: string, ...args: unknown[]) => unknown)
      | undefined
    if (!originalInvoke) throw new Error('missing IPC fixture')
    invoke.mockImplementation(async (channel: string, ...args: unknown[]) => {
      if (channel === 'db:draft-list') {
        return [
          { id: 7, chapterNumber: 1, version: 1, status: 'draft', source: 'write', wordCount: SAVED_BODY.length, createdAt: '', updatedAt: '' },
          { id: 9, chapterNumber: 1, version: 2, status: 'draft', source: 'write', wordCount: 6, createdAt: '', updatedAt: '' },
        ]
      }
      if (channel === 'db:draft-get-full') {
        return { id: 9, chapterNumber: 1, version: 2, status: 'draft', source: 'write', content: '历史版本正文', wordCount: 6, createdAt: '', updatedAt: '' }
      }
      return originalInvoke(channel, ...args)
    })
    // 触发一次重新加载版本清单：默认桩在首次挂载时只返回一个版本。
    const currentProject = useProjectStore.getState().currentProject
    await act(async () => {
      useProjectStore.setState({ currentProject: currentProject ? { ...currentProject } : null })
    })

    const select = await vi.waitFor(() => {
      const element = container.querySelector<HTMLSelectElement>('select[aria-label="切换草稿版本"]')
      if (!element) throw new Error('version selector is missing')
      return element
    })
    await act(async () => {
      select.value = '9'
      select.dispatchEvent(new Event('change', { bubbles: true }))
    })

    await vi.waitFor(() => {
      const view = EditorView.findFromDOM(container.querySelector('.cm-editor')!)
      expect(view?.state.doc.toString()).toBe('历史版本正文')
    })
    await expect.element(page.getByRole('button', { name: '返回最新' })).toBeVisible()
    expect(page.getByRole('button', { name: 'AI 审稿' }).elements()).toHaveLength(0)

    await act(async () => page.getByRole('button', { name: '返回最新' }).click())
    await vi.waitFor(() => {
      const view = EditorView.findFromDOM(container.querySelector('.cm-editor')!)
      expect(view?.state.doc.toString()).toBe(SCREEN_BODY)
    })
    await expect.element(page.getByRole('button', { name: 'AI 审稿' })).toBeVisible()
  })
})
