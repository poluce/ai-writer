import { afterEach, describe, expect, it, vi } from 'vitest'
import { page } from 'vitest/browser'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'

import type { NovelConfig, ProjectData } from '../../../../../../src/shared/ipc-channels'
import { setActiveProjectSessionContext } from '../../../../../../src/shared/project-session-context'
import { useLocaleStore } from '../../../../../../src/stores/locale-store'
import { useProjectStore } from '../../../../../../src/stores/project-store'
import NovelConfigEditor from '../../../../../../src/components/editor/NovelConfigEditor'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const originalLocaleState = useLocaleStore.getState()
const originalProjectState = useProjectStore.getState()

let root: Root | undefined
let container: HTMLDivElement | undefined

function baseConfig(): NovelConfig {
  return {
    writingLanguage: 'zh-CN',
    genre: '仙侠',
    subGenre: '',
    targetAudience: '男频',
    totalChapters: 100,
    wordsPerChapter: 3000,
    plotStructure: 'freeform',
    narrativePOV: 'third_limited',
    coreOutline: '原始大纲',
    worldSetting: '',
    goldenFinger: '',
    protagonistProfile: '',
    globalGuidance: '',
    writingStyle: '',
    referenceWorks: '',
  }
}

function project(): ProjectData {
  return {
    id: 'novel-config-autosave',
    name: '自动保存测试',
    path: 'C:\\novels\\novel-config-autosave',
    novelConfig: baseConfig(),
    characterStates: '',
    createdAt: '',
    updatedAt: '',
  }
}

async function mount(projectData: ProjectData, saveProject: (...args: unknown[]) => Promise<boolean>) {
  useLocaleStore.setState({ locale: 'zh-CN' })
  useProjectStore.setState({ currentProject: projectData, saveProject: saveProject as never })
  setActiveProjectSessionContext({ projectId: projectData.id, projectPath: projectData.path })
  container = document.createElement('div')
  container.style.height = '800px'
  document.body.append(container)
  root = createRoot(container)
  await act(async () => root?.render(<NovelConfigEditor projectKey={projectData.path} />))
}

async function fillCoreOutline(value: string) {
  await act(async () => page.getByRole('textbox', { name: '核心大纲' }).fill(value))
}

async function startEditingCoreOutline(value: string) {
  await act(async () => {
    const sectionEdit = Array.from(document.querySelectorAll('button'))
      .find(button => button.textContent?.trim() === '编辑' && !button.hasAttribute('aria-expanded'))
    if (!(sectionEdit instanceof HTMLButtonElement)) throw new Error('核心大纲编辑按钮缺失')
    sectionEdit.click()
  })
  await fillCoreOutline(value)
}

async function unmount() {
  await act(async () => root?.unmount())
  container?.remove()
  root = undefined
  container = undefined
}

afterEach(async () => {
  if (root) await unmount()
  useLocaleStore.setState(originalLocaleState)
  useProjectStore.setState(originalProjectState)
  setActiveProjectSessionContext(null)
  vi.restoreAllMocks()
})

describe('novel config autosave lifecycle', () => {
  it('flushes a pending debounced edit when the editor unmounts and cancels the timer', async () => {
    const saveProject = vi.fn(async () => true)
    await mount(project(), saveProject)

    await startEditingCoreOutline('卸载前的大纲')
    expect(useProjectStore.getState().currentProject?.novelConfig.coreOutline).toBe('卸载前的大纲')
    expect(saveProject).not.toHaveBeenCalled()

    await unmount()

    await vi.waitFor(() => expect(saveProject).toHaveBeenCalledTimes(1), { timeout: 1500 })
    await new Promise(resolve => setTimeout(resolve, 800))
    expect(saveProject).toHaveBeenCalledTimes(1)
  })

  it('shows the failed state and recovers on the next successful autosave', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    let shouldSave = false
    const saveProject = vi.fn(async () => shouldSave)
    await mount(project(), saveProject)

    await startEditingCoreOutline('第一次保存失败')
    await expect.element(page.getByText('待保存', { exact: true })).toBeVisible()
    await vi.waitFor(
      () => expect(page.getByText('保存失败', { exact: true }).query()).not.toBeNull(),
      { timeout: 3000 },
    )
    await expect.element(page.getByText('保存失败', { exact: true })).toBeVisible()
    expect(saveProject).toHaveBeenCalledTimes(1)

    shouldSave = true
    await fillCoreOutline('第二次保存成功')
    await vi.waitFor(
      () => expect(page.getByText('已自动保存', { exact: true }).query()).not.toBeNull(),
      { timeout: 3000 },
    )
    await expect.element(page.getByText('已自动保存', { exact: true })).toBeVisible()
    expect(saveProject).toHaveBeenCalledTimes(2)
    expect(errorSpy).toHaveBeenCalledWith(
      '[NovelConfigEditor] 自动保存失败:',
      expect.any(Error),
    )
  })

  it('queues one follow-up save when edits land during an in-flight save', async () => {
    const pendingSaves: Array<() => void> = []
    const savedSnapshots: string[] = []
    const saveProject = vi.fn(() => new Promise<boolean>((resolve) => {
      savedSnapshots.push(useProjectStore.getState().currentProject?.novelConfig.coreOutline ?? '')
      pendingSaves.push(() => resolve(true))
    }))
    await mount(project(), saveProject)

    await startEditingCoreOutline('在途第一稿')
    await vi.waitFor(() => expect(saveProject).toHaveBeenCalledTimes(1), { timeout: 2000 })
    expect(savedSnapshots).toEqual(['在途第一稿'])
    expect(pendingSaves).toHaveLength(1)

    await fillCoreOutline('在途第二稿')
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 850)) })
    expect(saveProject).toHaveBeenCalledTimes(1)

    await act(async () => { pendingSaves.shift()?.() })
    await vi.waitFor(() => expect(saveProject).toHaveBeenCalledTimes(2), { timeout: 2000 })
    expect(savedSnapshots).toEqual(['在途第一稿', '在途第二稿'])

    await act(async () => { pendingSaves.shift()?.() })
    await vi.waitFor(
      () => expect(page.getByText('已自动保存', { exact: true }).query()).not.toBeNull(),
      { timeout: 2000 },
    )
    await expect.element(page.getByText('已自动保存', { exact: true })).toBeVisible()
  })
})
