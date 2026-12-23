import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { setActiveProjectSessionContext } from '../../../../../../src/shared/project-session-context'
import { resetEditorSessionStores, useEditorStore } from '../../../../../../src/stores/editor-store'
import { useLayoutStore } from '../../../../../../src/stores/layout-store'
import { useLocaleStore } from '../../../../../../src/stores/locale-store'
import { useProjectStore } from '../../../../../../src/stores/project-store'
import EditorArea from '../../../../../../src/components/panels/EditorArea'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const projectPath = 'C:\\novels\\editor-area-tabs'
const project = {
  id: 'editor-area-tabs',
  name: '测试项目',
  path: projectPath,
  novelConfig: {
    genre: '仙侠',
    coreOutline: '大纲',
    worldSetting: '世界',
    goldenFinger: '金手指',
    protagonistProfile: '主角',
  },
  characterStates: '',
  createdAt: '',
  updatedAt: '',
}
const outlineTabs = [
  { id: 'outline-1', name: '大纲甲', type: 'outline' as const, content: '甲正文', projectKey: projectPath },
  { id: 'outline-2', name: '大纲乙', type: 'outline' as const, content: '乙正文', projectKey: projectPath },
  { id: 'outline-3', name: '大纲丙', type: 'outline' as const, content: '丙正文', dirty: true, projectKey: projectPath },
]

let root: Root | undefined
let container: HTMLDivElement | undefined
const originalEditorState = useEditorStore.getState()
const originalLocaleState = useLocaleStore.getState()
const originalProjectState = useProjectStore.getState()
const originalLayoutState = useLayoutStore.getState()

beforeEach(() => {
  useLocaleStore.setState({ locale: 'zh-CN' })
  useProjectStore.setState({ currentProject: project as never })
  setActiveProjectSessionContext({ projectId: project.id, projectPath })
  resetEditorSessionStores()
  useLayoutStore.setState({ ...originalLayoutState, sidebarView: 'project', activeRailItem: 'project' })
  useEditorStore.setState({ tabs: outlineTabs, activeTabId: 'outline-1' })
  container = document.createElement('div')
  container.style.width = '1200px'
  container.style.height = '760px'
  document.body.append(container)
  root = createRoot(container)
})

afterEach(async () => {
  await act(async () => root?.unmount())
  container?.remove()
  root = undefined
  container = undefined
  useEditorStore.setState(originalEditorState)
  useLocaleStore.setState(originalLocaleState)
  useProjectStore.setState(originalProjectState)
  useLayoutStore.setState(originalLayoutState)
  setActiveProjectSessionContext(null)
})

async function renderEditorArea() {
  await act(async () => {
    root?.render(<EditorArea />)
    await Promise.resolve()
  })
}

async function flush() {
  await act(async () => {
    await Promise.resolve()
  })
}

function tabSpan(name: string): HTMLElement {
  const span = Array.from(container?.querySelectorAll<HTMLElement>('span') ?? []).find(
    element => element.classList.contains('max-w-[120px]') && element.textContent === name,
  )
  if (!span) throw new Error(`tab not found: ${name}`)
  return span
}

async function clickTab(name: string) {
  await act(async () => {
    tabSpan(name).click()
  })
}

async function openTabContextMenu(name: string) {
  const tab = tabSpan(name).parentElement
  if (!tab) throw new Error(`tab container not found: ${name}`)
  await act(async () => {
    tab.dispatchEvent(new MouseEvent('contextmenu', {
      bubbles: true,
      cancelable: true,
      clientX: 160,
      clientY: 80,
    }))
  })
}

/** 当前 tab 条上按标题查找的操作按钮。 */
async function clickTitleButton(title: string) {
  const button = container?.querySelector<HTMLButtonElement>(`button[aria-label="${title}"]`)
  if (!button) throw new Error(`title button not found: ${title}`)
  await act(async () => {
    button.click()
  })
}

/** Tab 右键/三个点菜单中的按钮（文本可能带 ⌘W 快捷键提示）。 */
function menuButton(label: string): HTMLButtonElement | undefined {
  return Array.from(container?.querySelectorAll<HTMLButtonElement>('button') ?? []).find((button) => {
    const text = (button.textContent ?? '').replace(/\s+/g, '')
    return text === label || text === `${label}⌘W`
  })
}

/** Radix Dialog 通过 Portal 挂到 document.body；按可见文案查找弹窗按钮。 */
function dialogButton(label: string): HTMLButtonElement | undefined {
  return Array.from(document.body.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')).find(
    button => (button.textContent ?? '').trim() === label,
  )
}

function dialogElement(): HTMLElement | null {
  return document.body.querySelector<HTMLElement>('[role="dialog"]')
}

async function pressCloseTabShortcut() {
  await act(async () => {
    window.dispatchEvent(new KeyboardEvent('keydown', {
      key: 'w',
      ctrlKey: true,
      bubbles: true,
      cancelable: true,
    }))
  })
}

describe('EditorArea tab workspace interactions', () => {
  it('auto-opens the project config tab and switches outline tabs with the tab bar arrows', async () => {
    await renderEditorArea()

    const configId = useEditorStore.getState().activeTabId
    expect(useEditorStore.getState().tabs.map(tab => tab.name)).toEqual([
      '大纲甲',
      '大纲乙',
      '大纲丙',
      '作品设定',
    ])
    expect(configId).toContain('config:')

    await clickTab('大纲甲')
    expect(useEditorStore.getState().activeTabId).toBe('outline-1')
    expect(container?.querySelector('pre')?.textContent).toBe('甲正文')

    await clickTitleButton('下一个编辑器')
    expect(useEditorStore.getState().activeTabId).toBe('outline-2')
    expect(container?.querySelector('pre')?.textContent).toBe('乙正文')

    await clickTitleButton('上一个编辑器')
    expect(useEditorStore.getState().activeTabId).toBe('outline-1')
    expect(container?.querySelector('pre')?.textContent).toBe('甲正文')

    // 第一个 Tab 继续向左循环到最后一个 Tab（自动打开的配置 Tab）。
    await clickTitleButton('上一个编辑器')
    expect(useEditorStore.getState().activeTabId).toBe(configId)
    expect(container?.querySelector('pre')).toBeNull()
  })

  it('closes the active tab with Ctrl+W, asking first when the tab is dirty', async () => {
    await renderEditorArea()
    const configId = useEditorStore.getState().activeTabId

    await clickTab('大纲丙')
    await pressCloseTabShortcut()
    await vi.waitFor(() => expect(dialogElement()).not.toBeNull())
    expect(dialogElement()?.textContent).toContain('关闭未保存的文件')
    expect(dialogElement()?.textContent).toContain('「大纲丙」有未保存的修改。是否放弃修改并关闭？')
    await act(async () => dialogButton('取消')?.click())
    await vi.waitFor(() => expect(dialogElement()).toBeNull())
    expect(useEditorStore.getState().tabs.some(tab => tab.id === 'outline-3')).toBe(true)

    // 未保存的 Tab 保持打开；切到干净的 Tab 后 Ctrl+W 直接关闭它。
    await clickTab('大纲乙')
    await pressCloseTabShortcut()
    await vi.waitFor(() => expect(useEditorStore.getState().tabs.some(tab => tab.id === 'outline-2')).toBe(false))
    expect(useEditorStore.getState().activeTabId).toBe(configId)
    expect(useEditorStore.getState().tabs.map(tab => tab.id)).toEqual(['outline-1', 'outline-3', configId])
  })

  it('jumps to an open editor from the more menu and closes the menu', async () => {
    await renderEditorArea()
    const configId = useEditorStore.getState().activeTabId
    await clickTab('大纲甲')

    await clickTitleButton('已打开的编辑器')
    expect(menuButton('关闭其他')).toBeDefined()
    expect(menuButton('关闭右侧所有')).toBeDefined()
    expect(menuButton('关闭所有')).toBeDefined()
    expect(menuButton('大纲甲')).toBeDefined()
    expect(menuButton('大纲乙')).toBeDefined()
    expect(menuButton('大纲丙')).toBeDefined()
    expect(menuButton('作品设定')).toBeDefined()

    const gotoFirst = menuButton('大纲甲')
    await clickTab('大纲乙')
    // 点击 Tab 后菜单仍保持打开，直到显式选择菜单项或关闭。
    expect(menuButton('大纲乙')).toBeDefined()
    await act(async () => {
      gotoFirst?.click()
    })
    expect(useEditorStore.getState().activeTabId).toBe('outline-1')
    expect(container?.querySelector('pre')?.textContent).toBe('甲正文')
    expect(menuButton('关闭其他')).toBeUndefined()

    // 三个点按钮再次打开，再点一次收起。
    await clickTitleButton('已打开的编辑器')
    expect(menuButton('关闭其他')).toBeDefined()
    await clickTitleButton('已打开的编辑器')
    expect(menuButton('关闭其他')).toBeUndefined()
    expect(useEditorStore.getState().tabs).toHaveLength(4)
    expect(useEditorStore.getState().tabs.some(tab => tab.id === configId)).toBe(true)
  })

  it('confirms, cancels, and then discards a dirty tab from its close affordance', async () => {
    await renderEditorArea()
    const configId = useEditorStore.getState().activeTabId
    await clickTab('大纲丙')
    expect(container?.querySelector('pre')?.textContent).toBe('丙正文')

    const dirtyClose = container?.querySelector<HTMLElement>('span[aria-label^="有未保存的修改"]')
    expect(dirtyClose).not.toBeNull()
    await act(async () => dirtyClose?.click())

    await vi.waitFor(() => expect(dialogElement()).not.toBeNull())
    const dialog = dialogElement()
    expect(dialog?.textContent).toContain('关闭未保存的文件')
    expect(dialog?.textContent).toContain('「大纲丙」有未保存的修改。是否放弃修改并关闭？')

    const cancel = dialogButton('取消')
    expect(cancel).toBeDefined()
    await act(async () => cancel?.click())
    await vi.waitFor(() => expect(dialogElement()).toBeNull())
    expect(useEditorStore.getState().tabs.some(tab => tab.id === 'outline-3')).toBe(true)
    expect(useEditorStore.getState().activeTabId).toBe('outline-3')

    await act(async () => container?.querySelector<HTMLElement>('span[aria-label^="有未保存的修改"]')?.click())
    await vi.waitFor(() => expect(dialogElement()).not.toBeNull())
    const discard = dialogButton('放弃修改')
    expect(discard).toBeDefined()
    await act(async () => discard?.click())
    await vi.waitFor(() => expect(dialogElement()).toBeNull())
    await flush()

    expect(useEditorStore.getState().tabs.some(tab => tab.id === 'outline-3')).toBe(false)
    expect(useEditorStore.getState().tabs.map(tab => tab.id)).toEqual(['outline-1', 'outline-2', configId])
    expect(useEditorStore.getState().activeTabId).toBe(configId)
  })

  it('closes a clean tab from its context menu and batch-discards other tabs after confirmation', async () => {
    await renderEditorArea()
    const configId = useEditorStore.getState().activeTabId

    // 先右键关闭自动打开的配置 Tab，让批量关闭只涉及大纲 Tab。
    await openTabContextMenu('作品设定')
    expect(menuButton('关闭')).toBeDefined()
    expect(menuButton('关闭其他')).toBeDefined()
    await act(async () => menuButton('关闭')?.click())
    await vi.waitFor(() => expect(useEditorStore.getState().tabs.some(tab => tab.id === configId)).toBe(false))
    await flush()
    expect(useEditorStore.getState().tabs.map(tab => tab.id)).toEqual(['outline-1', 'outline-2', 'outline-3'])
    expect(menuButton('关闭其他')).toBeUndefined()

    // 右键“大纲乙”会先激活它，再选择“关闭其他”：包含 dirty 的“大纲丙”需要批量确认。
    await openTabContextMenu('大纲乙')
    expect(useEditorStore.getState().activeTabId).toBe('outline-2')
    expect(menuButton('关闭其他')).toBeDefined()
    await act(async () => menuButton('关闭其他')?.click())

    await vi.waitFor(() => expect(dialogElement()).not.toBeNull())
    const dialog = dialogElement()
    expect(dialog?.textContent).toContain('关闭多个文件')
    expect(dialog?.textContent).toContain('即将关闭 2 个文件，其中 1 个有未保存的修改。是否放弃修改并全部关闭？')
    expect(useEditorStore.getState().tabs).toHaveLength(3)

    const discardAll = dialogButton('放弃修改并关闭')
    expect(discardAll).toBeDefined()
    await act(async () => discardAll?.click())
    await vi.waitFor(() => expect(dialogElement()).toBeNull())
    await flush()

    expect(useEditorStore.getState().tabs.map(tab => tab.id)).toEqual(['outline-2'])
    expect(useEditorStore.getState().activeTabId).toBe('outline-2')
    expect(container?.querySelector('pre')?.textContent).toBe('乙正文')
  })
})
