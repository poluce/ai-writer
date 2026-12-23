import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { page } from 'vitest/browser'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'

import type { ProjectData, ProjectSessionContext } from '../../../../../src/shared/ipc-channels'
import type { EventPayloadMap } from '../../../../../src/shared/event-bus'
import { globalEventBus } from '../../../../../src/shared/event-bus'
import { setActiveProjectSessionContext } from '../../../../../src/shared/project-session-context'
import { useProjectStore } from '../../../../../src/stores/project-store'
import { useLocaleStore } from '../../../../../src/stores/locale-store'
import { PostProcessStatusContainer } from '../../../../../src/components/editor/PostProcessStatusContainer'

const PROJECT_PATH = 'C:\\novels\\post-process-status'
const PROJECT_SESSION: ProjectSessionContext = Object.freeze({
  projectId: 'post-process-status-project',
  projectPath: PROJECT_PATH,
})
const OTHER_SESSION: ProjectSessionContext = Object.freeze({
  projectId: 'another-project',
  projectPath: 'C:\\novels\\another-project',
})

const originalProjectState = useProjectStore.getState()
const originalLocaleState = useLocaleStore.getState()

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let root: Root | undefined
let container: HTMLDivElement | undefined
let invoke: ReturnType<typeof vi.fn>
let currentRun: Record<string, unknown> | null
let currentSteps: Array<Record<string, unknown>>

function project(): ProjectData {
  return {
    id: PROJECT_SESSION.projectId,
    name: '后处理状态测试项目',
    path: PROJECT_PATH,
    novelConfig: {
      genre: '奇幻',
      subGenre: '',
      targetAudience: '全龄',
      totalChapters: 5,
      wordsPerChapter: 3000,
      plotStructure: 'three_act',
      narrativePOV: 'third_limited',
      coreOutline: '完整的故事构想',
      worldSetting: '',
      goldenFinger: '',
      protagonistProfile: '',
      globalGuidance: '',
    },
    characterStates: '',
    createdAt: '',
    updatedAt: '',
  }
}

function pendingRun(sourceLabel = '第1章定稿') {
  currentRun = {
    id: 'run-1',
    sourceLabel,
    allCriticalPassed: false,
    createdAt: '2026-08-22T09:59:35.000Z',
    updatedAt: '2026-08-22T09:59:36.000Z',
  }
  currentSteps = [
    {
      id: 1, runId: 'run-1', stepKey: 'kb_import', label: '导入知识库', critical: true,
      ok: true, errorMsg: '', attemptCount: 1,
      completedAt: '2026-08-22T09:59:36.000Z', lastAttemptAt: '2026-08-22T09:59:36.000Z',
    },
    {
      id: 2, runId: 'run-1', stepKey: 'chapter_notes', label: '章节剧情要点', critical: true,
      ok: false, errorMsg: '', attemptCount: 0, completedAt: '', lastAttemptAt: '',
    },
    {
      id: 3, runId: 'run-1', stepKey: 'character_cards', label: '角色状态更新', critical: false,
      ok: false, errorMsg: '', attemptCount: 0, completedAt: '', lastAttemptAt: '',
    },
  ]
}

function failedRun() {
  pendingRun()
  currentSteps = [
    ...currentSteps.slice(0, 1),
    {
      id: 2, runId: 'run-1', stepKey: 'chapter_notes', label: '章节剧情要点', critical: true,
      ok: false, errorMsg: '模型响应超时', attemptCount: 1,
      completedAt: '', lastAttemptAt: '2026-08-22T09:59:42.000Z',
    },
    {
      id: 3, runId: 'run-1', stepKey: 'character_cards', label: '角色状态更新', critical: false,
      ok: true, errorMsg: '', attemptCount: 1,
      completedAt: '2026-08-22T10:00:00.000Z', lastAttemptAt: '2026-08-22T10:00:00.000Z',
    },
  ]
}

function passedRun() {
  pendingRun()
  currentSteps = currentSteps.map(row => ({
    ...row,
    ok: true,
    errorMsg: '',
    attemptCount: 1,
    completedAt: '2026-08-22T10:01:00.000Z',
    lastAttemptAt: '2026-08-22T10:01:00.000Z',
  }))
}

function installIpc() {
  invoke = vi.fn(async (channel: string) => {
    if (channel === 'db:post-process-get-latest-run') return currentRun
    if (channel === 'db:post-process-get-steps') return currentSteps
    throw new Error(`Unexpected IPC channel: ${channel}`)
  })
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
}

function finalizePayload(projectSession: ProjectSessionContext): EventPayloadMap['FINALIZE_COMPLETE'] {
  return {
    tabId: 'tab-1',
    chapterNumber: 1,
    chapterTitle: '初遇',
    projectPath: PROJECT_PATH,
    projectSession,
    draftId: 1,
    finalizationId: 'finalization-1',
    contentHash: 'hash-1',
    contentRevision: 1,
    snapshotContent: '正文',
    publicationStatus: 'published',
  }
}

function workflowPayload(projectSession: ProjectSessionContext): EventPayloadMap['WORKFLOW_COMPLETE'] {
  return {
    type: 'chapter_finalize',
    projectPath: PROJECT_PATH,
    projectSession,
    runId: 'workflow-run-1',
  }
}

async function renderContainer(options: {
  onStatusLoad?: (hasFailure: boolean) => void
  onRetry?: (stepKey?: string) => void
}) {
  await act(async () => {
    root?.render(
      <PostProcessStatusContainer
        scope="chapter_1_finalize"
        defaultExpanded
        onRetry={options.onRetry ?? vi.fn()}
        onStatusLoad={options.onStatusLoad ?? vi.fn()}
      />,
    )
  })
}

function latestRunCalls(): number {
  return invoke.mock.calls.filter(([channel]) => channel === 'db:post-process-get-latest-run').length
}

beforeEach(() => {
  currentRun = null
  currentSteps = []
  installIpc()
  useProjectStore.setState({ currentProject: project() })
  useLocaleStore.setState({ locale: 'zh-CN' })
  setActiveProjectSessionContext(PROJECT_SESSION)
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
})

afterEach(async () => {
  await act(async () => root?.unmount())
  container?.remove()
  root = undefined
  container = undefined
  Reflect.deleteProperty(window, 'velaAPI')
  setActiveProjectSessionContext(null)
  useProjectStore.setState(originalProjectState)
  useLocaleStore.setState(originalLocaleState)
})

describe('PostProcessStatusContainer', () => {
  it('loads the persisted status for the active project session and refreshes after finalization', async () => {
    pendingRun()
    const onStatusLoad = vi.fn()

    await renderContainer({ onStatusLoad })
    await vi.waitFor(() => expect(container?.textContent).toContain('第1章定稿 正在处理（1/3）'))
    expect(onStatusLoad).toHaveBeenLastCalledWith(false)
    expect(latestRunCalls()).toBe(1)

    failedRun()
    await act(async () => {
      globalEventBus.emit('FINALIZE_COMPLETE', finalizePayload(PROJECT_SESSION))
    })
    await vi.waitFor(() => expect(container?.textContent).toContain('第1章定稿 — 1 个步骤失败'))
    expect(container?.textContent).toContain('模型响应超时')
    expect(onStatusLoad).toHaveBeenLastCalledWith(true)
    expect(latestRunCalls()).toBe(2)
  })

  it('refreshes after workflow completion, ignores stale sessions, and unsubscribes on unmount', async () => {
    pendingRun()
    await renderContainer({})
    await vi.waitFor(() => expect(container?.textContent).toContain('第1章定稿 正在处理（1/3）'))

    invoke.mockClear()
    await act(async () => {
      globalEventBus.emit('FINALIZE_COMPLETE', finalizePayload(OTHER_SESSION))
      globalEventBus.emit('WORKFLOW_COMPLETE', workflowPayload(OTHER_SESSION))
      await new Promise(resolve => setTimeout(resolve, 20))
    })
    expect(invoke).not.toHaveBeenCalled()

    passedRun()
    await act(async () => {
      globalEventBus.emit('WORKFLOW_COMPLETE', workflowPayload(PROJECT_SESSION))
    })
    await vi.waitFor(() => expect(container?.textContent).toContain('第1章定稿 完成（3/3）'))
    expect(latestRunCalls()).toBe(1)

    await act(async () => {
      root?.unmount()
      root = undefined
    })
    invoke.mockClear()
    await act(async () => {
      globalEventBus.emit('FINALIZE_COMPLETE', finalizePayload(PROJECT_SESSION))
      globalEventBus.emit('WORKFLOW_COMPLETE', workflowPayload(PROJECT_SESSION))
      await new Promise(resolve => setTimeout(resolve, 20))
    })
    expect(invoke).not.toHaveBeenCalled()
  })

  it('forwards single-step and all-failed retry callbacks to the injected handler', async () => {
    failedRun()
    const onRetry = vi.fn()
    await renderContainer({ onRetry })
    await vi.waitFor(() => expect(container?.querySelector('button[aria-label="重试此步骤"]')).not.toBeNull())

    await act(async () => (container?.querySelector('button[aria-label="重试此步骤"]') as HTMLButtonElement).click())
    expect(onRetry).toHaveBeenLastCalledWith('chapter_notes')

    await act(async () => page.getByRole('button', { name: '重试失败步骤' }).click())
    expect(onRetry).toHaveBeenLastCalledWith()
  })
})
