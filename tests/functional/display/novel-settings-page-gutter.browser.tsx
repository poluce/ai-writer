/**
 * 界面显示：作品设定文档卡片与编辑区上沿、左右沿之间只留较窄的空隙。
 */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { page } from 'vitest/browser'
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest'

import '../../../src/index.css'
import NovelConfigEditor from '../../../src/components/editor/NovelConfigEditor'
import type { ProjectData } from '../../../src/shared/ipc-channels'
import { setActiveProjectSessionContext } from '../../../src/shared/project-session-context'
import { useLocaleStore } from '../../../src/stores/locale-store'
import { useProjectStore } from '../../../src/stores/project-store'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const PROJECT_PATH = 'C:\\novels\\novel-settings-gutter'
const project: ProjectData = {
  id: 'novel-settings-gutter',
  name: 'Novel settings gutter',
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
    coreOutline: 'Configured outline',
    worldSetting: '',
    goldenFinger: '',
    protagonistProfile: '',
    globalGuidance: '',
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

function settingsCard(): HTMLElement {
  const heading = Array.from(container.querySelectorAll('h1'))
    .find(element => element.textContent === '作品设定')
  if (!heading) throw new Error('作品设定标题缺失')

  let current: HTMLElement | null = heading
  while (current && current !== container) {
    const style = getComputedStyle(current)
    if (Number.parseFloat(style.borderTopWidth) > 0 && style.backgroundColor !== 'rgba(0, 0, 0, 0)') {
      return current
    }
    current = current.parentElement
  }
  throw new Error('作品设定文档卡片缺失')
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

describe('作品设定页四周留白', () => {
  it('文档卡片与编辑区上沿、左右沿之间只保留较窄空隙', async () => {
    await act(async () => root.render(<NovelConfigEditor projectKey={PROJECT_PATH} />))

    const pageBox = container.getBoundingClientRect()
    const cardBox = settingsCard().getBoundingClientRect()
    const topGap = cardBox.top - pageBox.top
    const leftGap = cardBox.left - pageBox.left
    const rightGap = pageBox.right - cardBox.right

    expect(topGap, '作品设定卡片与上沿的空隙应不超过 12 像素').toBeLessThanOrEqual(12)
    expect(leftGap, '作品设定卡片与左沿的空隙应不超过 14 像素').toBeLessThanOrEqual(14)
    expect(rightGap, '作品设定卡片与右沿的空隙应不超过 14 像素').toBeLessThanOrEqual(14)
    expect(topGap, '作品设定卡片仍应与上沿留出空隙').toBeGreaterThan(0)
    expect(leftGap, '作品设定卡片仍应与左沿留出空隙').toBeGreaterThan(0)
    expect(rightGap, '作品设定卡片仍应与右沿留出空隙').toBeGreaterThan(0)
  })

  it('编辑区拉宽后，文档卡片仍贴着左右沿，正文也不再收成窄栏', async () => {
    container.style.width = '1600px'
    await act(async () => root.render(<NovelConfigEditor projectKey={PROJECT_PATH} />))

    const pageBox = container.getBoundingClientRect()
    const cardBox = settingsCard().getBoundingClientRect()
    const prose = page.getByRole('textbox').element()
    if (!(prose instanceof HTMLElement)) throw new Error('作品设定正文缺失')
    const proseBox = prose.getBoundingClientRect()
    let documentPane: HTMLElement | null = prose.parentElement
    while (documentPane) {
      const overflowY = getComputedStyle(documentPane).overflowY
      if (overflowY === 'auto' || overflowY === 'scroll') break
      documentPane = documentPane.parentElement
    }
    if (!documentPane) throw new Error('作品设定正文区域缺失')
    const documentBox = documentPane.getBoundingClientRect()

    expect(cardBox.left - pageBox.left, '拉宽后卡片与左沿的空隙应不超过 14 像素').toBeLessThanOrEqual(14)
    expect(pageBox.right - cardBox.right, '拉宽后卡片与右沿的空隙应不超过 14 像素').toBeLessThanOrEqual(14)
    expect(documentBox.right - proseBox.right, '拉宽后正文应铺满文档区域，右侧不再留出大块空白').toBeLessThanOrEqual(8)
  })
})
