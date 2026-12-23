/**
 * 界面显示：项目侧栏的设定、故事规划、写作分组标题要足够醒目，能分开各模块。
 */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import '../../../src/index.css'
import type { ProjectData } from '../../../src/shared/ipc-channels'
import { setActiveProjectSessionContext } from '../../../src/shared/project-session-context'
import ProjectTree from '../../../src/components/panels/sidebar/ProjectTree'
import { useDraftStore } from '../../../src/stores/draft-store'
import { resetEditorSessionStores } from '../../../src/stores/editor-store'
import { useLocaleStore } from '../../../src/stores/locale-store'
import { useProjectStore } from '../../../src/stores/project-store'
import { useWorkflowStore } from '../../../src/stores/workflow-store'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const PROJECT_PATH = 'C:\\novels\\sidebar-group-labels'
const PROJECT_SESSION = {
  projectId: 'sidebar-group-labels',
  projectPath: PROJECT_PATH,
}
const project: ProjectData = {
  id: PROJECT_SESSION.projectId,
  name: 'Sidebar group labels',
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

const originalLocale = useLocaleStore.getState()
const originalProject = useProjectStore.getState()
const originalDraft = useDraftStore.getState()
const originalWorkflow = useWorkflowStore.getState()

let root: Root
let container: HTMLDivElement

function resolveCssColor(token: string): string {
  const probe = document.createElement('div')
  probe.style.color = `var(${token})`
  document.body.append(probe)
  const value = getComputedStyle(probe).color
  probe.remove()
  return value
}

function groupLabel(text: string): HTMLElement {
  const match = Array.from(container.querySelectorAll<HTMLElement>('div'))
    .find(element => element.childElementCount === 0 && element.textContent === text)
  if (!match) throw new Error(`分组标题缺失: ${text}`)
  return match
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
        if (channel === 'fs:list-dir' || channel === 'db:draft-list-all' || channel === 'db:blueprint-get-all') return []
        if (channel === 'db:project-core-get') {
          return { premise: '', charactersArch: '', worldbuilding: '', synopsis: '' }
        }
        if (channel === 'db:character-roster-read') {
          return { status: 'empty', revision: 0, entries: [], renderedMarkdown: '' }
        }
        if (channel === 'chapter:list-incomplete-deletions') return { success: true, operations: [] }
        if (channel === 'db:narrative-thread-list') return []
        throw new Error(`Unexpected IPC channel in sidebar group label test: ${channel}`)
      }),
      on: vi.fn(() => () => {}),
      once: vi.fn(),
      send: vi.fn(),
    },
  })

  container = document.createElement('div')
  container.style.width = '248px'
  document.body.append(container)
  root = createRoot(container)
})

afterEach(async () => {
  await act(async () => root.unmount())
  container.remove()
  Reflect.deleteProperty(window, 'velaAPI')
  setActiveProjectSessionContext(null)
  useLocaleStore.setState(originalLocale, true)
  useProjectStore.setState(originalProject, true)
  useDraftStore.setState(originalDraft, true)
  useWorkflowStore.setState(originalWorkflow, true)
  vi.restoreAllMocks()
})

describe('项目侧栏分组标题', () => {
  it('设定、故事规划、写作的分组标题使用正文大小和正文颜色', async () => {
    await act(async () => root.render(<ProjectTree />))

    const bodyColor = resolveCssColor('--color-text')
    for (const text of ['设定', '故事规划', '写作']) {
      const label = groupLabel(text)
      const style = getComputedStyle(label)
      expect(Number.parseFloat(style.fontSize), `${text} 分组标题应不小于 12 像素`).toBeGreaterThanOrEqual(12)
      expect(style.color, `${text} 分组标题应使用正文颜色`).toBe(bodyColor)
    }
  })
})
