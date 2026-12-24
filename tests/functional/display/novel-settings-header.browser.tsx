/**
 * 界面显示：作品设定页头收成两行，完成时不再重复展示进度说明。
 */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { page } from 'vitest/browser'
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest'

import '../../../src/index.css'
import NovelConfigEditor from '../../../src/components/editor/NovelConfigEditor'
import type { NovelConfig, ProjectData } from '../../../src/shared/ipc-channels'
import { setActiveProjectSessionContext } from '../../../src/shared/project-session-context'
import { useLocaleStore } from '../../../src/stores/locale-store'
import { useProjectStore } from '../../../src/stores/project-store'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const PROJECT_PATH = 'C:\\novels\\novel-settings-header'

function config(overrides: Partial<NovelConfig> = {}): NovelConfig {
  return {
    writingLanguage: 'zh-CN',
    genre: '都市',
    subGenre: '都市科技',
    targetAudience: '全龄',
    totalChapters: 100,
    wordsPerChapter: 3000,
    plotStructure: 'three_act',
    narrativePOV: 'third_limited',
    coreOutline: '主角带着本地模型回到过去。',
    worldSetting: '近未来都市。',
    goldenFinger: '本地旗舰模型。',
    protagonistProfile: '冷静的工程师。',
    globalGuidance: '每章留一个钩子。',
    writingStyle: '短句，少解释。',
    referenceWorks: '',
    needsGoldenFinger: true,
    ...overrides,
  }
}

function project(novelConfig: NovelConfig): ProjectData {
  return {
    id: 'novel-settings-header',
    name: 'Novel settings header',
    path: PROJECT_PATH,
    novelConfig,
    characterStates: '',
    createdAt: '',
    updatedAt: '',
  }
}

const originalLocale = useLocaleStore.getState()
const originalProject = useProjectStore.getState()
const originalViewport = { width: window.innerWidth, height: window.innerHeight }

let root: Root
let container: HTMLDivElement

async function mount(novelConfig: NovelConfig) {
  useProjectStore.setState({ currentProject: project(novelConfig) })
  setActiveProjectSessionContext({
    projectId: 'novel-settings-header',
    projectPath: PROJECT_PATH,
  })
  await act(async () => root.render(<NovelConfigEditor projectKey={PROJECT_PATH} />))
}

beforeEach(async () => {
  await page.viewport(1280, 800)
  useLocaleStore.setState({ locale: 'zh-CN', initialized: true })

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

describe('作品设定页头', () => {
  it('设定写完后，标题和编辑按钮在同一行，只保留完成数', async () => {
    await mount(config())

    const title = page.getByRole('heading', { name: '作品设定', exact: true })
    const coordinates = page.getByRole('button', { name: '编辑', exact: true, expanded: false })
    await expect.element(title).toBeVisible()
    await expect.element(coordinates).toBeVisible()
    expect(page.getByRole('button', { name: '编辑作品坐标' }).query()).toBeNull()
    await expect.element(page.getByText('6 / 6', { exact: true })).toBeVisible()

    expect(page.getByRole('button', { name: '补齐设定', exact: true }).query()).toBeNull()
    expect(page.getByText('设定完成', { exact: true }).query()).toBeNull()
    expect(page.getByText('全部设定已填写', { exact: true }).query()).toBeNull()
    expect(page.getByText('自动保存', { exact: true }).query()).toBeNull()

    const titleBox = title.element().getBoundingClientRect()
    const actionBox = coordinates.element().getBoundingClientRect()
    expect(Math.abs(titleBox.top + titleBox.height / 2 - (actionBox.top + actionBox.height / 2)))
      .toBeLessThanOrEqual(6)
    const headerEditStyle = getComputedStyle(coordinates.element())
    const sectionEdit = page.getByRole('button', { name: '编辑', exact: true }).elements()
      .find(button => button !== coordinates.element())
    if (!sectionEdit) throw new Error('正文编辑按钮缺失')
    expect(headerEditStyle.backgroundColor, '页头编辑按钮应有实心底色').not.toBe('rgba(0, 0, 0, 0)')
    expect(headerEditStyle.backgroundColor, '页头编辑按钮应比正文编辑更醒目')
      .not.toBe(getComputedStyle(sectionEdit).backgroundColor)

    const labels = ['类型', '受众', '结构', '视角', '语言', '篇幅']
    const labelBoxes = labels.map(label => {
      const match = Array.from(container.querySelectorAll('span'))
        .find(element => element.textContent === label)
      if (!match) throw new Error(`坐标分组缺失: ${label}`)
      return match.getBoundingClientRect()
    })
    for (let index = 1; index < labelBoxes.length; index += 1) {
      const previous = labelBoxes[index - 1]
      const current = labelBoxes[index]
      const sameRow = Math.abs(previous.top - current.top) <= 4
      expect(
        sameRow ? current.left : current.top,
        `${labels[index]} 应排在 ${labels[index - 1]} 之后`,
      ).toBeGreaterThan(sameRow ? previous.left : previous.top)
    }
    await expect.element(page.getByText('都市 / 都市科技', { exact: true })).toBeVisible()
    await expect.element(page.getByText('简体中文', { exact: true })).toBeVisible()
    await expect.element(page.getByText('100 章 · 每章至少 3000 字', { exact: true })).toBeVisible()
  })

  it('设定未齐时，页头显示补齐设定和待补项', async () => {
    await mount(config({ worldSetting: '', writingStyle: '' }))

    await expect.element(page.getByRole('button', { name: '补齐设定', exact: true })).toBeVisible()
    await expect.element(page.getByText('4 / 6', { exact: true })).toBeVisible()
    await expect.element(page.getByText(/待补：/)).toBeVisible()
  })
})
