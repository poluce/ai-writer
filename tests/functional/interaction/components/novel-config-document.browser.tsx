import { afterEach, describe, expect, it, vi } from 'vitest'
import { page } from 'vitest/browser'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'

import type { NovelConfig, ProjectData } from '../../../../src/shared/ipc-channels'
import { setActiveProjectSessionContext } from '../../../../src/shared/project-session-context'
import { useAgentStore } from '../../../../src/stores/agent-store'
import { useLayoutStore } from '../../../../src/stores/layout-store'
import { useLocaleStore } from '../../../../src/stores/locale-store'
import { useProjectStore } from '../../../../src/stores/project-store'
import '../../../../src/index.css'
import NovelConfigEditor from '../../../../src/components/editor/NovelConfigEditor'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const originalLocaleState = useLocaleStore.getState()
const originalProjectState = useProjectStore.getState()
const originalLayoutState = useLayoutStore.getState()
const originalAgentState = useAgentStore.getState()

let root: Root | undefined
let container: HTMLDivElement | undefined

function baseConfig(): NovelConfig {
  return {
    writingLanguage: 'zh-CN',
    genre: '仙侠',
    subGenre: '修仙',
    targetAudience: '男频',
    totalChapters: 100,
    wordsPerChapter: 3000,
    plotStructure: 'freeform',
    narrativePOV: 'third_limited',
    narrativeThreadDormantChapterThreshold: 3,
    coreOutline: '散修李宣灵根劣等，寿元将尽，靠着逆命道鉴逆炼死煞。',
    worldSetting: '',
    goldenFinger: '逆命道鉴。',
    protagonistProfile: '李宣，寒微出身，极擅忍耐。',
    globalGuidance: '每章留一个可回收的钩子。',
    writingStyle: '',
    referenceWorks: '',
    needsGoldenFinger: true,
  }
}

function project(): ProjectData {
  return {
    id: 'document-page',
    name: '掌管仙宗差点被推翻',
    path: 'C:\\novels\\document-page',
    novelConfig: baseConfig(),
    characterStates: '',
    createdAt: '',
    updatedAt: '',
  }
}

function scrollParent(element: HTMLElement): HTMLElement {
  let current: HTMLElement | null = element.parentElement
  while (current) {
    const overflowY = getComputedStyle(current).overflowY
    if (overflowY === 'auto' || overflowY === 'scroll') return current
    current = current.parentElement
  }
  throw new Error('作品设定正文滚动区域缺失')
}

async function mount(projectData: ProjectData, saveProject = vi.fn(async () => true)) {
  useLocaleStore.setState({ locale: 'zh-CN' })
  useProjectStore.setState({ currentProject: projectData, saveProject: saveProject as never })
  setActiveProjectSessionContext({ projectId: projectData.id, projectPath: projectData.path })
  container = document.createElement('div')
  container.style.height = '800px'
  document.body.append(container)
  root = createRoot(container)
  await act(async () => root?.render(<NovelConfigEditor projectKey={projectData.path} />))
  return saveProject
}

afterEach(async () => {
  await act(async () => root?.unmount())
  container?.remove()
  root = undefined
  container = undefined
  useLocaleStore.setState(originalLocaleState)
  useProjectStore.setState(originalProjectState)
  useLayoutStore.setState(originalLayoutState)
  useAgentStore.setState(originalAgentState)
  setActiveProjectSessionContext(null)
})

describe('novel config as a document', () => {
  it('renders the document title and sections without a manual save button', async () => {
    await mount(project())

    await expect.element(page.getByRole('heading', { name: '作品设定', exact: true })).toBeVisible()
    await expect.element(page.getByRole('heading', { name: '核心大纲', exact: true })).toBeVisible()
    await act(async () => page.getByRole('button', { name: '世界观与规则' }).click())
    await expect.element(page.getByRole('heading', { name: '世界观 / 初始设定', exact: true })).toBeVisible()
    await act(async () => page.getByRole('button', { name: '写作要求', exact: true }).click())
    await expect.element(page.getByRole('heading', { name: '写作要求', exact: true })).toBeVisible()
    await act(async () => page.getByRole('button', { name: '文风配置', exact: true }).click())
    await expect.element(page.getByRole('heading', { name: '文风配置', exact: true })).toBeVisible()
    expect(page.getByRole('heading', { name: '参考作品', exact: true }).query()).toBeNull()
    await expect.element(page.getByRole('button', { name: '补齐设定', exact: true })).toBeVisible()
    expect(page.getByRole('button', { name: '保存', exact: true }).query()).toBeNull()
  })

  it('offers a generate action for an empty core outline', async () => {
    const projectData = project()
    projectData.novelConfig.coreOutline = ''
    await mount(projectData)

    await expect.element(page.getByRole('button', { name: '生成核心大纲', exact: true })).toBeVisible()
    await expect.element(page.getByText('还没有核心大纲。', { exact: true })).toBeVisible()

    await act(async () => page.getByRole('button', { name: '手动填写', exact: true }).first().click())
    await expect.element(page.getByRole('button', { name: '生成核心大纲', exact: true })).toBeVisible()
  })

  it('sends an empty core outline request to the main assistant input instead of generating in the page', async () => {
    const projectData = project()
    projectData.novelConfig.coreOutline = ''
    const sendMessage = vi.fn(async () => {})
    useAgentStore.setState({ sendMessage: sendMessage as never })
    useLayoutStore.setState({ aiPanelOpen: false, rightView: 'architect' })
    await mount(projectData)

    await act(async () => page.getByRole('button', { name: '生成核心大纲', exact: true }).click())

    expect(useLayoutStore.getState()).toMatchObject({ aiPanelOpen: true, rightView: 'agent' })
    expect(sendMessage).toHaveBeenCalledWith(expect.stringContaining('novel_config'), 'general')
    expect(sendMessage).toHaveBeenCalledWith(expect.stringContaining('coreOutline'), 'general')
    expect(sendMessage).toHaveBeenCalledWith(expect.stringContaining('核心大纲'), 'general')
  })

  it('keeps project coordinates closed until the author asks for them', async () => {
    await mount(project())

    expect(page.getByRole('combobox', { name: '写作语言' }).query()).toBeNull()
    await act(async () => page.getByRole('button', { name: '编辑', exact: true, expanded: false }).click())
    await expect.element(page.getByRole('combobox', { name: '写作语言' })).toBeVisible()
    await expect.element(page.getByRole('combobox', { name: '金手指' })).toBeVisible()
  })

  it('edits prose in place and auto-saves without a save action', async () => {
    const saveProject = await mount(project())

    const editButton = Array.from(document.querySelectorAll('button'))
      .find(button => button.textContent?.trim() === '编辑' && !button.hasAttribute('aria-expanded'))
    const clearBeforeEdit = page.getByRole('button', { name: '清除内容', exact: true }).element()
    if (!(editButton instanceof HTMLButtonElement) || !(clearBeforeEdit instanceof HTMLElement)) {
      throw new Error('核心大纲编辑或清除内容按钮缺失')
    }
    expect(clearBeforeEdit.getBoundingClientRect().left, '未点编辑时，清除内容也应在编辑按钮右侧').toBeGreaterThan(editButton.getBoundingClientRect().right - 1)

    await act(async () => {
      editButton.click()
    })
    const editor = page.getByRole('textbox', { name: '核心大纲' })
    const editorBox = editor.element()
    if (!(editorBox instanceof HTMLTextAreaElement)) throw new Error('核心大纲编辑框缺失')
    expect(editorBox.getBoundingClientRect().height, '进入编辑后，文本框高度应贴近正文，不应留下大块空白').toBeLessThan(200)
    const doneButton = page.getByRole('button', { name: '完成', exact: true }).element()
    const clearButton = page.getByRole('button', { name: '清除内容', exact: true }).element()
    if (!(doneButton instanceof HTMLElement) || !(clearButton instanceof HTMLElement)) {
      throw new Error('完成或清除内容按钮缺失')
    }
    expect(clearButton.getBoundingClientRect().left, '清除内容应在完成按钮右侧').toBeGreaterThan(doneButton.getBoundingClientRect().right - 1)
    expect(Math.abs(clearButton.getBoundingClientRect().top - doneButton.getBoundingClientRect().top), '清除内容应与完成按钮同一行').toBeLessThan(8)
    expect(clearButton.getBoundingClientRect().bottom, '清除内容不应再出现在正文下方').toBeLessThan(editorBox.getBoundingClientRect().top)
    await act(async () => editor.fill('李宣决定先夺回被宗门扣下的灵田。'))
    expect(useProjectStore.getState().currentProject?.novelConfig.coreOutline).toBe('李宣决定先夺回被宗门扣下的灵田。')

    await vi.waitFor(() => expect(saveProject).toHaveBeenCalled(), { timeout: 3000 })
    await expect.element(page.getByText('李宣决定先夺回被宗门扣下的灵田。', { exact: true })).toBeVisible()
  })

  it('shows writing rules and writing style as separate directory sections', async () => {
    const projectData = project()
    projectData.novelConfig.worldSetting = '灵气复苏后的宗门秩序。'
    projectData.novelConfig.writingStyle = '短句，少解释。'
    await mount(projectData)

    await expect.element(page.getByRole('button', { name: '写作要求', exact: true })).toBeVisible()
    await expect.element(page.getByRole('button', { name: '文风配置', exact: true })).toBeVisible()
    expect(page.getByRole('button', { name: '写作纪律' }).query()).toBeNull()
    expect(page.getByRole('heading', { name: '参考作品', exact: true }).query()).toBeNull()

    await act(async () => page.getByRole('button', { name: '写作要求', exact: true }).click())
    await expect.element(page.getByRole('heading', { name: '写作要求', exact: true })).toBeVisible()
    expect(container?.querySelector('.novel-settings-scope-head')?.textContent).toContain('重新生成')
    expect(container?.querySelector('.novel-settings-scope-head')?.textContent).toContain('编辑')

    await act(async () => page.getByRole('button', { name: '文风配置', exact: true }).click())
    await expect.element(page.getByRole('heading', { name: '文风配置', exact: true })).toBeVisible()
    await expect.element(page.getByText('6 / 6', { exact: true })).toBeVisible()
    expect(page.getByRole('button', { name: '补齐设定', exact: true }).query()).toBeNull()
    expect(document.querySelector('.novel-settings-nav-item .novel-settings-nav-dot.pending')).toBeNull()
  })

  it('keeps the clicked margin item active while the document scrolls to that section', async () => {
    const projectData = project()
    const longSection = '这一段用来把章节撑高，保证点击目录后页面需要滚动才能到达目标。'.repeat(18)
    projectData.novelConfig.coreOutline = longSection
    projectData.novelConfig.worldSetting = longSection
    projectData.novelConfig.goldenFinger = longSection
    projectData.novelConfig.protagonistProfile = longSection
    projectData.novelConfig.globalGuidance = longSection
    projectData.novelConfig.writingStyle = longSection
    await mount(projectData)
    if (container) container.style.height = '360px'

    const title = page.getByRole('heading', { name: '作品设定', exact: true }).element()
    const navItem = page.getByRole('button', { name: '文风配置', exact: true }).element()
    const currentHeading = page.getByRole('heading', { name: '核心大纲', exact: true }).element()
    if (!(title instanceof HTMLElement) || !(navItem instanceof HTMLElement) || !(currentHeading instanceof HTMLElement)) {
      throw new Error('作品设定标题、目录或核心大纲章节缺失')
    }
    const titleTop = title.getBoundingClientRect().top
    const navTop = navItem.getBoundingClientRect().top
    const headingTop = currentHeading.getBoundingClientRect().top

    await act(async () => page.getByRole('button', { name: '文风配置', exact: true }).click())
    expect(document.querySelector('.novel-settings-nav-item.active')?.textContent).toContain('文风配置')

    const styleSection = document.getElementById('novel-settings-style')
    const sectionHeading = page.getByRole('heading', { name: '文风配置', exact: true }).element()
    if (!(styleSection instanceof HTMLElement) || !(sectionHeading instanceof HTMLElement)) {
      throw new Error('文风配置章节缺失')
    }
    const documentScroller = scrollParent(styleSection)
    const deadline = Date.now() + 1500
    let reached = false
    while (Date.now() < deadline) {
      expect(
        document.querySelector('.novel-settings-nav-item.active')?.textContent,
        '滚动过程中目录高亮应一直停在文风配置',
      ).toContain('文风配置')
      expect(title.getBoundingClientRect().top, '点击目录后页头应保持不动').toBeCloseTo(titleTop, 0)
      expect(navItem.getBoundingClientRect().top, '点击目录后左侧目录应保持不动').toBeCloseTo(navTop, 0)
      expect(sectionHeading.getBoundingClientRect().top, '点击目录后章节标题应保持不动').toBeCloseTo(headingTop, 0)
      if (Math.abs(styleSection.getBoundingClientRect().top - documentScroller.getBoundingClientRect().top) < 64) {
        reached = true
        break
      }
      await new Promise(resolve => setTimeout(resolve, 32))
    }
    expect(reached, '点击文风配置后应只滚动正文到该章节').toBe(true)
    expect(documentScroller.scrollTop, '正文区域应发生滚动').toBeGreaterThan(0)
  })
})
