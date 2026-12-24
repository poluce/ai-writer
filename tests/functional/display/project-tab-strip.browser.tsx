import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { page } from 'vitest/browser'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import '../../../src/index.css'
import { parseCssColor } from './display-probe'
import type { ProjectData } from '../../../src/shared/ipc-channels'
import { useLayoutStore } from '../../../src/stores/layout-store'
import { useLocaleStore } from '../../../src/stores/locale-store'
import { useProjectStore } from '../../../src/stores/project-store'
import { ProjectPickerOverlay } from '../../../src/components/layout/ProjectPickerOverlay'
import TitleBar from '../../../src/components/layout/TitleBar'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let root: Root
let container: HTMLDivElement
const originalLocaleState = useLocaleStore.getState()
const originalProjectState = useProjectStore.getState()
const originalLayoutState = useLayoutStore.getState()

const longName = '一部名字特别特别长、需要在标题栏项目标签中被稳定截断的测试小说'
const project: ProjectData = {
  id: 'tab-display',
  name: longName,
  path: 'C:\\novels\\very-long-project-folder-name',
  novelConfig: {
    genre: '', subGenre: '', targetAudience: '', totalChapters: 3, wordsPerChapter: 2500,
    plotStructure: 'three_act', narrativePOV: 'third_limited', coreOutline: '',
    worldSetting: '', goldenFinger: '', protagonistProfile: '', globalGuidance: '',
  },
  characterStates: '',
  createdAt: '',
  updatedAt: '',
}

beforeEach(async () => {
  useLocaleStore.setState({ locale: 'zh-CN', initialized: true })
  useLayoutStore.setState({ projectPickerOpen: false })
  useProjectStore.setState({
    currentProject: project,
    recentProjects: [
      { name: longName, path: project.path, updatedAt: '' },
      { name: '你还有这本事啊？', path: 'C:\\novels\\haiyou', updatedAt: '' },
    ],
    projectTabs: [
      { name: longName, path: project.path, updatedAt: '' },
      { name: '你还有这本事啊？', path: 'C:\\novels\\haiyou', updatedAt: '' },
    ],
    projectTabsReady: true,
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
  await page.viewport(1100, 240)
  container = document.createElement('div')
  container.style.width = '1100px'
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

describe('标题栏项目标签显示', () => {
  it('长书名在标签里截断，完整路径仍留给悬停说明，另一本书的标签也同时可见', async () => {
    await act(async () => root.render(<TitleBar />))

    const currentTab = page.getByRole('tab', { name: longName })
    await expect.element(currentTab).toBeVisible()
    await expect.element(page.getByRole('tab', { name: '你还有这本事啊？' })).toBeVisible()
    await expect.element(page.getByRole('button', { name: '打开项目' })).toBeVisible()

    const label = currentTab.element().querySelector('span') as HTMLElement
    expect(label.textContent).toBe(longName)
    expect(label.scrollWidth).toBeGreaterThan(label.clientWidth)
    expect(currentTab.element().closest('[role="tablist"]')?.getBoundingClientRect().height).toBeLessThanOrEqual(44)
  })

  it('标题栏中间空白处可以拖动窗口，项目标签和加号仍可点击', async () => {
    await act(async () => root.render(<TitleBar />))

    const tablist = page.getByRole('tablist', { name: '项目' })
    await expect.element(tablist).toBeVisible()
    const addButton = page.getByRole('button', { name: '打开项目' })
    await expect.element(addButton).toBeVisible()

    const tablistBox = tablist.element().getBoundingClientRect()
    const addBox = addButton.element().getBoundingClientRect()
    const emptyX = Math.min(tablistBox.right - 8, addBox.right + 24)
    const emptyY = tablistBox.top + tablistBox.height / 2
    const emptyTarget = document.elementFromPoint(emptyX, emptyY)
    expect(emptyTarget).not.toBeNull()
    expect(tablist.element().contains(emptyTarget)).toBe(true)
    expect(getComputedStyle(emptyTarget as Element).getPropertyValue('-webkit-app-region') || getComputedStyle(tablist.element()).getPropertyValue('-webkit-app-region')).toBe('drag')

    const currentTab = page.getByRole('tab', { name: longName })
    expect(getComputedStyle(currentTab.element()).getPropertyValue('-webkit-app-region')).toBe('no-drag')
    expect(getComputedStyle(addButton.element()).getPropertyValue('-webkit-app-region')).toBe('no-drag')
  })

  it('只打开一本书、最近列表还是空的时候，标题栏仍显示当前书名', async () => {
    useProjectStore.setState({
      currentProject: project,
      recentProjects: [],
      projectTabs: [],
    })
    await act(async () => root.render(<TitleBar />))

    const currentTab = page.getByRole('tab', { name: longName })
    await expect.element(currentTab).toBeVisible()
    expect(currentTab.element().textContent).toContain(longName)
  })

  it('当前项目标签和下面的工作区连成一块，不再用蓝色底边标明选中', async () => {
    container.style.height = '240px'
    await act(async () => root.render(
      <div style={{ display: 'flex', flexDirection: 'column', height: '240px' }}>
        <TitleBar />
        <div
          data-workspace=""
          style={{ flex: 1, background: 'var(--color-editor-bg)' }}
        >
          当前工作区正文
        </div>
      </div>,
    ))

    const currentTab = page.getByRole('tab', { name: longName, selected: true })
    const otherTab = page.getByRole('tab', { name: '你还有这本事啊？' })
    await expect.element(currentTab).toBeVisible()
    await expect.element(otherTab).toBeVisible()

    const titlebar = container.querySelector('.writer-topbar') as HTMLElement
    const workspace = container.querySelector('[data-workspace]') as HTMLElement
    const currentShell = currentTab.element().parentElement as HTMLElement
    const otherShell = otherTab.element().parentElement as HTMLElement
    const currentStyle = getComputedStyle(currentShell)
    const otherStyle = getComputedStyle(otherShell)
    const titlebarBox = titlebar.getBoundingClientRect()
    const currentBox = currentShell.getBoundingClientRect()
    const workspaceBg = parseCssColor(getComputedStyle(workspace).backgroundColor)
    const currentBg = parseCssColor(currentStyle.backgroundColor)
    const otherBg = parseCssColor(otherStyle.backgroundColor)
    expect(currentBox.bottom).toBeGreaterThanOrEqual(titlebarBox.bottom - 2)
    const tablist = currentTab.element().closest('[role="tablist"]') as HTMLElement
    const scroller = currentShell.parentElement as HTMLElement
    expect(scroller.offsetWidth - scroller.clientWidth).toBe(0)
    expect(tablist.getBoundingClientRect().height).toBeLessThanOrEqual(44)
    expect(currentBg.r).toBe(workspaceBg.r)
    expect(currentBg.g).toBe(workspaceBg.g)
    expect(currentBg.b).toBe(workspaceBg.b)
    expect(otherBg.a).toBeLessThan(1)
    expect(currentStyle.boxShadow).toBe('none')
  })

  it('打开项目页盖住工作区时，标题栏里的项目标签仍然看得见', async () => {
    useLayoutStore.setState({ projectPickerOpen: true })
    container.style.height = '640px'
    await page.viewport(1100, 720)
    await act(async () => root.render(
      <div style={{ display: 'flex', flexDirection: 'column', height: '640px' }}>
        <TitleBar />
        <div className="app-skin-main-region relative flex flex-1 overflow-hidden">
          <div>当前工作区正文</div>
          <ProjectPickerOverlay />
        </div>
      </div>,
    ))

    await expect.element(page.getByRole('tab', { name: longName })).toBeVisible()
    await expect.element(page.getByRole('dialog', { name: '打开项目' })).toBeVisible()
    await expect.element(page.getByRole('heading', { level: 1 })).toBeVisible()
    await expect.element(page.getByRole('button', { name: '新建项目', exact: true })).toBeVisible()
    await expect.element(page.getByRole('button', { name: '返回当前项目' })).toBeVisible()

    const tabBox = page.getByRole('tab', { name: longName }).element().getBoundingClientRect()
    const overlayBox = page.getByRole('dialog', { name: '打开项目' }).element().getBoundingClientRect()
    expect(tabBox.bottom).toBeLessThanOrEqual(overlayBox.top + 1)
  })
})
