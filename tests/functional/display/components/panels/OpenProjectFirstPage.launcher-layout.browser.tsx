/**
 * 启动页切换项目时，主稿区结构保持不变：没有正文进度的作品也保留进度栏和摘录位置，
 * 下面的项目列表不会因为主稿区突然收矮而整体上移。
 */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { page } from 'vitest/browser'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import '../../../../../src/index.css'
import { OpenProjectFirstPage } from '../../../../../src/components/panels/OpenProjectFirstPage'
import { useLLMStore } from '../../../../../src/stores/llm-store'
import { useLocaleStore } from '../../../../../src/stores/locale-store'
import { useProjectStore } from '../../../../../src/stores/project-store'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let root: Root
let container: HTMLDivElement
let originalViewport: { width: number; height: number }
const originalLocaleState = useLocaleStore.getState()
const originalProjectState = useProjectStore.getState()
const originalLlmState = useLLMStore.getState()

const written = {
  name: '你还有这本事啊？',
  path: 'C:\\novels\\written',
  updatedAt: '2026-12-20T15:36:07.689Z',
  snapshot: {
    lastChapterNumber: 1,
    lastChapterTitle: '最后的离线极客',
    totalWords: 7062,
    finalizedChapters: 0,
    totalChapters: 100,
    excerpt: '2026年，初秋的夜里十一点。',
  },
}

const sparse = {
  name: '掌管仙宗差点被推翻',
  path: 'C:\\novels\\sparse',
  updatedAt: '2026-11-21T17:00:36.011Z',
}

beforeEach(async () => {
  originalViewport = { width: window.innerWidth, height: window.innerHeight }
  await page.viewport(1440, 900)
  useLocaleStore.setState({ locale: 'zh-CN' })
  useProjectStore.setState({ currentProject: null, recentProjects: [written, sparse] })
  useLLMStore.setState({ models: [], defaultModelId: null })
  Object.defineProperty(window, 'velaAPI', {
    configurable: true,
    value: {
      invoke: vi.fn(async (channel: string) => {
        if (channel === 'project:recent-list') return [written, sparse]
        throw new Error(`unexpected channel ${channel}`)
      }),
      on: vi.fn(() => () => {}),
      once: vi.fn(),
      send: vi.fn(),
      setZoomLevel: vi.fn(),
      setZoomFactor: vi.fn(),
      getZoomLevel: vi.fn(() => 0),
    },
  })
  container = document.createElement('div')
  container.style.width = '1440px'
  container.style.minHeight = '900px'
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(async () => {
  await act(async () => root.unmount())
  container.remove()
  await page.viewport(originalViewport.width, originalViewport.height)
  Reflect.deleteProperty(window, 'velaAPI')
  useLocaleStore.setState(originalLocaleState)
  useProjectStore.setState(originalProjectState)
  useLLMStore.setState(originalLlmState)
})

describe('启动页切换项目时的版面稳定', () => {
  it('点开没有正文进度的作品后，进度栏和摘录位置仍在，项目列表不会上移', async () => {
    await act(async () => root.render(<OpenProjectFirstPage />))

    await expect.element(page.getByRole('heading', { level: 1 })).toHaveTextContent('你还有这本事啊？')
    await expect.element(page.getByLabelText('进度')).toBeVisible()
    await expect.element(page.getByText('上次写到')).toBeVisible()

    const projectsBefore = container.querySelector('.launcher-projects')?.getBoundingClientRect()
    const rowsBefore = [...container.querySelectorAll('.launcher-row-name')].map(node => node.textContent)
    expect(projectsBefore).toBeTruthy()
    expect(rowsBefore).toEqual(['你还有这本事啊？', '掌管仙宗差点被推翻'])

    await act(async () => page.getByRole('button', { name: /^掌管仙宗差点被推翻/ }).click())

    await expect.element(page.getByRole('heading', { level: 1 })).toHaveTextContent('掌管仙宗差点被推翻')
    await expect.element(page.getByLabelText('进度')).toBeVisible()
    await expect.element(page.getByText('上次写到')).toBeVisible()
    await expect.element(page.getByText('还没有正文')).toBeVisible()
    await expect.element(page.getByText('/ 0 章')).toBeVisible()

    const projectsAfter = container.querySelector('.launcher-projects')?.getBoundingClientRect()
    expect(projectsAfter).toBeTruthy()
    expect(Math.abs((projectsAfter?.top ?? 0) - (projectsBefore?.top ?? 0))).toBeLessThan(2)
    expect([...container.querySelectorAll('.launcher-row-name')].map(node => node.textContent)).toEqual(rowsBefore)
  })

  it('项目较多时，书目列表可以单独滚动，开始入口仍留在底部', async () => {
    const many = Array.from({ length: 12 }, (_, index) => ({
      name: `项目 ${index + 1}`,
      path: `C:\\novels\\p${index + 1}`,
      updatedAt: '2026-12-01T00:00:00.000Z',
      snapshot: written.snapshot,
    }))
    useProjectStore.setState({ currentProject: null, recentProjects: many })
    Object.defineProperty(window, 'velaAPI', {
      configurable: true,
      value: {
        invoke: vi.fn(async (channel: string) => {
          if (channel === 'project:recent-list') return many
          throw new Error(`unexpected channel ${channel}`)
        }),
        on: vi.fn(() => () => {}),
        once: vi.fn(),
        send: vi.fn(),
        setZoomLevel: vi.fn(),
        setZoomFactor: vi.fn(),
        getZoomLevel: vi.fn(() => 0),
      },
    })
    container.style.height = '720px'
    await page.viewport(1440, 720)
    await act(async () => root.render(
      <div style={{ height: 720 }}>
        <OpenProjectFirstPage />
      </div>,
    ))

    await expect.element(page.getByRole('heading', { level: 1 })).toHaveTextContent('项目 1')
    const rows = container.querySelector('.launcher-projects .launcher-rows') as HTMLElement | null
    expect(rows).toBeTruthy()
    expect(rows!.scrollHeight).toBeGreaterThan(rows!.clientHeight)
    expect(getComputedStyle(rows!).overflowY).toBe('auto')

    rows!.scrollTop = rows!.scrollHeight
    expect(rows!.scrollTop).toBeGreaterThan(0)
    await expect.element(page.getByRole('button', { name: /^项目 12/ })).toBeVisible()
    await expect.element(page.getByRole('button', { name: '新建项目', exact: true })).toBeVisible()
  })
})
