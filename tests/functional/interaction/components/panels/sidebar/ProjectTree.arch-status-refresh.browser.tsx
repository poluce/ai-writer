import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { globalEventBus } from '../../../../../../src/shared/event-bus'
import type { ProjectData } from '../../../../../../src/shared/ipc-channels'
import { setActiveProjectSessionContext } from '../../../../../../src/shared/project-session-context'
import { useDraftStore } from '../../../../../../src/stores/draft-store'
import { useLocaleStore } from '../../../../../../src/stores/locale-store'
import { useProjectStore } from '../../../../../../src/stores/project-store'
import { useWorkflowStore } from '../../../../../../src/stores/workflow-store'
import ProjectTree from '../../../../../../src/components/panels/sidebar/ProjectTree'

const PROJECT_PATH = 'C:\\novels\\architecture-refresh'
const PROJECT_SESSION = {
  projectId: 'architecture-refresh',
  projectPath: PROJECT_PATH,
}
const project: ProjectData = {
  id: PROJECT_SESSION.projectId,
  name: 'Architecture refresh',
  path: PROJECT_PATH,
  novelConfig: {
    genre: '', subGenre: '', targetAudience: '', totalChapters: 4, wordsPerChapter: 2500,
    plotStructure: 'three_act', narrativePOV: 'third_limited', coreOutline: 'Configured',
    worldSetting: '', goldenFinger: '', protagonistProfile: '', globalGuidance: '',
  },
  characterStates: '',
  createdAt: '',
  updatedAt: '',
}

const originalDraftState = useDraftStore.getState()
const originalLocaleState = useLocaleStore.getState()
const originalProjectState = useProjectStore.getState()
const originalWorkflowState = useWorkflowStore.getState()

let container: HTMLDivElement
let root: Root
let invoke: ReturnType<typeof vi.fn>
let worldbuilding = ''
let synopsis = ''
let blueprintCount = 0
let narrativeThreads: Array<{ targetStartChapter: number; targetEndChapter: number }> = []

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

beforeEach(() => {
  worldbuilding = ''
  synopsis = ''
  blueprintCount = 0
  narrativeThreads = []
  useLocaleStore.setState({ locale: 'en-US', initialized: true })
  useProjectStore.setState({
    currentProject: project,
    projectSessionEpoch: 1,
    fileTree: [],
    loading: false,
  })
  useWorkflowStore.setState({ activeRuns: [], history: [] })
  useDraftStore.setState({
    draftsByChapter: {},
    loading: false,
    dataProjectKey: null,
    dataProjectSession: null,
    loadingProjectKey: null,
    loadingProjectSession: null,
  })
  setActiveProjectSessionContext(PROJECT_SESSION)

  invoke = vi.fn(async (channel: string) => {
    if (channel === 'fs:list-dir' || channel === 'db:draft-list-all') return []
    if (channel === 'db:blueprint-get-all') {
      return Array.from({ length: blueprintCount }, (_, index) => ({ chapterNumber: index + 1 }))
    }
    if (channel === 'db:project-core-get') {
      return {
        premise: 'P'.repeat(60),
        charactersArch: 'C'.repeat(60),
        worldbuilding,
        synopsis,
      }
    }
    if (channel === 'db:character-roster-read') {
      return { status: 'ready', revision: 1, entries: [], renderedMarkdown: 'Character roster' }
    }
    if (channel === 'chapter:list-incomplete-deletions') return { success: true, operations: [] }
    if (channel === 'db:narrative-thread-list') return narrativeThreads
    throw new Error(`Unexpected IPC channel in ProjectTree refresh test: ${channel}`)
  })
  Object.defineProperty(window, 'velaAPI', {
    configurable: true,
    value: {
      invoke,
      on: vi.fn(() => () => {}),
      once: vi.fn(),
      send: vi.fn(),
    },
  })

  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
})

afterEach(async () => {
  await act(async () => root.unmount())
  container.remove()
  Reflect.deleteProperty(window, 'velaAPI')
  setActiveProjectSessionContext(null)
  useDraftStore.setState(originalDraftState)
  useLocaleStore.setState(originalLocaleState)
  useProjectStore.setState(originalProjectState)
  useWorkflowStore.setState(originalWorkflowState)
  vi.restoreAllMocks()
})

describe('ProjectTree architecture status refresh', () => {
  it('已完成的设定和架构项都用绿色勾，行内不再放清空按钮', async () => {
    useLocaleStore.setState({ locale: 'zh-CN', initialized: true })
    worldbuilding = 'W'.repeat(60)
    await act(async () => root.render(<ProjectTree />))
    await vi.waitFor(() => {
      expect(container.textContent).toContain('前提概要')
      expect(container.querySelectorAll('[aria-label="已完成"]').length).toBeGreaterThanOrEqual(4)
    })

    const architectureRow = Array.from(container.querySelectorAll<HTMLElement>('.tree-item'))
      .find(item => item.textContent?.includes('故事架构'))
    if (!architectureRow) throw new Error('故事架构行缺失')
    expect(architectureRow.querySelector('[aria-label="已完成"]')).toBeTruthy()
    expect(architectureRow.textContent).not.toContain('3/3')

    for (const label of ['前提概要', '环境', '角色图谱']) {
      const row = Array.from(container.querySelectorAll<HTMLElement>('.tree-item'))
        .find(item => item.textContent?.includes(label))
      if (!row) throw new Error(`${label} 行缺失`)
      const name = Array.from(row.querySelectorAll('span')).find(span => span.textContent === label)
      const check = row.querySelector<HTMLElement>('[aria-label="已完成"]')
      if (!name || !check) throw new Error(`${label} 名称或完成勾缺失`)
      expect(name.compareDocumentPosition(check) & Node.DOCUMENT_POSITION_FOLLOWING, `${label} 完成勾应在名称后面`).toBeTruthy()
      expect(row.querySelector('button'), `${label} 行内不应再放清空按钮`).toBeNull()
    }
  })

  it('reflects a committed architecture file event without waiting for another workflow state change', async () => {
    await act(async () => root.render(<ProjectTree />))

    const coreReadCount = () => invoke.mock.calls.filter(([channel]) => channel === 'db:project-core-get').length
    await act(async () => {
      await vi.waitFor(() => expect(coreReadCount()).toBeGreaterThanOrEqual(2))
    })
    expect(container.textContent).toContain('Story architecture2/3')
    const readsBeforeCommit = coreReadCount()

    worldbuilding = 'W'.repeat(60)
    await act(async () => globalEventBus.emit('ARCH_FILE_UPDATED', {
      fileName: 'worldbuilding.md',
      projectPath: PROJECT_PATH,
      projectSession: PROJECT_SESSION,
      runId: 'architecture-run',
    }))

    await act(async () => {
      await vi.waitFor(() => expect(coreReadCount()).toBeGreaterThan(readsBeforeCommit))
    })
    const architectureRow = Array.from(container.querySelectorAll<HTMLElement>('.tree-item'))
      .find(item => item.textContent?.includes('Story architecture'))
    if (!architectureRow) throw new Error('Story architecture row missing')
    expect(architectureRow.querySelector('[aria-label="Complete"]')).toBeTruthy()
    expect(container.textContent).not.toContain('Story architecture3/3')
  })

  it('故事大纲按已覆盖章数显示进度，不显示绿色完成勾', async () => {
    useLocaleStore.setState({ locale: 'zh-CN', initialized: true })
    await act(async () => root.render(<ProjectTree />))
    await vi.waitFor(() => {
      expect(container.textContent).toContain('故事大纲')
    })

    const outlineRow = () => Array.from(container.querySelectorAll<HTMLElement>('.tree-item'))
      .find(item => item.textContent?.includes('故事大纲'))
    await vi.waitFor(() => {
      expect(outlineRow()?.textContent).toContain('待生成')
    })

    synopsis = '# 情节大纲\n\n第1–2章：开端。主角离开家乡。\n'
    await act(async () => globalEventBus.emit('ARCH_FILE_UPDATED', {
      fileName: 'synopsis.md',
      projectPath: PROJECT_PATH,
      projectSession: PROJECT_SESSION,
      runId: 'synopsis-run',
    }))
    await vi.waitFor(() => {
      expect(outlineRow()?.textContent).toContain('2/4 章')
    })
    expect(outlineRow()?.querySelector('[aria-label="已完成"]')).toBeNull()
    expect(outlineRow()?.textContent).not.toContain('待生成')
  })

  it('剧情线索按计划覆盖的章数显示进度', async () => {
    useLocaleStore.setState({ locale: 'zh-CN', initialized: true })
    await act(async () => root.render(<ProjectTree />))
    const threadRow = () => Array.from(container.querySelectorAll<HTMLElement>('.tree-item'))
      .find(item => item.textContent?.includes('剧情线索'))
    await vi.waitFor(() => {
      expect(threadRow()?.textContent).toContain('待生成')
    })

    narrativeThreads = [
      { targetStartChapter: 1, targetEndChapter: 2 },
      { targetStartChapter: 2, targetEndChapter: 3 },
    ]
    await act(async () => globalEventBus.emit('REFRESH_RESOURCE', {
      resources: ['all'],
      projectPath: PROJECT_PATH,
      projectSession: PROJECT_SESSION,
    }))
    await vi.waitFor(() => {
      expect(threadRow()?.textContent).toContain('3/4 章')
    })
    expect(threadRow()?.querySelector('[aria-label="已完成"]')).toBeNull()
  })

  it('reflects committed blueprint count when the blueprint resource event arrives', async () => {
    await act(async () => root.render(<ProjectTree />))

    const blueprintReadCount = () => invoke.mock.calls.filter(([channel]) => channel === 'db:blueprint-get-all').length
    await act(async () => {
      await vi.waitFor(() => expect(blueprintReadCount()).toBeGreaterThanOrEqual(2))
    })
    expect(container.textContent).toContain('Chapter briefsPending')
    const readsBeforeCommit = blueprintReadCount()

    blueprintCount = 4
    await act(async () => globalEventBus.emit('REFRESH_RESOURCE', {
      resources: ['blueprints'],
      projectPath: PROJECT_PATH,
      projectSession: PROJECT_SESSION,
    }))

    await act(async () => {
      await vi.waitFor(() => expect(blueprintReadCount()).toBeGreaterThan(readsBeforeCommit))
    })
    const briefRow = Array.from(container.querySelectorAll<HTMLElement>('.tree-item'))
      .find(item => item.textContent?.includes('Chapter briefs'))
    if (!briefRow) throw new Error('Chapter briefs row missing')
    expect(briefRow.querySelector('[aria-label="Complete"]')).toBeTruthy()
    expect(container.textContent).not.toContain('Chapter briefs4/4 chapters')
  })
})
