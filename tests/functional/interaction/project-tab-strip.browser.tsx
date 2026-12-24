import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { page } from 'vitest/browser'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { ProjectData } from '../../../src/shared/ipc-channels'
import { useLayoutStore } from '../../../src/stores/layout-store'
import { useLocaleStore } from '../../../src/stores/locale-store'
import { useProjectStore } from '../../../src/stores/project-store'
import TitleBar from '../../../src/components/layout/TitleBar'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let root: Root
let container: HTMLDivElement
let invoke: ReturnType<typeof vi.fn>
let openProject: ReturnType<typeof vi.fn>
const originalLocaleState = useLocaleStore.getState()
const originalProjectState = useProjectStore.getState()
const originalLayoutState = useLayoutStore.getState()

const current: ProjectData = {
  id: 'tab-current',
  name: '掌管仙宗差点被推翻',
  path: 'C:\\novels\\xianzong',
  novelConfig: {
    genre: '', subGenre: '', targetAudience: '', totalChapters: 3, wordsPerChapter: 2500,
    plotStructure: 'three_act', narrativePOV: 'third_limited', coreOutline: '',
    worldSetting: '', goldenFinger: '', protagonistProfile: '', globalGuidance: '',
  },
  characterStates: '',
  createdAt: '',
  updatedAt: '',
}

const other = {
  name: '你还有这本事啊？',
  path: 'C:\\novels\\haiyou',
  updatedAt: '2026-12-24T08:21:38.227Z',
}

beforeEach(() => {
  useLocaleStore.setState({ locale: 'zh-CN' })
  useLayoutStore.setState({ newProjectOpen: false, projectPickerOpen: false })
  openProject = vi.fn(async () => true)
  useProjectStore.setState({
    currentProject: current,
    recentProjects: [
      { name: current.name, path: current.path, updatedAt: current.updatedAt },
      other,
    ],
    projectTabs: [
      { name: current.name, path: current.path, updatedAt: current.updatedAt },
      other,
    ],
    loading: false,
    projectTabsReady: true,
    openProject: openProject as (projectPath: string) => Promise<boolean>,
  })
  invoke = vi.fn(async (channel: string) => {
    if (channel === 'project:recent-remove') return { success: true }
    if (channel === 'dialog:select-folder') return 'C:\\novels\\picked'
    return { success: true }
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
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
})

afterEach(async () => {
  await act(async () => root.unmount())
  container.remove()
  useLocaleStore.setState(originalLocaleState)
  useProjectStore.setState(originalProjectState)
  useLayoutStore.setState(originalLayoutState)
  Reflect.deleteProperty(window, 'velaAPI')
})

describe('标题栏项目标签', () => {
  it('打开一本书后，标题栏同时列出最近项目，点另一本书会请求打开它', async () => {
    await act(async () => root.render(<TitleBar />))

    await expect.element(page.getByRole('tab', { name: current.name })).toBeVisible()
    await expect.element(page.getByRole('tab', { name: other.name })).toBeVisible()
    expect(page.getByRole('tab', { name: current.name }).element().getAttribute('aria-selected')).toBe('true')

    await act(async () => page.getByRole('tab', { name: other.name }).click())

    await vi.waitFor(() => {
      expect(openProject).toHaveBeenCalledWith(other.path)
    })
  })

  it('点当前这本书的标签不会重新打开它', async () => {
    await act(async () => root.render(<TitleBar />))
    await expect.element(page.getByRole('tab', { name: current.name })).toBeVisible()

    await act(async () => page.getByRole('tab', { name: current.name }).click())

    expect(openProject).not.toHaveBeenCalled()
  })

  it('点加号会打开共用的项目启动页，而不是弹出小菜单', async () => {
    await act(async () => root.render(<TitleBar />))

    await act(async () => page.getByRole('button', { name: '打开项目' }).click())

    expect(useLayoutStore.getState().projectPickerOpen).toBe(true)
    expect(page.getByRole('menu', { name: '打开或新建项目' }).query()).toBeNull()
  })

  it('关掉未打开的项目标签后，当前书仍保持打开，最近列表里也还留着那本书', async () => {
    await act(async () => root.render(<TitleBar />))
    await expect.element(page.getByRole('tab', { name: other.name })).toBeVisible()

    await act(async () => page.getByRole('button', { name: `关闭「${other.name}」` }).click())

    await vi.waitFor(() => {
      expect(page.getByRole('tab', { name: other.name }).query()).toBeNull()
    })
    expect(useProjectStore.getState().currentProject?.path).toBe(current.path)
    expect(useProjectStore.getState().recentProjects.map(project => project.path)).toContain(other.path)
    expect(invoke.mock.calls.some(([channel]) => channel === 'project:recent-remove')).toBe(false)
  })

  it('关掉当前书的标签后回到启动页，最近列表里仍留着这本书', async () => {
    invoke.mockImplementation(async (channel: string) => {
      if (channel === 'db:close') return { success: true }
      if (channel === 'dialog:select-folder') return 'C:\\novels\\picked'
      return { success: true }
    })
    await act(async () => root.render(<TitleBar />))
    await expect.element(page.getByRole('tab', { name: current.name })).toBeVisible()

    await act(async () => page.getByRole('button', { name: `关闭「${current.name}」` }).click())

    await vi.waitFor(() => {
      expect(useProjectStore.getState().currentProject).toBeNull()
    })
    expect(useProjectStore.getState().recentProjects.map(project => project.path)).toContain(current.path)
    expect(invoke.mock.calls.some(([channel]) => channel === 'project:recent-remove')).toBe(false)
  })
})
