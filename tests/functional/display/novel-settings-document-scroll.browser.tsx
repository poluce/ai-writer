/**
 * 界面显示：作品设定页滚动时，页头和左侧目录保持不动，只有右侧正文区域滚动。
 */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { page } from 'vitest/browser'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import '../../../src/index.css'
import NovelConfigEditor from '../../../src/components/editor/NovelConfigEditor'
import type { ProjectData } from '../../../src/shared/ipc-channels'
import { setActiveProjectSessionContext } from '../../../src/shared/project-session-context'
import { useLocaleStore } from '../../../src/stores/locale-store'
import { useProjectStore } from '../../../src/stores/project-store'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const PROJECT_PATH = 'C:\\novels\\novel-settings-document-scroll'
const longSection = '这一段用来把正文撑高，保证右侧设定区域需要单独滚动。'.repeat(24)

const project: ProjectData = {
  id: 'novel-settings-document-scroll',
  name: 'Novel settings document scroll',
  path: PROJECT_PATH,
  novelConfig: {
    writingLanguage: 'zh-CN',
    genre: '都市',
    subGenre: '',
    targetAudience: 'all',
    totalChapters: 100,
    wordsPerChapter: 3000,
    plotStructure: 'three_act',
    narrativePOV: 'third_limited',
    coreOutline: longSection,
    worldSetting: longSection,
    goldenFinger: longSection,
    protagonistProfile: longSection,
    globalGuidance: longSection,
    writingStyle: longSection,
    needsGoldenFinger: true,
  },
  characterStates: '',
  createdAt: '',
  updatedAt: '',
}

const originalLocale = useLocaleStore.getState()
const originalProject = useProjectStore.getState()
const originalViewport = { width: window.innerWidth, height: window.innerHeight }

let root: Root
let container: HTMLDivElement

function scrollParent(element: HTMLElement): HTMLElement {
  let current: HTMLElement | null = element.parentElement
  while (current) {
    const overflowY = getComputedStyle(current).overflowY
    if (overflowY === 'auto' || overflowY === 'scroll') return current
    current = current.parentElement
  }
  throw new Error('作品设定正文滚动区域缺失')
}

beforeEach(async () => {
  await page.viewport(1280, 800)
  useLocaleStore.setState({ locale: 'zh-CN', initialized: true })
  useProjectStore.setState({ currentProject: project })
  setActiveProjectSessionContext({
    projectId: project.id,
    projectPath: project.path,
  })

  container = document.createElement('div')
  container.style.width = '900px'
  container.style.height = '640px'
  document.body.append(container)
  root = createRoot(container)
})

afterEach(async () => {
  await act(async () => root.unmount())
  container.remove()
  setActiveProjectSessionContext(null)
  useLocaleStore.setState(originalLocale, true)
  useProjectStore.setState(originalProject, true)
})

afterAll(async () => {
  await page.viewport(originalViewport.width, originalViewport.height)
})

describe('作品设定正文滚动范围', () => {
  it('滚动设定正文时，页头和左侧目录保持不动', async () => {
    await act(async () => root.render(<NovelConfigEditor projectKey={PROJECT_PATH} />))

    const title = page.getByRole('heading', { name: '作品设定', exact: true }).element()
    const navItem = page.getByRole('button', { name: '核心大纲' }).element()
    const sectionHeading = page.getByRole('heading', { name: '核心大纲', exact: true }).element()
    if (!(title instanceof HTMLElement) || !(navItem instanceof HTMLElement) || !(sectionHeading instanceof HTMLElement)) {
      throw new Error('作品设定标题、目录或核心大纲章节缺失')
    }

    const coreSection = document.getElementById('novel-settings-core')
    if (!(coreSection instanceof HTMLElement)) throw new Error('核心大纲章节缺失')
    const scroller = scrollParent(coreSection)
    expect(scroller.scrollHeight, '正文内容应高于可视区域，才能单独滚动').toBeGreaterThan(scroller.clientHeight)

    const titleTop = title.getBoundingClientRect().top
    const navTop = navItem.getBoundingClientRect().top
    const sectionTop = sectionHeading.getBoundingClientRect().top
    const prose = coreSection.querySelector('[role="textbox"]')
    if (!(prose instanceof HTMLElement)) throw new Error('核心大纲正文缺失')
    const proseTop = prose.getBoundingClientRect().top

    scroller.scrollTop = 240

    expect(title.getBoundingClientRect().top, '滚动正文后页头位置应保持不变').toBeCloseTo(titleTop, 0)
    expect(navItem.getBoundingClientRect().top, '滚动正文后左侧目录位置应保持不变').toBeCloseTo(navTop, 0)
    expect(sectionHeading.getBoundingClientRect().top, '还在核心大纲范围内时，章节标题应停在正文顶部').toBeCloseTo(sectionTop, 0)
    expect(prose.getBoundingClientRect().top, '核心大纲正文应随滚动上移').toBeLessThan(proseTop - 100)
    expect(container.scrollTop, '编辑区外层不应跟着滚动').toBe(0)

    scroller.scrollTop = coreSection.offsetHeight + 48
    await vi.waitFor(() => {
      expect(page.getByRole('heading', { name: '世界观 / 初始设定', exact: true }).query()).not.toBeNull()
    })

    const worldHeading = page.getByRole('heading', { name: '世界观 / 初始设定', exact: true }).element()
    if (!(worldHeading instanceof HTMLElement)) throw new Error('世界观章节标题缺失')
    expect(page.getByRole('heading', { name: '核心大纲', exact: true }).query(), '进入下一目录后，顶部应换成世界观标题').toBeNull()
    expect(worldHeading.getBoundingClientRect().top, '进入世界观后，章节标题位置应保持不变').toBeCloseTo(sectionTop, 0)

    const goldenSection = document.getElementById('novel-settings-golden')
    const worldSection = document.getElementById('novel-settings-world')
    if (!(goldenSection instanceof HTMLElement) || !(worldSection instanceof HTMLElement)) {
      throw new Error('世界观或金手指章节缺失')
    }
    scroller.scrollTop = scroller.scrollTop
      + goldenSection.getBoundingClientRect().top
      - scroller.getBoundingClientRect().top
      - 36
    await vi.waitFor(() => {
      const pinnedHeads = Array.from(container.querySelectorAll('h2'))
        .filter(heading => (
          (heading.textContent === '世界观 / 初始设定' || heading.textContent === '金手指 / 核心卖点')
          && heading.getClientRects().length > 0
        ))
      expect(pinnedHeads, '目录切换过程中顶部只应保留一个章节标题').toHaveLength(1)
    })
  })
})
