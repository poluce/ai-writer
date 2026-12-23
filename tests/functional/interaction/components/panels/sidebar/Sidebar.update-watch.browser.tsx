import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { page } from 'vitest/browser'

import '../../../../../../src/index.css'
import type { ProjectData } from '../../../../../../src/shared/ipc-channels'
import { DEFAULT_PROJECT_UPDATE_WATCH_SETTINGS } from '../../../../../../src/shared/project-update-watch'
import { setActiveProjectSessionContext } from '../../../../../../src/shared/project-session-context'
import Sidebar from '../../../../../../src/components/panels/Sidebar'
import { useDraftStore } from '../../../../../../src/stores/draft-store'
import { resetEditorSessionStores } from '../../../../../../src/stores/editor-store'
import { useLayoutStore } from '../../../../../../src/stores/layout-store'
import { useLocaleStore } from '../../../../../../src/stores/locale-store'
import { useProjectStore } from '../../../../../../src/stores/project-store'
import { useWorkflowStore } from '../../../../../../src/stores/workflow-store'

const PROJECT_PATH = 'C:\\novels\\watch-panel'
const PROJECT_SESSION = {
  projectId: 'watch-panel',
  projectPath: PROJECT_PATH,
}
const project: ProjectData = {
  id: PROJECT_SESSION.projectId,
  name: 'Watch panel',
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
const originalLayoutState = useLayoutStore.getState()
const originalLocaleState = useLocaleStore.getState()
const originalProjectState = useProjectStore.getState()
const originalWorkflowState = useWorkflowStore.getState()

let container: HTMLDivElement
let root: Root
let invoke: ReturnType<typeof vi.fn>
let savedSettings = { ...DEFAULT_PROJECT_UPDATE_WATCH_SETTINGS, files: [] as string[] }
const FILE_TREE = [
  {
    name: '参考资料',
    path: `${PROJECT_PATH}\\参考资料`,
    isDir: true,
    children: [
      { name: '考据.md', path: `${PROJECT_PATH}\\参考资料\\考据.md`, isDir: false },
    ],
  },
  { name: '笔记.txt', path: `${PROJECT_PATH}\\笔记.txt`, isDir: false },
  { name: '项目信息.md', path: `${PROJECT_PATH}\\项目信息.md`, isDir: false },
  { name: '.vela', path: `${PROJECT_PATH}\\.vela`, isDir: true, children: [] },
]

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

function resolveCssColor(property: 'backgroundColor' | 'color', token: string): string {
  const probe = document.createElement('div')
  probe.style[property] = `var(${token})`
  document.body.append(probe)
  const value = getComputedStyle(probe)[property]
  probe.remove()
  return value
}

beforeEach(() => {
  savedSettings = { ...DEFAULT_PROJECT_UPDATE_WATCH_SETTINGS, files: [] }
  useLocaleStore.setState({ locale: 'zh-CN', initialized: true })
  useLayoutStore.setState({ sidebarView: 'project', activeRailItem: 'project', sidebarOpen: true })
  useProjectStore.setState({
    currentProject: project,
    projectSessionEpoch: 1,
    fileTree: FILE_TREE,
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

  invoke = vi.fn(async (channel: string, ...args: unknown[]) => {
    if (channel === 'project:update-watch-get') {
      return { success: true, settings: savedSettings }
    }
    if (channel === 'project:update-watch-save') {
      savedSettings = args[1] as typeof savedSettings
      return { success: true }
    }
    if (channel === 'fs:list-dir') return FILE_TREE
    if (channel === 'db:draft-list-all' || channel === 'db:blueprint-get-all') return []
    if (channel === 'db:project-core-get') {
      return { premise: '', charactersArch: '', worldbuilding: '', synopsis: '' }
    }
    if (channel === 'db:character-roster-read') {
      return { status: 'empty', revision: 0, entries: [], renderedMarkdown: '' }
    }
    if (channel === 'chapter:list-incomplete-deletions') return { success: true, operations: [] }
    return { success: true }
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
  container.style.height = '640px'
  document.body.append(container)
  root = createRoot(container)
})

afterEach(async () => {
  await act(async () => root.unmount())
  container.remove()
  Reflect.deleteProperty(window, 'velaAPI')
  setActiveProjectSessionContext(null)
  useDraftStore.setState(originalDraftState)
  useLayoutStore.setState(originalLayoutState)
  useLocaleStore.setState(originalLocaleState)
  useProjectStore.setState(originalProjectState)
  useWorkflowStore.setState(originalWorkflowState)
  vi.restoreAllMocks()
})

describe('侧栏更新监听面板', () => {
  it('未打开项目时不显示监听按钮', async () => {
    useProjectStore.setState({ currentProject: null, fileTree: [] })
    setActiveProjectSessionContext(null)
    await act(async () => root.render(<Sidebar />))
    expect(container.querySelector('button[aria-label="更新监听"]')).toBeNull()
  })

  it('当前不是项目栏时不显示监听按钮', async () => {
    useLayoutStore.setState({ sidebarView: 'characters', activeRailItem: 'characters' })
    await act(async () => root.render(<Sidebar />))
    expect(container.querySelector('button[aria-label="更新监听"]')).toBeNull()
  })

  it('打开项目后可切换资源监听并立即保存，文件列表排除内部目录和只读投影', async () => {
    await act(async () => root.render(<Sidebar />))

    const header = container.querySelector('.panel-header')
    const watchButton = container.querySelector<HTMLButtonElement>('button[aria-label="更新监听"]')
    const collapseButton = container.querySelector<HTMLButtonElement>('button[aria-label="收起侧边栏"]')
    if (!header || !watchButton || !collapseButton) throw new Error('侧栏标题栏按钮缺失')
    expect(header.textContent).toContain('项目')
    expect(watchButton.compareDocumentPosition(collapseButton) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()

    await act(async () => watchButton.click())
    await vi.waitFor(() => {
      expect(container.textContent).toContain('项目信息')
      expect(invoke.mock.calls.some(call => call[0] === 'project:update-watch-get')).toBe(true)
    })

    const architectureSwitch = container.querySelector<HTMLButtonElement>('[role="switch"][aria-label="故事架构"]')
    if (!architectureSwitch) throw new Error('故事架构开关缺失')
    expect(architectureSwitch.getAttribute('aria-checked')).toBe('false')

    const interfaceStateSwitch = container.querySelector<HTMLButtonElement>('[role="switch"][aria-label="界面状态"]')
    if (!interfaceStateSwitch) throw new Error('界面状态开关缺失')
    expect(interfaceStateSwitch.getAttribute('aria-checked')).toBe('true')

    await act(async () => interfaceStateSwitch.click())
    await vi.waitFor(() => {
      expect(invoke).toHaveBeenCalledWith(
        'project:update-watch-save',
        PROJECT_SESSION,
        expect.objectContaining({ interfaceState: false, projectInformation: true }),
      )
    })
    await vi.waitFor(() => {
      expect(container.textContent).toContain('已保存')
    })

    await act(async () => architectureSwitch.click())
    await vi.waitFor(() => {
      expect(invoke).toHaveBeenCalledWith(
        'project:update-watch-save',
        PROJECT_SESSION,
        expect.objectContaining({ architecture: true, projectInformation: true }),
      )
    })
    await vi.waitFor(() => {
      expect(container.textContent).toContain('已保存')
    })

    expect(container.textContent).toContain('笔记.txt')
    expect(container.textContent).toContain('参考资料')
    expect(container.textContent).not.toContain('.vela')
    const addButtons = Array.from(container.querySelectorAll('button')).map(button => button.textContent ?? '')
    expect(addButtons.some(label => label.includes('项目信息.md'))).toBe(false)

    const notesButton = Array.from(container.querySelectorAll<HTMLButtonElement>('button'))
      .find(button => button.textContent?.includes('笔记.txt'))
    if (!notesButton) throw new Error('可添加的笔记文件缺失')
    await act(async () => notesButton.click())
    await vi.waitFor(() => {
      expect(invoke).toHaveBeenCalledWith(
        'project:update-watch-save',
        PROJECT_SESSION,
        expect.objectContaining({ files: ['笔记.txt'] }),
      )
    })

    const removeButton = container.querySelector<HTMLButtonElement>('button[aria-label="移除 笔记.txt"]')
    if (!removeButton) throw new Error('移除按钮缺失')
    await act(async () => removeButton.click())
    await vi.waitFor(() => {
      expect(invoke).toHaveBeenCalledWith(
        'project:update-watch-save',
        PROJECT_SESSION,
        expect.objectContaining({ files: [] }),
      )
    })
  })

  it('打开监听面板后，悬停每个资源开关会在指针上方显示面板色说明且不遮挡指针，标签下方不再显示辅助文字', async () => {
    await act(async () => root.render(<Sidebar />))

    const watchButton = container.querySelector<HTMLButtonElement>('button[aria-label="更新监听"]')
    if (!watchButton) throw new Error('更新监听按钮缺失')
    await act(async () => watchButton.click())
    await vi.waitFor(() => {
      expect(container.textContent).toContain('项目信息')
      expect(invoke.mock.calls.some(call => call[0] === 'project:update-watch-get')).toBe(true)
    })

    const switchTips: Array<{ label: string; tip: string }> = [
      { label: '项目信息', tip: '项目事实变更时通知助手' },
      { label: '故事架构', tip: '前提、世界观或梗概变更时通知助手' },
      { label: '章节细纲', tip: '章节细纲变更时通知助手' },
      { label: '角色名册', tip: '角色名册变更时通知助手' },
      { label: '叙事线', tip: '叙事线变更时通知助手' },
      { label: '界面状态', tip: '把当前标签、布局和未保存状态附到每条用户消息；关闭后模型收不到这份快照' },
    ]
    for (const item of switchTips) {
      const resourceSwitch = container.querySelector<HTMLButtonElement>(`[role="switch"][aria-label="${item.label}"]`)
      if (!resourceSwitch) throw new Error(`${item.label}开关缺失`)
      expect(resourceSwitch.getAttribute('title')).toBeNull()
      expect(resourceSwitch.getAttribute('aria-describedby')).toBeNull()
      const row = resourceSwitch.closest('label')
      if (!row) throw new Error(`${item.label}开关所在行缺失`)
      expect(row.getAttribute('title')).toBeNull()
      expect(row.textContent).toBe(item.label)
      expect(document.body.textContent).not.toContain(item.tip)

      await act(async () => {
        await page.getByRole('switch', { name: item.label }).hover()
      })
      await vi.waitFor(() => {
        const tip = document.querySelector<HTMLElement>('[role="tooltip"]')
        expect(tip, `${item.label}开关悬停后应显示说明`).not.toBeNull()
        expect(tip?.textContent).toBe(item.tip)
        expect(tip?.style.visibility).toBe('visible')
        const tipStyle = getComputedStyle(tip!)
        expect(tipStyle.backgroundColor, `${item.label}开关说明应使用面板底色`).toBe(
          resolveCssColor('backgroundColor', '--color-sidebar'),
        )
        expect(tipStyle.color, `${item.label}开关说明应使用正文色`).toBe(
          resolveCssColor('color', '--color-text'),
        )
        expect(tipStyle.backgroundColor, `${item.label}开关说明不应使用深色提示气泡底色`).not.toBe(
          resolveCssColor('backgroundColor', '--color-tooltip-bg'),
        )
      })

      const switchRect = resourceSwitch.getBoundingClientRect()
      const pointerX = switchRect.left + switchRect.width / 2
      const pointerY = switchRect.top + switchRect.height / 2
      const tip = document.querySelector<HTMLElement>('[role="tooltip"]')
      if (!tip) throw new Error(`${item.label}开关悬停说明缺失`)
      const tipRect = tip.getBoundingClientRect()
      expect(tipRect.bottom, `${item.label}开关说明应位于指针上方`).toBeLessThanOrEqual(pointerY)
      expect(tipRect.bottom, `${item.label}开关说明应位于开关上方`).toBeLessThanOrEqual(switchRect.top)
      const overlapsPointer = pointerX >= tipRect.left
        && pointerX <= tipRect.right
        && pointerY >= tipRect.top
        && pointerY <= tipRect.bottom
      expect(overlapsPointer, `${item.label}开关说明不应遮挡指针`).toBe(false)

      await act(async () => {
        await page.getByRole('button', { name: '收起侧边栏' }).hover()
      })
      await vi.waitFor(() => {
        expect(document.querySelector('[role="tooltip"]')?.textContent).not.toBe(item.tip)
      })
    }
  })
})
