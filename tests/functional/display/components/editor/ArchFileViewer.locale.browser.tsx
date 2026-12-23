import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { setActiveProjectSessionContext } from '../../../../../src/shared/project-session-context'
import type { ProjectData } from '../../../../../src/shared/ipc-channels'
import { useLocaleStore } from '../../../../../src/stores/locale-store'
import { useProjectStore } from '../../../../../src/stores/project-store'
import { saveDirtyEditorChangesForExit, useEditorStore } from '../../../../../src/stores/editor-store'
import { toast } from '../../../../../src/components/ui/Toast'
import ArchFileViewer from '../../../../../src/components/editor/ArchFileViewer'

const PROJECT_PATH = 'C:\\novels\\arch-locale'
const project: ProjectData = {
  id: 'arch-locale-project',
  name: 'Architecture locale',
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

let container: HTMLDivElement
let root: Root
let invoke: ReturnType<typeof vi.fn>
const originalLocaleState = useLocaleStore.getState()
const originalProjectState = useProjectStore.getState()
const originalEditorState = useEditorStore.getState()

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

beforeEach(() => {
  useLocaleStore.setState({ locale: 'en-US', initialized: true })
  useProjectStore.setState({ currentProject: project, fileTree: [], loading: false })
  setActiveProjectSessionContext({
    projectId: project.id,
    projectPath: PROJECT_PATH,
  })
  invoke = vi.fn().mockResolvedValue({ success: true })
  Object.defineProperty(window, 'velaAPI', {
    configurable: true,
    value: {
      invoke,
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

describe('ArchFileViewer locale', () => {
  it.each([
    ['premise', '前提概要', '交给架构助手构思「前提概要」'],
    ['characters', '人物', '交给架构助手构思「人物」'],
    ['worldbuilding', '环境', '交给架构助手构思「环境」'],
    ['synopsis', '情节', '在「情节」页面构思或编辑'],
  ])('recognizes the actual core protocol %s and restores assistant handoff controls', async (key, label, _actionTitle) => {
    useLocaleStore.setState({ locale: 'zh-CN' })
    await act(async () => root.render(
      <ArchFileViewer tabId={`arch-${key}`} filePath={`vela://core/${key}`}
        projectKey={PROJECT_PATH} content="" savedContent="" />,
    ))
    expect(container.textContent).toContain(label)
    expect(Array.from(container.querySelectorAll('button')).some(button => (
      key === 'synopsis'
        ? button.textContent?.includes('编辑情节')
        : button.textContent?.includes('AI')
    ))).toBe(true)
    if (key === 'characters') {
      expect(container.textContent).not.toContain('只读展示')
      expect(container.querySelector('.cm-editor')).toBeNull()
      expect(container.querySelector('textarea')).toBeNull()
      expect(container.textContent).toContain('暂无角色名单。')
      expect(Array.from(container.querySelectorAll('button')).some(button => button.textContent?.includes('保存'))).toBe(false)
    } else if (key === 'premise' || key === 'worldbuilding') {
      expect(container.querySelector('.cm-editor')).toBeNull()
      expect(Array.from(container.querySelectorAll('button')).some(button => button.textContent?.includes('Markdown'))).toBe(false)
    }
  })

  it('reports a rejected save without clearing the draft and rejects exit-save', async () => {
    useLocaleStore.setState({ locale: 'zh-CN' })
    const errorToast = vi.spyOn(toast, 'error').mockImplementation(() => {})
    invoke.mockResolvedValue({ success: false, error: '磁盘已满' })
    useEditorStore.setState({ tabs: [{
      id: 'arch-save-error', name: '故事前提', type: 'arch-file',
      projectKey: PROJECT_PATH, filePath: 'vela://core/premise',
      content: '未保存的故事前提', savedContent: '', dirty: true,
    }] })
    await act(async () => root.render(
      <ArchFileViewer tabId="arch-save-error" filePath="vela://core/premise"
        projectKey={PROJECT_PATH} content="未保存的故事前提" savedContent="" />,
    ))
    await act(async () => Array.from(container.querySelectorAll('button')).find(button => button.textContent?.includes('保存'))?.click())
    expect(errorToast).toHaveBeenCalledWith(expect.stringContaining('磁盘已满'))
    expect(container.textContent).toContain('未保存的故事前提')
    expect(container.querySelector('[aria-label="有未保存的修改"]')).not.toBeNull()
    expect(useEditorStore.getState().tabs[0]).toMatchObject({ dirty: true, savedContent: '' })
    await act(async () => {
      await expect(saveDirtyEditorChangesForExit(PROJECT_PATH)).rejects.toThrow('磁盘已满')
    })
    expect(useEditorStore.getState().tabs[0].dirty).toBe(true)
  })

  it('keeps its exit-save handler while an inactive tab is unmounted', async () => {
    useEditorStore.setState({ tabs: [{
      id: 'arch-inactive', name: '故事前提', type: 'arch-file',
      projectKey: PROJECT_PATH, filePath: 'vela://core/premise',
      content: '待保存内容', savedContent: '', dirty: true,
    }] })
    await act(async () => root.render(
      <ArchFileViewer tabId="arch-inactive" filePath="vela://core/premise"
        projectKey={PROJECT_PATH} content="待保存内容" savedContent="" />,
    ))

    await act(async () => root.unmount())
    await expect(saveDirtyEditorChangesForExit(PROJECT_PATH)).resolves.toBeUndefined()
    expect(useEditorStore.getState().tabs[0]).toMatchObject({ dirty: false, savedContent: '待保存内容' })
    root = createRoot(container)
  })

  it('renders document controls and empty guidance in English', async () => {
    const generatedContent = 'A'.repeat(60)
    await act(async () => root.render(
      <ArchFileViewer
        tabId="arch-premise"
        filePath="C:\\novels\\premise.md"
        projectKey={PROJECT_PATH}
        content={generatedContent}
        savedContent=""
      />,
    ))

    await vi.waitFor(() => expect(container.textContent).toContain('characters'))
    expect(container.textContent).toContain('Save')
    expect(container.textContent).toContain('AI refine')
    expect(container.querySelector('[aria-label="Unsaved changes"]')).not.toBeNull()
    expect(Array.from(container.querySelectorAll('button')).some(button => button.textContent?.includes('Save'))).toBe(true)
    expect(Array.from(container.querySelectorAll('button')).some(button => button.textContent?.includes('AI refine'))).toBe(true)
    expect(container.textContent).not.toMatch(/字|保存|完善|重新生成/)

    let finishSave: ((value: { success: true }) => void) | undefined
    invoke.mockImplementation(() => new Promise(resolve => { finishSave = resolve }))
    await act(async () => Array.from(container.querySelectorAll('button'))
      .find(button => button.textContent?.includes('Save'))?.click())
    await vi.waitFor(() => expect(container.textContent).toContain('Saving...'))
    await act(async () => finishSave?.({ success: true }))

    await act(async () => root.unmount())
    root = createRoot(container)
    await act(async () => root.render(
      <ArchFileViewer
        tabId="arch-empty-premise"
        filePath="C:\\novels\\premise.md"
        projectKey={PROJECT_PATH}
        content=""
        savedContent=""
      />,
    ))

    await vi.waitFor(() => expect(container.textContent).toContain('AI plan'))
    expect(Array.from(container.querySelectorAll('button')).some(button => button.textContent?.includes('AI plan'))).toBe(true)
    expect(container.textContent).toContain('No content yet. Click “AI plan” in the top-right or start editing here...')
    expect(container.textContent).not.toMatch(/尚未填写内容|尚未生成内容|AI 构思|AI 生成/)
  })
})
