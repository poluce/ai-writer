import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { setActiveProjectSessionContext } from '../../../../../src/shared/project-session-context'
import type { ProjectData } from '../../../../../src/shared/ipc-channels'
import { useLocaleStore } from '../../../../../src/stores/locale-store'
import { useLayoutStore } from '../../../../../src/stores/layout-store'
import { useProjectStore } from '../../../../../src/stores/project-store'
import { useEditorStore } from '../../../../../src/stores/editor-store'
import ArchFileViewer from '../../../../../src/components/editor/ArchFileViewer'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const PROJECT_PATH = 'C:\\novels\\character-projection-markdown'
const project: ProjectData = {
  id: 'character-projection-project',
  name: 'Character projection',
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
const ROSTER_MARKDOWN = [
  '# 角色图谱',
  '',
  '## 主角：林照',
  '- 外貌：青衫',
  '- 动机：查明师门旧案',
  '- 关系：沈砚（同门对手）',
  '- 关系：沈砚（再次交手）',
].join('\n')

const originalLocaleState = useLocaleStore.getState()
const originalLayoutState = useLayoutStore.getState()
const originalProjectState = useProjectStore.getState()
const originalEditorState = useEditorStore.getState()

let container: HTMLDivElement
let root: Root

beforeEach(() => {
  useLocaleStore.setState({ locale: 'zh-CN', initialized: true })
  useLayoutStore.setState({ sidebarView: 'project', activeRailItem: 'project' })
  useProjectStore.setState({ currentProject: project, fileTree: [], loading: false })
  setActiveProjectSessionContext({ projectId: project.id, projectPath: PROJECT_PATH })
  Object.defineProperty(window, 'velaAPI', {
    configurable: true,
    value: {
      invoke: vi.fn().mockImplementation(async (channel: string) => {
        if (channel === 'db:character-roster-read') {
          return {
            schemaVersion: 1,
            revision: 1,
            migrationState: 'ready',
            status: 'ready',
            entries: [
              {
                name: '林照',
                role: 'protagonist',
                gender: '男',
                age: '18',
                appearance: '青衫',
                personality: '沉静',
                background: '外门弟子',
                abilities: '剑法',
                motivation: '查明师门旧案',
                relationships: [
                  { target: '沈砚', relation: '同门对手' },
                  { target: '沈砚', relation: '再次交手' },
                ],
                arc: '从外门弟子到执剑人',
                notes: '左腕旧伤',
              },
              {
                name: '沈砚',
                role: 'antagonist',
                gender: '男',
                age: '19',
                appearance: '黑衣',
                personality: '锐利',
                background: '内门弟子',
                abilities: '阵法',
                motivation: '夺取掌门之位',
                relationships: [{ target: '林照', relation: '同门对手' }],
                arc: '',
                notes: '',
              },
            ],
            renderedMarkdown: ROSTER_MARKDOWN,
            projectionHash: 'hash',
            factHash: 'fact',
          }
        }
        return { success: true }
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
  useLocaleStore.setState(originalLocaleState)
  useLayoutStore.setState(originalLayoutState)
  useProjectStore.setState(originalProjectState)
  useEditorStore.setState(originalEditorState)
  vi.restoreAllMocks()
})

describe('故事架构人物页只展示总结', () => {
  it('打开角色图谱时显示人数和定位，不展开关系名单或完整档案', async () => {
    await act(async () => root.render(
      <ArchFileViewer
        tabId="arch-characters"
        filePath="vela://core/characters"
        projectKey={PROJECT_PATH}
        content={ROSTER_MARKDOWN}
        savedContent={ROSTER_MARKDOWN}
      />,
    ))

    await vi.waitFor(() => expect(container.textContent).toContain('林照'))
    expect(container.querySelector('.cm-editor')).toBeNull()
    expect(container.querySelector('textarea')).toBeNull()
    expect(container.textContent).toContain('2 位角色')
    expect(container.textContent).toContain('查明师门旧案')
    expect(container.textContent).toContain('夺取掌门之位')
    expect(container.textContent).toContain('沈砚')
    expect(container.textContent).not.toContain('关系')
    expect(container.textContent).not.toContain('青衫')
    expect(container.textContent).not.toContain('左腕旧伤')
    expect(container.textContent).not.toContain('再次交手')
    expect(container.textContent).not.toContain('同门对手')
    expect(Array.from(container.querySelectorAll('button')).some(button => button.textContent?.includes('保存'))).toBe(false)
  })

  it('点击打开人物后进入角色管理页', async () => {
    await act(async () => root.render(
      <ArchFileViewer
        tabId="arch-characters"
        filePath="vela://core/characters"
        projectKey={PROJECT_PATH}
        content={ROSTER_MARKDOWN}
        savedContent={ROSTER_MARKDOWN}
      />,
    ))

    await vi.waitFor(() => expect(container.textContent).toContain('打开人物'))
    const openCast = [...container.querySelectorAll('button')]
      .find(button => button.textContent?.includes('打开人物'))
    if (!openCast) throw new Error('未找到打开人物按钮')
    await act(async () => openCast.click())
    expect(useLayoutStore.getState().sidebarView).toBe('characters')
  })
})
