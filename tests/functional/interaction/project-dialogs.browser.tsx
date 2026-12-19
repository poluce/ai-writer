import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { act, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'

import ClearProjectDataDialog from '../../../src/components/dialogs/ClearProjectDataDialog'
import ExportDialog from '../../../src/components/dialogs/ExportDialog'
import NewProjectDialog from '../../../src/components/dialogs/NewProjectDialog'
import type { CreateProjectConfig, ProjectData } from '../../../src/shared/ipc-channels'
import { setActiveProjectSessionContext } from '../../../src/shared/project-session-context'
import { resetEditorSessionStores } from '../../../src/stores/editor-store'
import { useLocaleStore } from '../../../src/stores/locale-store'
import { useProjectStore } from '../../../src/stores/project-store'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const PROJECT_ID = 'interaction-project'
const PROJECT_PATH = 'C:\\novels\\星海余烬'

const originalLocaleState = useLocaleStore.getState()
const originalProjectState = useProjectStore.getState()

let root: Root | undefined
let container: HTMLDivElement | undefined
let bodyChildrenBeforeTest: Set<Element>

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

function project(): ProjectData {
  return {
    id: PROJECT_ID,
    name: '星海余烬',
    path: PROJECT_PATH,
    novelConfig: {
      genre: '科幻',
      subGenre: '',
      targetAudience: '全龄',
      totalChapters: 12,
      wordsPerChapter: 3000,
      plotStructure: 'three_act',
      narrativePOV: 'third_limited',
      coreOutline: '主线大纲',
      worldSetting: '',
      goldenFinger: '',
      protagonistProfile: '',
      globalGuidance: '',
      writingLanguage: 'zh-CN',
    },
    characterStates: '',
    createdAt: '',
    updatedAt: '',
  }
}

interface VelaInvokeHandler {
  (channel: string, ...args: unknown[]): unknown
}

function installVelaAPI(handler: VelaInvokeHandler) {
  const invoke = vi.fn(async (channel: string, ...args: unknown[]) => handler(channel, ...args))
  Object.defineProperty(window, 'velaAPI', {
    configurable: true,
    value: {
      invoke,
      on: vi.fn(() => () => {}),
      once: vi.fn(),
      send: vi.fn(),
      setZoomLevel: vi.fn(),
      setZoomFactor: vi.fn(),
      getZoomLevel: vi.fn(() => 0),
    },
  })
  return invoke
}

beforeEach(() => {
  bodyChildrenBeforeTest = new Set(Array.from(document.body.children))
  useLocaleStore.setState({ locale: 'zh-CN', initialized: true })
  resetEditorSessionStores()
  useProjectStore.setState({ currentProject: project(), fileTree: [], loading: false })
  setActiveProjectSessionContext({ projectId: PROJECT_ID, projectPath: PROJECT_PATH })
})

afterEach(async () => {
  if (root) {
    await act(async () => root?.unmount())
  }
  root = undefined
  container = undefined
  for (const child of Array.from(document.body.children)) {
    if (!bodyChildrenBeforeTest.has(child)) child.remove()
  }
  Reflect.deleteProperty(window, 'velaAPI')
  setActiveProjectSessionContext(null)
  resetEditorSessionStores()
  useProjectStore.setState(originalProjectState, true)
  useLocaleStore.setState(originalLocaleState, true)
})

async function mount(node: ReactNode): Promise<HTMLDivElement> {
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  await act(async () => {
    root?.render(node)
  })
  return container
}

async function mountClearDialog(
  handlers: { onClose?: () => void; onCleared?: () => void | Promise<void> } = {},
) {
  const onClose = vi.fn(handlers.onClose ?? (() => {}))
  const onCleared = vi.fn(handlers.onCleared ?? (() => {}))
  await mount(<ClearProjectDataDialog open onClose={onClose} onCleared={onCleared} />)
  return { onClose, onCleared }
}

describe('clear project data dialog interaction', () => {
  it('gates clearing on the selected data groups and submits only the selected scopes', async () => {
    const invoke = installVelaAPI((channel) => {
      if (channel === 'db:project-clear-generated-data') {
        return { success: true, cleared: ['blueprints'] }
      }
      if (channel === 'fs:list-dir') return []
      return null
    })
    const { onClose, onCleared } = await mountClearDialog()

    await expect.element(page.getByRole('dialog', { name: '清除项目生成内容' })).toBeVisible()
    const creative = page.getByRole('checkbox', { name: /^故事架构与大纲/ })
    const blueprints = page.getByRole('checkbox', { name: /^章节细纲/ })
    const generated = page.getByRole('checkbox', { name: /^草稿、定稿与审稿产物/ })
    const clearButton = page.getByRole('button', { name: '清除所选' })

    await expect.element(creative).toBeChecked()
    await expect.element(blueprints).toBeChecked()
    await expect.element(generated).toBeChecked()
    await expect.element(clearButton).toBeEnabled()

    for (const checkbox of [creative, blueprints, generated]) {
      await act(async () => {
        await checkbox.click()
      })
    }
    await expect.element(creative).not.toBeChecked()
    await expect.element(blueprints).not.toBeChecked()
    await expect.element(generated).not.toBeChecked()
    await expect.element(clearButton).toBeDisabled()

    await act(async () => {
      await blueprints.click()
    })
    await expect.element(blueprints).toBeChecked()
    await expect.element(clearButton).toBeEnabled()

    await act(async () => {
      await clearButton.click()
    })

    await vi.waitFor(() => {
      const clearCall = invoke.mock.calls.find(([channel]) => channel === 'db:project-clear-generated-data')
      expect(clearCall).toEqual([
        'db:project-clear-generated-data',
        { creativeFields: false, blueprints: true, generatedText: false },
        PROJECT_PATH,
        { projectId: PROJECT_ID, projectPath: PROJECT_PATH },
      ])
    })
    await vi.waitFor(() => expect(onCleared).toHaveBeenCalledTimes(1))
    await vi.waitFor(() => expect(onClose).toHaveBeenCalledTimes(1))
    expect(invoke.mock.calls.some(([channel]) => channel === 'fs:list-dir')).toBe(true)
  })

  it('keeps the dialog locked while clearing and closes only after follow-up work resolves', async () => {
    const clearResult = deferred<{ success: true; cleared: string[] }>()
    const followUp = deferred<void>()
    const invoke = installVelaAPI((channel) => {
      if (channel === 'db:project-clear-generated-data') return clearResult.promise
      if (channel === 'fs:list-dir') return []
      return null
    })
    const { onClose, onCleared } = await mountClearDialog({
      onCleared: () => followUp.promise,
    })

    const dialog = page.getByRole('dialog', { name: '清除项目生成内容' })
    await expect.element(dialog).toBeVisible()
    await act(async () => {
      await page.getByRole('button', { name: '清除所选' }).click()
    })
    await vi.waitFor(() => {
      expect(invoke.mock.calls.some(([channel]) => channel === 'db:project-clear-generated-data')).toBe(true)
    })

    await expect.element(page.getByRole('button', { name: '清除所选' })).toBeDisabled()
    await expect.element(page.getByRole('button', { name: '取消' })).toBeDisabled()
    const checkboxes = Array.from(document.querySelectorAll<HTMLInputElement>('input[type="checkbox"]'))
    expect(checkboxes).toHaveLength(3)
    expect(checkboxes.every(checkbox => checkbox.disabled)).toBe(true)

    await act(async () => {
      await userEvent.keyboard('{Escape}')
    })
    expect(onClose).not.toHaveBeenCalled()

    const overlay = dialog.element().parentElement
    expect(overlay).not.toBeNull()
    await act(async () => {
      overlay?.click()
    })
    expect(onClose).not.toHaveBeenCalled()

    await act(async () => {
      clearResult.resolve({
        success: true,
        cleared: ['creativeFields', 'blueprints', 'generatedText'],
      })
    })
    await vi.waitFor(() => expect(onCleared).toHaveBeenCalledTimes(1))
    expect(onClose).not.toHaveBeenCalled()
    await expect.element(page.getByRole('button', { name: '取消' })).toBeDisabled()

    await act(async () => {
      followUp.resolve()
    })
    await vi.waitFor(() => expect(onClose).toHaveBeenCalledTimes(1))
    expect(onCleared.mock.invocationCallOrder[0]).toBeLessThan(onClose.mock.invocationCallOrder[0])
  })

  it('shows an error alert and restores the controls when clearing fails', async () => {
    installVelaAPI((channel) => {
      if (channel === 'db:project-clear-generated-data') return Promise.reject(new Error('磁盘只读'))
      if (channel === 'fs:list-dir') return []
      return null
    })
    const { onClose, onCleared } = await mountClearDialog()

    await act(async () => {
      await page.getByRole('button', { name: '清除所选' }).click()
    })

    const alert = page.getByRole('alertdialog', { name: '清除失败' })
    await expect.element(alert).toBeVisible()
    await expect.element(page.getByText(/磁盘只读/)).toBeVisible()
    expect(onClose).not.toHaveBeenCalled()
    await expect.element(page.getByRole('button', { name: '取消' })).toBeDisabled()

    await act(async () => {
      await page.getByRole('button', { name: '确定' }).click()
      await vi.waitFor(() => {
        expect(document.querySelector('[role="alertdialog"]')).toBeNull()
      })
    })

    await expect.element(page.getByRole('button', { name: '取消' })).toBeEnabled()
    await expect.element(page.getByRole('button', { name: '清除所选' })).toBeEnabled()
    expect(onClose).not.toHaveBeenCalled()
    expect(onCleared).not.toHaveBeenCalled()
  })

  it('closes without clearing when the user cancels, presses Escape, or clicks the backdrop', async () => {
    const invoke = installVelaAPI(() => null)
    const { onClose, onCleared } = await mountClearDialog()
    const dialog = page.getByRole('dialog', { name: '清除项目生成内容' })
    await expect.element(dialog).toBeVisible()

    await act(async () => {
      await userEvent.keyboard('{Escape}')
    })
    expect(onClose).toHaveBeenCalledTimes(1)

    await act(async () => {
      await page.getByRole('button', { name: '取消' }).click()
    })
    expect(onClose).toHaveBeenCalledTimes(2)

    const overlay = dialog.element().parentElement
    expect(overlay).not.toBeNull()
    await act(async () => {
      overlay?.click()
    })
    expect(onClose).toHaveBeenCalledTimes(3)

    expect(onCleared).not.toHaveBeenCalled()
    expect(invoke.mock.calls.some(([channel]) => channel === 'db:project-clear-generated-data')).toBe(false)
  })
})

async function mountExportDialog() {
  const onClose = vi.fn()
  await mount(<ExportDialog isOpen onClose={onClose} />)
  return { onClose }
}

function finalizedExportSnapshot() {
  return [
    {
      draftId: 7,
      chapterNumber: 1,
      version: 2,
      title: '启程',
      content: '第一段正文。',
      finalizationId: 'finalization-1',
      contentHash: 'a'.repeat(64),
    },
  ]
}

describe('export dialog interaction', () => {
  it('exports the chosen format and outline preference, shows progress, and reports the destination', async () => {
    const writeResult = deferred<{ success: true }>()
    const invoke = installVelaAPI((channel) => {
      switch (channel) {
        case 'dialog:select-export-directory':
          return { grantId: 'grant-export', displayName: 'D:\\exports' }
        case 'db:draft-export-snapshot':
          return finalizedExportSnapshot()
        case 'db:draft-export-authority-current':
          return true
        case 'fs:grant-write-file':
          return writeResult.promise
        default:
          return null
      }
    })
    const { onClose } = await mountExportDialog()
    await expect.element(page.getByRole('dialog', { name: '导出项目' })).toBeVisible()

    await act(async () => {
      await page.getByText('纯文本 TXT', { exact: true }).click()
    })
    const outlineToggle = page.getByRole('checkbox', { name: '包含故事大纲' })
    await act(async () => {
      await outlineToggle.click()
    })
    await expect.element(outlineToggle).not.toBeChecked()

    await act(async () => {
      await page.getByRole('button', { name: '选择目录并导出' }).click()
    })

    await vi.waitFor(() => {
      expect(invoke.mock.calls.some(([channel]) => channel === 'fs:grant-write-file')).toBe(true)
    })
    const busyButton = page.getByRole('button', { name: '导出中...' })
    await expect.element(busyButton).toBeVisible()
    await expect.element(busyButton).toBeDisabled()

    await act(async () => {
      writeResult.resolve({ success: true })
    })

    await expect.element(page.getByText('已导出到：D:\\exports/星海余烬.txt')).toBeVisible()
    await expect.element(page.getByRole('button', { name: '选择目录并导出' })).toBeEnabled()
    expect(onClose).not.toHaveBeenCalled()

    const writeCall = invoke.mock.calls.find(([channel]) => channel === 'fs:grant-write-file')
    expect(writeCall).toBeDefined()
    expect(writeCall?.[1]).toBe('grant-export')
    expect(writeCall?.[2]).toBe('星海余烬.txt')
    const written = String(writeCall?.[3])
    expect(written).toContain('星海余烬')
    expect(written).toContain('第1章 启程')
    expect(written).toContain('第一段正文。')
    expect(invoke.mock.calls.some(([channel]) => channel === 'db:project-core-get')).toBe(false)
    expect(invoke.mock.calls.some(([channel]) => channel === 'fs:grant-mkdir')).toBe(false)
  })

  it('reports an export failure inline and allows the user to retry', async () => {
    let snapshotRequests = 0
    const invoke = installVelaAPI((channel) => {
      if (channel === 'dialog:select-export-directory') {
        return { grantId: 'grant-failure', displayName: 'D:\\exports' }
      }
      if (channel === 'db:draft-export-snapshot') {
        snapshotRequests += 1
        return []
      }
      return null
    })
    await mountExportDialog()

    const exportButton = page.getByRole('button', { name: '选择目录并导出' })
    await act(async () => {
      await exportButton.click()
    })
    await expect.element(page.getByText('无可导出的章节（无定稿章节）')).toBeVisible()
    await expect.element(exportButton).toBeEnabled()
    expect(snapshotRequests).toBe(1)

    await act(async () => {
      await exportButton.click()
    })
    await vi.waitFor(() => expect(snapshotRequests).toBe(2))
    await expect.element(page.getByText('无可导出的章节（无定稿章节）')).toBeVisible()
    expect(invoke.mock.calls.some(([channel]) => channel.startsWith('fs:grant-'))).toBe(false)
  })

  it('stays idle when the destination picker is dismissed', async () => {
    const invoke = installVelaAPI((channel) => {
      if (channel === 'dialog:select-export-directory') return null
      return null
    })
    await mountExportDialog()

    const exportButton = page.getByRole('button', { name: '选择目录并导出' })
    await act(async () => {
      await exportButton.click()
    })
    await vi.waitFor(() => {
      expect(invoke).toHaveBeenCalledWith('dialog:select-export-directory')
    })

    await expect.element(exportButton).toBeEnabled()
    await expect.element(exportButton).toBeVisible()
    expect(invoke.mock.calls.some(([channel]) => channel === 'db:draft-export-snapshot')).toBe(false)
    expect(invoke.mock.calls.some(([channel]) => channel.startsWith('fs:grant-'))).toBe(false)
  })
})

describe('new project dialog interaction', () => {
  it('enables creation only after required fields are filled and recovers from a failed create attempt', async () => {
    const createResult = deferred<boolean>()
    const createProject = vi.fn(() => createResult.promise)
    useProjectStore.setState({ createProject: createProject as never })
    const onClose = vi.fn()
    await mount(<NewProjectDialog open onClose={onClose} />)

    await expect.element(page.getByRole('dialog', { name: '新建项目' })).toBeVisible()
    const titleInput = page.getByPlaceholder('如：斗破苍穹')
    const pathInput = page.getByPlaceholder('选择项目保存目录')
    const createButton = page.getByRole('button', { name: '创建项目' })
    await expect.element(titleInput).toBeVisible()
    await expect.element(titleInput).toHaveFocus()
    await expect.element(createButton).toBeDisabled()

    await act(async () => {
      await titleInput.fill('星海余烬')
    })
    await expect.element(createButton).toBeDisabled()

    await act(async () => {
      await pathInput.fill('C:\\novels\\星海余烬')
    })
    await expect.element(createButton).toBeEnabled()

    await act(async () => {
      await titleInput.click()
    })
    await act(async () => {
      await userEvent.keyboard('{Enter}')
    })
    await vi.waitFor(() => expect(createProject).toHaveBeenCalledTimes(1))
    expect(createProject).toHaveBeenCalledWith({
      name: '星海余烬',
      path: 'C:\\novels\\星海余烬',
      genre: '',
      targetAudience: '',
      writingLanguage: 'zh-CN',
    } satisfies CreateProjectConfig)

    const creatingButton = page.getByRole('button', { name: '创建中...' })
    await expect.element(creatingButton).toBeVisible()
    await expect.element(creatingButton).toBeDisabled()

    await act(async () => {
      createResult.resolve(false)
    })

    await expect.element(page.getByRole('button', { name: '创建项目' })).toBeEnabled()
    await expect.element(titleInput).toHaveValue('星海余烬')
    await expect.element(pathInput).toHaveValue('C:\\novels\\星海余烬')
    expect(onClose).not.toHaveBeenCalled()
  })
})
