import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { setActiveProjectSessionContext } from '../../../../../src/shared/project-session-context'
import { useLocaleStore } from '../../../../../src/stores/locale-store'
import { useProjectStore } from '../../../../../src/stores/project-store'
import { ipc } from '../../../../../src/services/ipc-client'
import WorldBuildingEditor from '../../../../../src/components/editor/WorldBuildingEditor'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const PROJECT_PATH = 'C:\\novels\\arch-markdown-browser'
const PROJECT_SESSION = Object.freeze({
  projectId: 'arch-markdown-project',
  projectPath: PROJECT_PATH,
})
const PREMISE = [
  '# 前提概要',
  '',
  '核心冲突是 **宗门** 与 *王朝* 的对抗。',
  '',
  '- 第一条线索',
  '- 第二条线索',
  '',
  '| 势力 | 目标 |',
  '| --- | --- |',
  '| 宗门 | 守山 |',
].join('\n')
const WORLDBUILDING = [
  '## 世界规则',
  '',
  '> 灵力有限，修行需要代价。',
  '',
  '1. 山门每年开启一次',
  '2. 名额由长老会决定',
].join('\n')
const CHARACTERS = [
  '## 人物图谱',
  '',
  '- **林照**：主角，外门弟子。',
].join('\n')

const originalLocaleState = useLocaleStore.getState()
const originalProjectState = useProjectStore.getState()

let container: HTMLDivElement
let root: Root
let updatePayloads: Array<Record<string, unknown>>

beforeEach(() => {
  updatePayloads = []
  useLocaleStore.setState({ locale: 'zh-CN', initialized: true })
  useProjectStore.setState({
    currentProject: {
      id: PROJECT_SESSION.projectId,
      name: 'Arch Markdown',
      path: PROJECT_PATH,
      novelConfig: {},
    } as never,
  })
  setActiveProjectSessionContext(PROJECT_SESSION)

  vi.spyOn(ipc, 'invokeWithProjectSession').mockImplementation((async (_session: unknown, channel: string, ...args: unknown[]) => {
    if (channel === 'db:project-core-get') {
      return { premise: PREMISE, worldbuilding: WORLDBUILDING }
    }
    if (channel === 'db:project-core-update') {
      updatePayloads.push(args[0] as Record<string, unknown>)
      return { success: true }
    }
    if (channel === 'db:character-roster-read') {
      return {
        status: 'ready',
        revision: 1,
        entries: [{
          name: '林照',
          role: 'protagonist',
          gender: '',
          age: '',
          appearance: '青衫长袍不应出现在总览',
          personality: '',
          background: '',
          abilities: '',
          motivation: '查明师门旧案',
          relationships: [
            { target: '沈砚', relation: '同门对手' },
            { target: '沈砚', relation: '再次交手' },
          ],
          arc: '',
          notes: '',
        }],
        renderedMarkdown: CHARACTERS,
      }
    }
    throw new Error(`unexpected channel: ${channel}`)
  }) as never)

  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
})

afterEach(async () => {
  await act(async () => root.unmount())
  container.remove()
  vi.restoreAllMocks()
  setActiveProjectSessionContext(null)
  useLocaleStore.setState(originalLocaleState, true)
  useProjectStore.setState(originalProjectState, true)
})

function renderedStrongText(): string[] {
  return [...container.querySelectorAll('.assistant-content strong')].map(node => node.textContent ?? '')
}

describe('WorldBuildingEditor overview markdown rendering', () => {
  it('renders premise, worldbuilding, and character overview as formatted Markdown instead of raw text', async () => {
    await act(async () => root.render(<WorldBuildingEditor projectKey={PROJECT_PATH} />))

    await vi.waitFor(() => expect(container.textContent).toContain('核心冲突是'))
    expect(container.querySelectorAll('textarea')).toHaveLength(0)
    expect(renderedStrongText()).toEqual(expect.arrayContaining(['宗门']))
    expect([...container.querySelectorAll('.assistant-content em')].map(node => node.textContent)).toEqual(
      expect.arrayContaining(['王朝']),
    )
    expect(container.querySelector('.assistant-content table')?.textContent).toContain('守山')
    expect(container.textContent).toContain('灵力有限')
    expect(container.textContent).toContain('山门每年开启一次')
    expect(container.textContent).toContain('林照')
    expect(container.textContent).toContain('查明师门旧案')
    expect(container.textContent).not.toContain('沈砚')
    expect(container.textContent).not.toContain('关系')
    expect(container.textContent).not.toContain('青衫长袍不应出现在总览')
    expect(container.textContent).not.toContain('再次交手')
    expect(container.textContent).not.toContain('**宗门**')
    expect(container.textContent).not.toContain('## 世界规则')
    expect(container.textContent).not.toContain('**林照**')

    // 人物是只读投影，不提供编辑按钮；前提概要和环境可以编辑。
    expect(Array.from(container.querySelectorAll('button')).filter(button => button.textContent?.includes('编辑'))).toHaveLength(2)
  })

  it('switches one overview section to a Markdown source textarea and renders the edited Markdown when done', async () => {
    await act(async () => root.render(<WorldBuildingEditor projectKey={PROJECT_PATH} />))
    await vi.waitFor(() => expect(container.textContent).toContain('核心冲突是'))

    const editButton = Array.from(container.querySelectorAll('button')).find(button => button.textContent?.includes('编辑'))
    if (!editButton) throw new Error('Missing overview edit button')
    await act(async () => editButton.click())

    const textarea = container.querySelector<HTMLTextAreaElement>('textarea')
    if (!textarea) throw new Error('Missing Markdown source textarea')
    expect(textarea.value).toBe(PREMISE)
    expect(renderedStrongText()).not.toContain('宗门')

    const edited = '# 前提概要\n\n## 新方向\n\n重点：**新冲突**。'
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set
      setter?.call(textarea, edited)
      textarea.dispatchEvent(new Event('input', { bubbles: true }))
    })

    const doneButton = Array.from(container.querySelectorAll('button')).find(button => button.textContent?.includes('完成'))
    if (!doneButton) throw new Error('Missing overview done button')
    await act(async () => doneButton.click())

    expect(container.querySelectorAll('textarea')).toHaveLength(0)
    expect(renderedStrongText()).toEqual(expect.arrayContaining(['新冲突']))
    expect(container.textContent).toContain('新方向')
    expect(container.textContent).not.toContain('**新冲突**')

    await act(async () => {
      await new Promise(resolve => setTimeout(resolve, 750))
    })
    expect(updatePayloads).toContainEqual({ premise: edited })
  })
})
