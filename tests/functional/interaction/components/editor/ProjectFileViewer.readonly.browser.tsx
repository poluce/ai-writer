import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { ProjectData } from '../../../../../src/shared/ipc-channels'
import { setActiveProjectSessionContext } from '../../../../../src/shared/project-session-context'
import ProjectFileViewer from '../../../../../src/components/editor/ProjectFileViewer'
import { useLocaleStore } from '../../../../../src/stores/locale-store'
import { useProjectStore } from '../../../../../src/stores/project-store'

const PROJECT_PATH = 'C:\\novels\\projection-viewer'
const project: ProjectData = {
  id: 'projection-viewer',
  name: 'Projection viewer',
  path: PROJECT_PATH,
  novelConfig: {
    genre: '', subGenre: '', targetAudience: '', totalChapters: 4, wordsPerChapter: 2500,
    plotStructure: 'three_act', narrativePOV: 'third_limited', coreOutline: '', worldSetting: '',
    goldenFinger: '', protagonistProfile: '', globalGuidance: '', writingLanguage: 'zh-CN',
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

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

beforeEach(() => {
  useLocaleStore.setState({ locale: 'zh-CN', initialized: true })
  useProjectStore.setState({ currentProject: project, fileTree: [], loading: false })
  setActiveProjectSessionContext({
    projectId: project.id,
    projectPath: PROJECT_PATH,
  })
  invoke = vi.fn().mockResolvedValue({ success: true, commitState: 'committed' })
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
  container.style.height = '480px'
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
  vi.restoreAllMocks()
})

describe('项目文件查看器对项目信息投影只读', () => {
  it('打开普通项目文件时仍显示保存按钮', async () => {
    await act(async () => root.render(
      <ProjectFileViewer
        tabId={`${PROJECT_PATH}\\笔记.txt`}
        filePath={`${PROJECT_PATH}\\笔记.txt`}
        projectKey={PROJECT_PATH}
        content="笔记"
        savedContent="笔记"
      />,
    ))
    expect(Array.from(container.querySelectorAll('button')).some(button => button.textContent === '保存')).toBe(true)
    expect(container.textContent).not.toContain('只读投影')
  })

  it('打开项目信息投影时先解析 Markdown 再显示，且不能保存', async () => {
    await act(async () => root.render(
      <ProjectFileViewer
        tabId={`${PROJECT_PATH}\\项目信息.md`}
        filePath={`${PROJECT_PATH}\\项目信息.md`}
        projectKey={PROJECT_PATH}
        content={'这是只读投影，供打开查看。修改请到《作品设定》。不要直接改这个文件。\n\n## 当前项目信息\n\n项目名称: 潮门'}
        savedContent={'这是只读投影，供打开查看。修改请到《作品设定》。不要直接改这个文件。\n\n## 当前项目信息\n\n项目名称: 潮门'}
      />,
    ))

    expect(Array.from(container.querySelectorAll('button')).some(button => button.textContent === '保存')).toBe(false)
    expect(container.textContent).not.toContain('只读投影')
    expect(container.textContent).toContain('当前项目信息')
    expect(container.textContent).toContain('项目名称: 潮门')
    expect(container.textContent).not.toContain('## 当前项目信息')
    expect(container.querySelector('.cm-content')).toBeNull()
    expect(invoke.mock.calls.some(call => call[0] === 'fs:write-file')).toBe(false)
  })

  it('打开普通 Markdown 文件时先解析再显示，并可切换到编辑', async () => {
    await act(async () => root.render(
      <ProjectFileViewer
        tabId={`${PROJECT_PATH}\\笔记.md`}
        filePath={`${PROJECT_PATH}\\笔记.md`}
        projectKey={PROJECT_PATH}
        content={'## 章节笔记\n\n先写冲突。'}
        savedContent={'## 章节笔记\n\n先写冲突。'}
      />,
    ))

    expect(container.textContent).toContain('章节笔记')
    expect(container.textContent).not.toContain('## 章节笔记')
    expect(container.querySelector('.cm-content')).toBeNull()

    const editButton = Array.from(container.querySelectorAll('button')).find(button => button.textContent === '编辑')
    expect(editButton).toBeTruthy()
    await act(async () => {
      editButton?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    })
    expect(container.querySelector('.cm-content')).toBeTruthy()
  })
})
