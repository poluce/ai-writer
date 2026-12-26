import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { userEvent } from 'vitest/browser'

import { useAgentStore, type AgentConversation } from '../../../src/stores/agent-store'
import { useLLMStore } from '../../../src/stores/llm-store'
import { useLocaleStore } from '../../../src/stores/locale-store'
import { useProjectStore } from '../../../src/stores/project-store'
import { skillRegistry, type LoadedSkill } from '../../../src/services/agent/skill-registry'
import AgentInputBox from '../../../src/components/panels/agent/AgentInputBox'

let container: HTMLDivElement
let root: Root
const originalAgentState = useAgentStore.getState()
const originalLLMState = useLLMStore.getState()
const originalLocaleState = useLocaleStore.getState()
const originalProjectState = useProjectStore.getState()

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

/** 内置命令之外再放 10 个技能，让斜杠菜单超过 300px 的最大高度而出现滚动。 */
const EXTRA_SKILL_COUNT = 10

function conversation(): AgentConversation {
  return {
    id: 'conv-1',
    title: '新对话',
    messages: [],
    createdAt: 1,
    updatedAt: 1,
    mode: 'planning',
    modelId: null,
    thinkingLevel: null,
  }
}

function fakeSkill(index: number): LoadedSkill {
  const name = `skill-${String(index).padStart(2, '0')}`
  return {
    metadata: { name, description: `第 ${index} 个可选技能` },
    content: '',
    source: 'builtin',
    baseDir: '',
    filePath: `builtin://${name}`,
    skillId: `builtin:${name}`,
    writingSkill: {} as never,
  }
}

function slashOptions(): HTMLButtonElement[] {
  return [...container.querySelectorAll<HTMLButtonElement>('[role="option"]')]
}

function highlightedOption(): HTMLButtonElement | undefined {
  return slashOptions().find(option => option.getAttribute('aria-selected') === 'true')
}

async function openSlashMenu(): Promise<HTMLTextAreaElement> {
  const textarea = container.querySelector<HTMLTextAreaElement>('textarea')
  expect(textarea).not.toBeNull()
  await userEvent.click(textarea!)
  await userEvent.keyboard('/')
  await vi.waitFor(() => expect(slashOptions().length).toBeGreaterThan(8))
  return textarea!
}

beforeEach(() => {
  vi.stubGlobal('crypto', { randomUUID: vi.fn(() => `uuid-${Math.random()}`) })
  useLocaleStore.setState({ locale: 'zh-CN', initialized: true })
  useAgentStore.setState({
    conversations: [conversation()],
    activeConversationId: 'conv-1',
    activeRequestId: null,
    composerCitations: [],
    toolsInitialized: true,
  })
  useLLMStore.setState({ models: [], defaultModelId: null })
  // 助手只在项目内工作：输入框需要打开的项目才可用。
  useProjectStore.setState({
    currentProject: {
      id: 'test-project',
      name: '测试项目',
      path: 'C:\\novels\\test-project',
      novelConfig: {},
    } as never,
  })
  skillRegistry.clear()
  for (let index = 1; index <= EXTRA_SKILL_COUNT; index++) {
    skillRegistry.register(fakeSkill(index))
  }
  container = document.createElement('div')
  // 像真实工作台一样把输入框固定在视口底部，菜单在其上方展开，页面本身不滚动。
  container.style.position = 'fixed'
  container.style.left = '20px'
  container.style.bottom = '40px'
  container.style.width = '400px'
  document.body.append(container)
  root = createRoot(container)
})

afterEach(async () => {
  await act(async () => root.unmount())
  container.remove()
  skillRegistry.clear()
  useAgentStore.setState(originalAgentState, true)
  useLLMStore.setState(originalLLMState, true)
  useLocaleStore.setState(originalLocaleState, true)
  useProjectStore.setState(originalProjectState, true)
  vi.unstubAllGlobals()
})

describe('assistant slash command menu keyboard navigation', () => {
  it('按上下键移动高亮时菜单保持打开，列表会滚动让高亮项留在可视范围', async () => {
    await act(async () => root.render(<AgentInputBox />))
    const textarea = await openSlashMenu()
    const menu = container.querySelector<HTMLElement>('[role="listbox"]')
    expect(menu).not.toBeNull()
    expect(menu!.scrollHeight).toBeGreaterThan(menu!.clientHeight)

    // 连续向下 8 次，高亮落到需要滚动才能看到的技能上。
    for (let step = 0; step < 8; step++) {
      await userEvent.keyboard('{ArrowDown}')
    }
    await vi.waitFor(() => expect(highlightedOption()?.textContent).toContain('/skill-05'))

    const highlighted = highlightedOption()!
    const menuRect = menu!.getBoundingClientRect()
    const itemRect = highlighted.getBoundingClientRect()
    expect(itemRect.top).toBeGreaterThanOrEqual(menuRect.top)
    expect(itemRect.bottom).toBeLessThanOrEqual(menuRect.bottom + 1)
    expect(menu!.scrollTop).toBeGreaterThan(0)
    // 菜单没有因为按键而关闭，焦点也仍留在输入框里。
    expect(slashOptions().length).toBe(4 + EXTRA_SKILL_COUNT)
    expect(document.activeElement).toBe(textarea)

    // 向上回到已滚出顶部的命令，同样要滚回可视范围。
    for (let step = 0; step < 8; step++) {
      await userEvent.keyboard('{ArrowUp}')
    }
    await vi.waitFor(() => expect(highlightedOption()?.textContent).toContain('/clear'))
    const backAtTop = highlightedOption()!.getBoundingClientRect()
    expect(backAtTop.top).toBeGreaterThanOrEqual(menu!.getBoundingClientRect().top)
  })

  it('按回车选择当前高亮的技能：把 /技能名 写入输入框并关闭菜单', async () => {
    const sendMessage = vi.fn(async () => {})
    useAgentStore.setState({ sendMessage: sendMessage as never })
    await act(async () => root.render(<AgentInputBox />))
    const textarea = await openSlashMenu()

    for (let step = 0; step < 4; step++) {
      await userEvent.keyboard('{ArrowDown}')
    }
    await vi.waitFor(() => expect(highlightedOption()?.textContent).toContain('/skill-01'))
    await userEvent.keyboard('{Enter}')

    await vi.waitFor(() => expect(textarea.value).toBe('/skill-01 '))
    expect(slashOptions()).toHaveLength(0)
    expect(sendMessage).not.toHaveBeenCalled()
  })

  it('选定技能后输入参数不会再次弹出菜单，回车会发送带参数的整句', async () => {
    const sendMessage = vi.fn(async () => {})
    useAgentStore.setState({ sendMessage: sendMessage as never })
    await act(async () => root.render(<AgentInputBox />))
    const textarea = await openSlashMenu()

    for (let step = 0; step < 4; step++) {
      await userEvent.keyboard('{ArrowDown}')
    }
    await userEvent.keyboard('{Enter}')
    await vi.waitFor(() => expect(textarea.value).toBe('/skill-01 '))

    await userEvent.keyboard('focus on the rain scene')
    await vi.waitFor(() => expect(textarea.value).toBe('/skill-01 focus on the rain scene'))
    expect(slashOptions()).toHaveLength(0)

    await userEvent.keyboard('{Enter}')
    await vi.waitFor(() => expect(sendMessage).toHaveBeenCalledWith('/skill-01 focus on the rain scene', 'general'))
  })
})
