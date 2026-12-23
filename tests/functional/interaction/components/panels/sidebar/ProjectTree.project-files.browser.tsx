import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { page } from 'vitest/browser'

import type { ProjectData } from '../../../../../../src/shared/ipc-channels'
import { setActiveProjectSessionContext } from '../../../../../../src/shared/project-session-context'
import { useDraftStore } from '../../../../../../src/stores/draft-store'
import { resetEditorSessionStores, useEditorStore } from '../../../../../../src/stores/editor-store'
import { useLocaleStore } from '../../../../../../src/stores/locale-store'
import { useProjectStore } from '../../../../../../src/stores/project-store'
import { useWorkflowStore } from '../../../../../../src/stores/workflow-store'
import ProjectTree from '../../../../../../src/components/panels/sidebar/ProjectTree'

const PROJECT_PATH = 'C:\\novels\\project-files'
const PROJECT_SESSION = {
  projectId: 'project-files',
  projectPath: PROJECT_PATH,
}
const project: ProjectData = {
  id: PROJECT_SESSION.projectId,
  name: 'Project files',
  path: PROJECT_PATH,
  novelConfig: {
    genre: '', subGenre: '', targetAudience: '', totalChapters: 4, wordsPerChapter: 2500,
    plotStructure: 'three_act', narrativePOV: 'third_limited', coreOutline: 'Configured',
    worldSetting: '', goldenFinger: '', protagonistProfile: '', globalGuidance: '',
  },
  characterStates: '',
  createdAt: '',
  updatedAt: '',
}

const originalDraftState = useDraftStore.getState()
const originalEditorState = useEditorStore.getState()
const originalLocaleState = useLocaleStore.getState()
const originalProjectState = useProjectStore.getState()
const originalWorkflowState = useWorkflowStore.getState()

let container: HTMLDivElement
let root: Root

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

function treeRow(label: string): HTMLElement {
  const match = Array.from(container.querySelectorAll<HTMLElement>('.tree-item'))
    .find(row => row.textContent?.includes(label))
  if (!match) throw new Error(`tree row not found: ${label}`)
  return match
}

beforeEach(() => {
  useLocaleStore.setState({ locale: 'zh-CN', initialized: true })
  useProjectStore.setState({
    currentProject: project,
    projectSessionEpoch: 1,
    fileTree: [
      {
        name: '参考资料',
        path: `${PROJECT_PATH}\\参考资料`,
        isDir: true,
        children: [
          { name: '考据.md', path: `${PROJECT_PATH}\\参考资料\\考据.md`, isDir: false },
        ],
      },
      { name: '笔记.txt', path: `${PROJECT_PATH}\\笔记.txt`, isDir: false },
    ],
    loading: false,
  })
  useWorkflowStore.setState({ activeRuns: [], history: [] })
  useDraftStore.setState({
    draftsByChapter: {},
    loading: false,
    dataProjectKey: null,
    dataProjectSession: null,
    loadingProjectKey: null,
    loadingProjectSession: null,
  })
  resetEditorSessionStores()
  setActiveProjectSessionContext(PROJECT_SESSION)

  Object.defineProperty(window, 'velaAPI', {
    configurable: true,
    value: {
      invoke: vi.fn(async (channel: string) => {
        if (channel === 'fs:list-dir') return useProjectStore.getState().fileTree
        if (channel === 'db:draft-list-all') return []
        if (channel === 'db:blueprint-get-all') return []
        if (channel === 'db:project-core-get') {
          return { premise: '', charactersArch: '', worldbuilding: '', synopsis: '' }
        }
        if (channel === 'db:character-roster-read') {
          return { status: 'empty', revision: 0, entries: [], renderedMarkdown: '' }
        }
        if (channel === 'chapter:list-incomplete-deletions') return { success: true, operations: [] }
        if (channel === 'db:narrative-thread-list') return []
        if (channel === 'fs:read-file') return { success: true, content: '历史考据正文' }
        if (channel === 'fs:import-files') return { success: true, imported: ['导入.md'], skipped: [] }
        if (channel === 'fs:import-dropped-files') return { success: true, imported: ['拖入.md'], skipped: [] }
        throw new Error(`Unexpected IPC channel in project file tree test: ${channel}`)
      }),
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
  useDraftStore.setState(originalDraftState)
  useEditorStore.setState(originalEditorState)
  useLocaleStore.setState(originalLocaleState)
  useProjectStore.setState(originalProjectState)
  useWorkflowStore.setState(originalWorkflowState)
  vi.restoreAllMocks()
})

describe('ProjectTree project files', () => {
  it('项目分区标题右侧保留刷新和更多操作，不再重复显示书名与类型章数', async () => {
    await act(async () => root.render(<ProjectTree />))

    expect(container.textContent).not.toContain('Project files')
    expect(container.textContent).not.toContain('计划 4 章')

    const projectHeader = Array.from(container.querySelectorAll<HTMLElement>('.sidebar-section-header'))
      .find(header => header.textContent?.includes('项目'))
    if (!projectHeader) throw new Error('项目分区标题缺失')

    const refreshButton = projectHeader.querySelector<HTMLButtonElement>('button[aria-label="刷新项目数据"]')
    expect(refreshButton).toBeTruthy()

    const moreButton = projectHeader.querySelector<HTMLButtonElement>('button[aria-label="更多项目操作"]')
    if (!moreButton) throw new Error('更多项目操作按钮缺失')
    await act(async () => moreButton.click())

    const menu = container.querySelector('[role="menu"][aria-label="更多项目操作"]')
    expect(menu?.textContent).toContain('清除项目生成内容')
    expect(menu?.textContent).toContain('删除项目')
    expect(menu?.textContent).not.toContain('刷新项目数据')
  })

  it('lists project files and opens a clicked text file in the editor', async () => {
    await act(async () => root.render(<ProjectTree />))

    expect(container.textContent).toContain('项目')
    expect(container.textContent).toContain('文件')
    expect(container.textContent).toContain('作品设定')
    expect(container.textContent).not.toContain('笔记.txt')

    const filesToggle = Array.from(container.querySelectorAll<HTMLButtonElement>('.sidebar-section-header-toggle'))
      .find(button => button.textContent?.includes('文件'))
    if (!filesToggle) throw new Error('files section toggle not found')
    await act(async () => filesToggle.click())

    expect(container.querySelector('button[aria-label="导入文件"]')).toBeTruthy()
    expect(container.textContent).toContain('笔记.txt')
    expect(container.textContent).not.toContain('考据.md')

    await act(async () => treeRow('参考资料').click())
    expect(container.textContent).toContain('考据.md')

    await act(async () => treeRow('笔记.txt').click())
    const tabs = useEditorStore.getState().tabs.filter(tab => tab.type === 'project-file')
    expect(tabs).toHaveLength(1)
    expect(tabs[0]).toMatchObject({
      name: '笔记.txt',
      filePath: `${PROJECT_PATH}\\笔记.txt`,
      content: '历史考据正文',
      projectKey: PROJECT_PATH,
    })
  })

  it('imports files dropped onto the file tree', async () => {
    await act(async () => root.render(<ProjectTree />))
    const filesToggle = Array.from(container.querySelectorAll<HTMLButtonElement>('.sidebar-section-header-toggle'))
      .find(button => button.textContent?.includes('文件'))
    if (!filesToggle) throw new Error('files section toggle not found')
    await act(async () => filesToggle.click())

    const section = container.querySelectorAll('section')[1]
    if (!section) throw new Error('file section not found')
    const file = new File(['dropped'], '拖入.md', { type: 'text/markdown' })
    const dataTransfer = new DataTransfer()
    dataTransfer.items.add(file)

    const invoke = (window as unknown as { velaAPI: { invoke: ReturnType<typeof vi.fn> } }).velaAPI.invoke
    await act(async () => {
      section.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer }))
      section.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer }))
      await vi.waitFor(() => {
        expect(invoke.mock.calls.some(call => call[0] === 'fs:import-dropped-files')).toBe(true)
      })
    })
  })

  it('keeps the project tree and the file tree mutually exclusive', async () => {
    await act(async () => root.render(<ProjectTree />))

    const projectToggle = Array.from(container.querySelectorAll<HTMLButtonElement>('.sidebar-section-header-toggle'))
      .find(button => button.textContent?.includes('项目'))
    const filesToggle = Array.from(container.querySelectorAll<HTMLButtonElement>('.sidebar-section-header-toggle'))
      .find(button => button.textContent?.includes('文件'))
    if (!projectToggle || !filesToggle) throw new Error('section toggles not found')

    expect(container.textContent).toContain('作品设定')
    expect(container.textContent).not.toContain('笔记.txt')

    await act(async () => filesToggle.click())
    expect(container.textContent).toContain('笔记.txt')
    expect(container.textContent).not.toContain('作品设定')

    await act(async () => filesToggle.click())
    expect(container.textContent).not.toContain('笔记.txt')
    expect(container.textContent).not.toContain('作品设定')

    await act(async () => projectToggle.click())
    expect(container.textContent).toContain('作品设定')
    expect(container.textContent).not.toContain('笔记.txt')

    await act(async () => projectToggle.click())
    expect(container.textContent).not.toContain('作品设定')
    expect(container.textContent).not.toContain('笔记.txt')

    const headers = Array.from(container.querySelectorAll<HTMLElement>('.sidebar-section-header'))
    expect(headers).toHaveLength(2)
    expect(headers[1].getBoundingClientRect().top - headers[0].getBoundingClientRect().bottom).toBeLessThan(2)
  })

  it('鼠标悬停项目根目录的三份说明文档时显示用途提示', async () => {
    useProjectStore.setState({
      fileTree: [
        { name: '项目信息.md', path: `${PROJECT_PATH}\\项目信息.md`, isDir: false },
        { name: '规则文档.md', path: `${PROJECT_PATH}\\规则文档.md`, isDir: false },
        { name: '压缩设定.md', path: `${PROJECT_PATH}\\压缩设定.md`, isDir: false },
        { name: '笔记.txt', path: `${PROJECT_PATH}\\笔记.txt`, isDir: false },
        {
          name: '参考资料',
          path: `${PROJECT_PATH}\\参考资料`,
          isDir: true,
          children: [
            { name: '规则文档.md', path: `${PROJECT_PATH}\\参考资料\\规则文档.md`, isDir: false },
          ],
        },
      ],
    })
    await act(async () => root.render(<ProjectTree />))
    const filesToggle = Array.from(container.querySelectorAll<HTMLButtonElement>('.sidebar-section-header-toggle'))
      .find(button => button.textContent?.includes('文件'))
    if (!filesToggle) throw new Error('files section toggle not found')
    await act(async () => filesToggle.click())
    await vi.waitFor(() => {
      expect(container.textContent).toContain('项目信息.md')
      expect(container.textContent).toContain('规则文档.md')
      expect(container.textContent).toContain('压缩设定.md')
    })

    const tips = [
      { name: '项目信息.md', tip: '只读，内容来自作品设定' },
      { name: '规则文档.md', tip: '可改写，本项目给助手的规则' },
      { name: '压缩设定.md', tip: '可改写，压缩对话时会参考这里的说明' },
    ]
    for (const item of tips) {
      expect(treeRow(item.name).getAttribute('title')).toBeNull()
      await act(async () => {
        await page.getByText(item.name, { exact: true }).hover()
      })
      await vi.waitFor(() => {
        const tip = document.querySelector<HTMLElement>('[role="tooltip"]')
        expect(tip, `${item.name} 悬停后应显示说明`).not.toBeNull()
        expect(tip?.textContent).toBe(item.tip)
      })
      await act(async () => {
        await page.getByText('笔记.txt', { exact: true }).hover()
      })
      await vi.waitFor(() => {
        expect(document.querySelector('[role="tooltip"]')).toBeNull()
      })
    }

    await act(async () => treeRow('参考资料').click())
    const nestedRules = Array.from(container.querySelectorAll<HTMLElement>('.tree-item'))
      .filter(row => row.textContent?.includes('规则文档.md'))
    expect(nestedRules).toHaveLength(2)
    await act(async () => {
      await page.getByText('规则文档.md', { exact: true }).nth(1).hover()
    })
    expect(document.querySelector('[role="tooltip"]')).toBeNull()
  })
})
