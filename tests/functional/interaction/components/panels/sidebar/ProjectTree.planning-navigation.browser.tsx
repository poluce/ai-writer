import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { ProjectData } from '../../../../../../src/shared/ipc-channels'
import { setActiveProjectSessionContext } from '../../../../../../src/shared/project-session-context'
import { useDraftStore } from '../../../../../../src/stores/draft-store'
import { resetEditorSessionStores, useEditorStore } from '../../../../../../src/stores/editor-store'
import { useLocaleStore } from '../../../../../../src/stores/locale-store'
import { useProjectStore } from '../../../../../../src/stores/project-store'
import { useWorkflowStore } from '../../../../../../src/stores/workflow-store'
import ProjectTree from '../../../../../../src/components/panels/sidebar/ProjectTree'

const PROJECT_PATH = 'C:\\novels\\planning-navigation'
const PROJECT_SESSION = {
  projectId: 'planning-navigation',
  projectPath: PROJECT_PATH,
}
const project: ProjectData = {
  id: PROJECT_SESSION.projectId,
  name: 'Planning navigation',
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
const originalEditorState = useEditorStore.getState()
const originalLocaleState = useLocaleStore.getState()
const originalProjectState = useProjectStore.getState()
const originalWorkflowState = useWorkflowStore.getState()

let container: HTMLDivElement
let root: Root

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

function treeRow(label: string): HTMLElement {
  const match = Array.from(container.querySelectorAll<HTMLElement>('.tree-item'))
    .find(row => row.textContent?.includes(label))
  if (!match) throw new Error(`tree row not found: ${label}`)
  return match
}

function tabsOfType(type: string) {
  return useEditorStore.getState().tabs.filter(tab => tab.type === type)
}

beforeEach(() => {
  useLocaleStore.setState({ locale: 'zh-CN', initialized: true })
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
  resetEditorSessionStores()
  setActiveProjectSessionContext(PROJECT_SESSION)

  Object.defineProperty(window, 'velaAPI', {
    configurable: true,
    value: {
      invoke: vi.fn(async (channel: string) => {
        if (channel === 'fs:list-dir' || channel === 'db:draft-list-all') return []
        if (channel === 'db:blueprint-get-all') return []
        if (channel === 'db:project-core-get') {
          return { premise: '', charactersArch: '', worldbuilding: '', synopsis: '' }
        }
        if (channel === 'db:character-roster-read') {
          return { status: 'empty', revision: 0, entries: [], renderedMarkdown: '' }
        }
        if (channel === 'chapter:list-incomplete-deletions') return { success: true, operations: [] }
        if (channel === 'db:narrative-thread-list') return []
        throw new Error(`Unexpected IPC channel in ProjectTree planning test: ${channel}`)
      }),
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
  useEditorStore.setState(originalEditorState)
  useLocaleStore.setState(originalLocaleState)
  useProjectStore.setState(originalProjectState)
  useWorkflowStore.setState(originalWorkflowState)
  vi.restoreAllMocks()
})

describe('ProjectTree story planning navigation', () => {
  it('opens the story outline editor from the planning group', async () => {
    await act(async () => root.render(<ProjectTree />))

    await act(async () => treeRow('故事大纲').click())

    const synopsisTabs = tabsOfType('synopsis')
    expect(synopsisTabs).toHaveLength(1)
    expect(synopsisTabs[0]).toMatchObject({ name: '故事大纲', projectKey: PROJECT_PATH })
    expect(synopsisTabs[0].id).toContain('synopsis-editor')
  })

  it('opens the chapter brief editor from the planning group', async () => {
    await act(async () => root.render(<ProjectTree />))

    await act(async () => treeRow('章节细纲').click())

    const chapterTabs = tabsOfType('chapter-card')
    expect(chapterTabs).toHaveLength(1)
    expect(chapterTabs[0]).toMatchObject({ name: '章节细纲', projectKey: PROJECT_PATH })
    expect(chapterTabs[0].id).toContain('chapter-card-editor')
  })

  it('opens the merged plot and thread editor from a single planning node', async () => {
    await act(async () => root.render(<ProjectTree />))

    await act(async () => treeRow('剧情线索').click())
    const narrativeTabs = tabsOfType('narrative-thread')
    expect(narrativeTabs).toHaveLength(1)
    expect(narrativeTabs[0]).toMatchObject({
      name: '剧情线索',
      narrativeThreadView: 'plot-tree',
      projectKey: PROJECT_PATH,
    })
    expect(narrativeTabs[0].id).toContain('narrative-thread-editor')
  })

  it('keeps the synopsis out of the story architecture group and labels the roster projection', async () => {
    await act(async () => root.render(<ProjectTree />))

    expect(container.textContent).toContain('故事架构')
    expect(container.textContent).toContain('前提概要')
    expect(container.textContent).toContain('环境')
    expect(container.textContent).toContain('角色图谱')
    expect(container.textContent).not.toContain('伏笔与叙事线索')
  })
})
