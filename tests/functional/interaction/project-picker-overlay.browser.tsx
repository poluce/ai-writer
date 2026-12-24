import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { page } from 'vitest/browser'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { ProjectData } from '../../../src/shared/ipc-channels'
import { useLayoutStore } from '../../../src/stores/layout-store'
import { useLocaleStore } from '../../../src/stores/locale-store'
import { useProjectStore } from '../../../src/stores/project-store'
import { ProjectPickerOverlay } from '../../../src/components/layout/ProjectPickerOverlay'
import TitleBar from '../../../src/components/layout/TitleBar'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let root: Root
let container: HTMLDivElement
let openProject: ReturnType<typeof vi.fn>
const originalLocaleState = useLocaleStore.getState()
const originalProjectState = useProjectStore.getState()
const originalLayoutState = useLayoutStore.getState()

const current: ProjectData = {
  id: 'picker-current',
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
  Object.defineProperty(window, 'velaAPI', {
    configurable: true,
    value: {
      invoke: vi.fn(async (channel: string) => (
        channel === 'project:recent-list'
          ? useProjectStore.getState().recentProjects
          : { success: true }
      )),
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

async function renderWorkspace() {
  await act(async () => root.render(
    <>
      <TitleBar />
      <div>当前工作区正文</div>
      <ProjectPickerOverlay />
    </>,
  ))
}

describe('打开项目时共用启动页', () => {
  it('点加号后出现同一张启动页，已有项目和新建入口都在', async () => {
    await renderWorkspace()
    await expect.element(page.getByText('当前工作区正文')).toBeVisible()

    await act(async () => page.getByRole('button', { name: '打开项目' }).click())

    await expect.element(page.getByRole('dialog', { name: '打开项目' })).toBeVisible()
    await expect.element(page.getByRole('heading', { level: 1, name: current.name })).toBeVisible()
    await expect.element(page.getByRole('button', { name: new RegExp(`^${other.name}`) })).toBeVisible()
    await expect.element(page.getByRole('button', { name: '新建项目', exact: true })).toBeVisible()
    expect(page.getByText('当前工作区正文').query()).not.toBeNull()
  })

  it('返回当前项目或按 Escape 后，工作区还在，也不会重新打开这本书', async () => {
    useLayoutStore.setState({ projectPickerOpen: true })
    await renderWorkspace()
    await expect.element(page.getByRole('button', { name: '返回当前项目' })).toBeVisible()

    await act(async () => page.getByRole('button', { name: '返回当前项目' }).click())
    expect(useLayoutStore.getState().projectPickerOpen).toBe(false)
    expect(page.getByRole('dialog', { name: '打开项目' }).query()).toBeNull()
    await expect.element(page.getByText('当前工作区正文')).toBeVisible()
    expect(openProject).not.toHaveBeenCalled()

    await act(async () => page.getByRole('button', { name: '打开项目' }).click())
    await expect.element(page.getByRole('dialog', { name: '打开项目' })).toBeVisible()
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    })
    expect(useLayoutStore.getState().projectPickerOpen).toBe(false)
    expect(openProject).not.toHaveBeenCalled()
    expect(useProjectStore.getState().currentProject?.path).toBe(current.path)
  })

  it('在启动页继续当前这本书时，只回到工作区，不重新打开项目', async () => {
    useLayoutStore.setState({ projectPickerOpen: true })
    await renderWorkspace()

    await act(async () => page.getByRole('button', { name: '继续写作', exact: true }).click())

    expect(useLayoutStore.getState().projectPickerOpen).toBe(false)
    expect(openProject).not.toHaveBeenCalled()
    expect(useProjectStore.getState().currentProject?.path).toBe(current.path)
  })

  it('在启动页选另一本书并继续后，会打开那本书并收起启动页', async () => {
    useLayoutStore.setState({ projectPickerOpen: true })
    await renderWorkspace()

    await act(async () => page.getByRole('button', { name: new RegExp(`^${other.name}`) }).click())
    await act(async () => page.getByRole('button', { name: '继续写作', exact: true }).click())

    await vi.waitFor(() => {
      expect(openProject).toHaveBeenCalledWith(other.path)
    })
    expect(useLayoutStore.getState().projectPickerOpen).toBe(false)
  })
})
