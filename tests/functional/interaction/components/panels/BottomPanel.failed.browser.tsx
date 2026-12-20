import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'

import { useLayoutStore } from '../../../../../src/stores/layout-store'
import { useWorkflowStore, type WorkflowRun } from '../../../../../src/stores/workflow-store'
import { useLocaleStore } from '../../../../../src/stores/locale-store'
import { useProjectStore } from '../../../../../src/stores/project-store'
import { resetEditorSessionStores, useEditorStore } from '../../../../../src/stores/editor-store'
import { onWorkflowRunStarted } from '../../../../../src/application/workflows/workflow-ui-bridge'
import StatusBar from '../../../../../src/components/layout/StatusBar'
import BottomPanel from '../../../../../src/components/panels/BottomPanel'

const originalLayoutState = useLayoutStore.getState()
const originalWorkflowState = useWorkflowStore.getState()
const originalLocaleState = useLocaleStore.getState()
const originalProjectState = useProjectStore.getState()
const originalEditorState = useEditorStore.getState()

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let root: Root | undefined
let container: HTMLDivElement | undefined

function failedChapterFinalize(): WorkflowRun {
  return {
    id: 'failed-chapter-finalize',
    projectPath: 'C:\\novels\\failed-chapter-finalize',
    projectSession: {
      projectId: 'failed-chapter-finalize',
      projectPath: 'C:\\novels\\failed-chapter-finalize',
    },
    writingLanguage: 'zh-CN',
    uiLocale: 'zh-CN',
    type: 'chapter_finalize',
    title: '定稿 — 第 1 章：初入魔窟',
    status: 'failed',
    currentStepIndex: 0,
    createdAt: '2026-08-22T12:00:00.000Z',
    completedAt: '2026-08-22T12:00:02.000Z',
    error: '模型的内容安全策略拦截了本次生成。',
    failureCode: 'content_filter',
    steps: [{
      id: 'chapter-finalize-step',
      name: '定稿',
      description: '提交定稿并更新章节要点、连续性事实和角色状态',
      status: 'failed',
      error: '模型的内容安全策略拦截了本次生成。',
      failureCode: 'content_filter',
      logs: [],
    }],
  }
}

function activeEnglishBlueprintRun(): WorkflowRun {
  return {
    id: 'active-english-blueprint',
    projectPath: 'C:\\novels\\prompt-budget',
    projectSession: {
      projectId: 'prompt-budget',
      projectPath: 'C:\\novels\\prompt-budget',
    },
    writingLanguage: 'en-US',
    uiLocale: 'en-US',
    type: 'chapter_finalize',
    title: 'Finalize — Chapter 1 First Day',
    status: 'running',
    currentStepIndex: 0,
    createdAt: '2026-09-04T00:00:00.000Z',
    steps: [{
      id: 'read-architecture',
      name: 'Read architecture',
      description: 'Load the project architecture from SQLite',
      status: 'running',
      logs: [],
    }],
  }
}

beforeEach(() => {
  useLayoutStore.setState({
    ...originalLayoutState,
    bottomPanelOpen: true,
    bottomTab: 'tasks',
    rightView: 'writer',
  })
  useWorkflowStore.setState({
    activeRuns: [],
    history: [failedChapterFinalize()],
    globalLogs: [],
    waitingRuns: {},
    currentRun: null,
    waitingForConfirm: false,
    waitingAfterStepIndex: -1,
  })
  useProjectStore.setState({
    currentProject: {
      id: 'prompt-budget',
      name: 'Prompt budget',
      path: 'C:\\novels\\prompt-budget',
      novelConfig: {},
    } as never,
  })
  resetEditorSessionStores()
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
})

afterEach(async () => {
  await act(async () => root?.unmount())
  container?.remove()
  root = undefined
  container = undefined
  useLayoutStore.setState(originalLayoutState)
  useWorkflowStore.setState(originalWorkflowState)
  useLocaleStore.setState(originalLocaleState)
  useProjectStore.setState(originalProjectState)
  useEditorStore.setState(originalEditorState)
})

describe('BottomPanel unified task and output view', () => {
  it('opens the bottom tasks tab without disturbing the active right assistant view when a workflow starts', async () => {
    useLayoutStore.setState({ bottomPanelOpen: false, bottomTab: 'log', rightView: 'writer' })
    onWorkflowRunStarted('run-bridge-1')
    await new Promise(resolve => setTimeout(resolve, 20))

    expect(useLayoutStore.getState().bottomPanelOpen).toBe(true)
    expect(useLayoutStore.getState().bottomTab).toBe('tasks')
    expect(useLayoutStore.getState().rightView).toBe('writer')
  })

  it('opens the bottom tasks tab from the status bar capsule without changing the active right assistant', async () => {
    const run = activeEnglishBlueprintRun()
    useLayoutStore.setState({ bottomPanelOpen: false, bottomTab: 'log', rightView: 'writer' })
    useWorkflowStore.setState({ activeRuns: [run], history: [], currentRun: run })

    await act(async () => {
      root?.render(<StatusBar />)
    })

    const capsule = container?.querySelector<HTMLElement>('.ai-task-capsule')
    expect(capsule).not.toBeNull()
    await act(async () => capsule?.click())

    expect(useLayoutStore.getState().bottomPanelOpen).toBe(true)
    expect(useLayoutStore.getState().bottomTab).toBe('tasks')
    expect(useLayoutStore.getState().rightView).toBe('writer')
  })

  it('renders active workflow chrome in the frozen run locale', async () => {
    const run = activeEnglishBlueprintRun()
    useLocaleStore.setState({ locale: 'en-US' })
    useWorkflowStore.setState({ activeRuns: [run], history: [], currentRun: run })

    await act(async () => {
      root?.render(<BottomPanel />)
    })

    expect(container?.textContent).toContain('Finalize — Chapter 1 First Day')
    expect(container?.textContent).toContain('Waiting for the workflow step...')
    expect(container?.textContent).toContain('Stop generation')
    expect(container?.textContent).not.toMatch(/等待指令响应|中止生成/u)
  })

  it('renders English history chrome, timestamps, and thinking blocks from the frozen run locale', async () => {
    const run: WorkflowRun = {
      ...activeEnglishBlueprintRun(),
      id: 'completed-english-draft',
      type: 'chapter_finalize',
      title: 'Finalize — Chapter 1 First Day',
      status: 'completed',
      createdAt: '2026-09-04T13:05:00.000Z',
      completedAt: '2026-09-04T13:06:00.000Z',
      steps: [{
        id: 'draft-chapter',
        name: 'Draft chapter',
        description: 'Generate the draft',
        status: 'completed',
        result: '<think>Checked continuity.</think>The opening scene.',
        logs: [],
      }],
    }
    useLocaleStore.setState({ locale: 'zh-CN' })
    useWorkflowStore.setState({ activeRuns: [], history: [run], currentRun: null })

    await act(async () => {
      root?.render(<BottomPanel />)
    })

    const expectedTime = new Date(run.createdAt).toLocaleTimeString('en-US', {
      hour: '2-digit',
      minute: '2-digit',
    })
    expect(container?.textContent).toContain('History')
    expect(container?.textContent).toContain(expectedTime)

    const historyItem = Array.from(container?.querySelectorAll('button') ?? [])
      .find(button => button.textContent?.includes('Chapter 1 First Day'))
    await act(async () => historyItem?.click())
    expect(container?.textContent).toContain('Thinking process')
    expect(container?.textContent).toContain('The opening scene.')
    expect(container?.textContent).not.toMatch(/思考中|思考过程/u)
  })

  it('explains a content-filter failure without claiming the chapter was saved or unsaved', async () => {
    await act(async () => {
      root?.render(<BottomPanel />)
    })

    const failedRun = Array.from(container?.querySelectorAll('button') ?? [])
      .find(button => button.textContent?.includes('第 1 章：初入魔窟'))
    expect(failedRun).toBeDefined()

    await act(async () => failedRun?.click())

    expect(container?.textContent).toContain('定稿未完成')
    expect(container?.textContent).toContain('模型的内容安全策略拦截了这次生成。')
    expect(container?.textContent).not.toContain('未保存草稿或正文章节')
    expect(container?.textContent).not.toContain('正文生成被内容策略拦截')
  })

  it('shows an English finalization failure without old draft-save wording', async () => {
    const run = failedChapterFinalize()
    run.id = 'failed-english-chapter-finalize'
    run.writingLanguage = 'en-US'
    run.uiLocale = 'en-US'
    run.title = 'Finalize — Chapter 1 First Day'
    run.error = 'Finalization stopped before the chapter was completed.'
    run.failureCode = undefined
    run.steps = [{
      ...run.steps[0],
      name: 'Finalize chapter',
      description: 'Commit the chapter and update continuity',
      error: run.error,
      failureCode: undefined,
    }]
    useLocaleStore.setState({ locale: 'en-US' })
    useWorkflowStore.setState({ history: [run] })

    await act(async () => {
      root?.render(<BottomPanel />)
    })

    const failedRun = Array.from(container?.querySelectorAll('button') ?? [])
      .find(button => button.textContent?.includes('Chapter 1 First Day'))
    await act(async () => failedRun?.click())

    expect(container?.textContent).toContain('Finalization did not finish')
    expect(container?.textContent).toContain('Finalization stopped before the chapter was completed.')
    expect(container?.textContent).not.toContain('did not save a draft or manuscript chapter')
  })
})
