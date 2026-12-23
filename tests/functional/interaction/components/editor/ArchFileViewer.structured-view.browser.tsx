import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { setActiveProjectSessionContext } from '../../../../../src/shared/project-session-context'
import type { ProjectData } from '../../../../../src/shared/ipc-channels'
import { useLocaleStore } from '../../../../../src/stores/locale-store'
import { useProjectStore } from '../../../../../src/stores/project-store'
import { useEditorStore } from '../../../../../src/stores/editor-store'
import ArchFileViewer from '../../../../../src/components/editor/ArchFileViewer'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const PROJECT_PATH = 'C:\\novels\\arch-structured-view'
const project: ProjectData = {
  id: 'arch-structured-project',
  name: 'Arch structured',
  path: PROJECT_PATH,
  novelConfig: {
    genre: '', subGenre: '', targetAudience: '', totalChapters: 4, wordsPerChapter: 2500,
    plotStructure: 'three_act', narrativePOV: 'third_limited', coreOutline: '', worldSetting: '',
    goldenFinger: '', protagonistProfile: '', globalGuidance: '',
  },
  characterStates: '',
  createdAt: '',
  updatedAt: '',
}
const PREMISE = [
  '# 故事前提',
  '',
  '## 一句话故事前提 (Logline)',
  '',
  '主角必须在宗门大比中守住山门。',
  '',
  '## 核心冲突链 (Core Conflict)',
  '',
  '主角必须在 **宗门大比** 中守住山门。',
  '- 第一条压力',
  '- 第二条压力',
  '',
  '## 金手指定位',
  '',
  '能够读取古卷残页。',
].join('\n')

const originalLocaleState = useLocaleStore.getState()
const originalProjectState = useProjectStore.getState()
const originalEditorState = useEditorStore.getState()

let container: HTMLDivElement
let root: Root
let velaInvoke: ReturnType<typeof vi.fn>

beforeEach(() => {
  useLocaleStore.setState({ locale: 'zh-CN', initialized: true })
  useProjectStore.setState({ currentProject: project, fileTree: [], loading: false })
  setActiveProjectSessionContext({ projectId: project.id, projectPath: PROJECT_PATH })
  velaInvoke = vi.fn().mockResolvedValue({ success: true })
  Object.defineProperty(window, 'velaAPI', {
    configurable: true,
    value: {
      invoke: velaInvoke,
      on: vi.fn(() => () => {}),
      once: vi.fn(),
      send: vi.fn(),
    },
  })
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
})

afterEach(async () => {
  await act(async () => root.unmount())
  container.remove()
  Reflect.deleteProperty(window, 'velaAPI')
  setActiveProjectSessionContext(null)
  useLocaleStore.setState(originalLocaleState)
  useProjectStore.setState(originalProjectState)
  useEditorStore.setState(originalEditorState)
  vi.restoreAllMocks()
})

describe.each([
  ['premise', '前提概要'],
  ['worldbuilding', '环境'],
])('ArchFileViewer structured view (%s)', (key, label) => {
  it('renders premise and setting as Markdown cards without exposing a raw Markdown source mode', async () => {
    await act(async () => root.render(
      <ArchFileViewer
        tabId={`arch-${key}`}
        filePath={`vela://core/${key}`}
        projectKey={PROJECT_PATH}
        content={PREMISE}
        savedContent={PREMISE}
      />,
    ))

    expect(container.textContent).toContain(label)
    expect(container.querySelector('.cm-editor')).toBeNull()
    expect(container.querySelectorAll('textarea')).toHaveLength(0)
    expect(container.textContent).toContain('一句话故事前提')
    expect(container.textContent).toContain('核心冲突链')
    expect(container.textContent).toContain('金手指定位')
    expect(container.querySelectorAll('.assistant-content strong').length).toBeGreaterThan(0)
    expect([...container.querySelectorAll('.assistant-content strong')].map(node => node.textContent))
      .toContain('宗门大比')
    expect(container.textContent).not.toContain('**宗门大比**')
    expect(container.textContent).not.toContain('(Logline)')
    expect(container.textContent).not.toContain('(Core Conflict)')
    expect(container.textContent).not.toContain('卡片模式')
    expect(container.textContent).not.toContain('Markdown 源码')
    expect(container.textContent).toContain('新增小节')

    const editButton = Array.from(container.querySelectorAll('button')).find(button => button.textContent?.includes('编辑'))
    if (!editButton) throw new Error('Missing section edit button')
    await act(async () => editButton.click())
    const editor = container.querySelector<HTMLTextAreaElement>('textarea')
    expect(editor?.value).toContain('主角必须在宗门大比中守住山门。')
  })

  it('lets the author manually add a new section at the bottom and save it as Markdown', async () => {
    await act(async () => root.render(
      <ArchFileViewer
        tabId={`arch-add-${key}`}
        filePath={`vela://core/${key}`}
        projectKey={PROJECT_PATH}
        content={PREMISE}
        savedContent={PREMISE}
      />,
    ))

    const openComposer = Array.from(container.querySelectorAll('button'))
      .find(button => button.textContent?.includes('新增小节'))
    if (!openComposer) throw new Error('Missing add section button')
    await act(async () => openComposer.click())

    const titleInput = container.querySelector<HTMLInputElement>('input[aria-label="小节标题"]')
    const contentInput = container.querySelector<HTMLTextAreaElement>('textarea[aria-label="小节正文"]')
    if (!titleInput || !contentInput) throw new Error('Missing new section form')
    const confirmButton = () => Array.from(container.querySelectorAll<HTMLButtonElement>('button'))
      .find(button => button.textContent?.includes('添加小节'))
    expect(confirmButton()?.disabled).toBe(true)

    const newTitle = '主角的长期目标'
    const newContent = '**目标**：把离线模型带回 2000 年。'
    await act(async () => {
      const inputSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
      inputSetter?.call(titleInput, newTitle)
      titleInput.dispatchEvent(new Event('input', { bubbles: true }))
      const textareaSetter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set
      textareaSetter?.call(contentInput, newContent)
      contentInput.dispatchEvent(new Event('input', { bubbles: true }))
    })
    expect(confirmButton()?.disabled).toBe(false)
    await act(async () => confirmButton()?.click())

    expect(container.querySelector('input[aria-label="小节标题"]')).toBeNull()
    expect(container.textContent).toContain(newTitle)
    expect([...container.querySelectorAll('.assistant-content strong')].map(node => node.textContent))
      .toContain('目标')
    expect(container.textContent).not.toContain('**目标**')
    expect(container.querySelector('[aria-label="有未保存的修改"]')).not.toBeNull()

    const saveButton = Array.from(container.querySelectorAll('button')).find(button => button.textContent?.includes('保存'))
    if (!saveButton) throw new Error('Missing save button')
    await act(async () => saveButton.click())
    await vi.waitFor(() => expect(velaInvoke).toHaveBeenCalled())

    const saveCall = velaInvoke.mock.calls.find(call => call[0] === 'db:project-core-update')
    const payload = saveCall?.[1] as Record<string, string> | undefined
    const field = key === 'premise' ? 'premise' : 'worldbuilding'
    expect(payload?.[field]).toContain(`## ${newTitle}\n\n${newContent}`)
    expect(payload?.[field]).not.toContain('(Logline)')
    expect(payload?.[field]).not.toContain('(Core Conflict)')
  })
})
