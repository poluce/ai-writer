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
  '## 人物图谱',
  '',
  '- **林照**：主角，外门弟子。',
  '- *沈砚*：同门对手。',
  '',
  '| 角色 | 关系 |',
  '| --- | --- |',
  '| 林照 | 与沈砚互相竞争 |',
].join('\n')

const originalLocaleState = useLocaleStore.getState()
const originalProjectState = useProjectStore.getState()
const originalEditorState = useEditorStore.getState()

let container: HTMLDivElement
let root: Root

beforeEach(() => {
  useLocaleStore.setState({ locale: 'zh-CN', initialized: true })
  useProjectStore.setState({ currentProject: project, fileTree: [], loading: false })
  setActiveProjectSessionContext({ projectId: project.id, projectPath: PROJECT_PATH })
  Object.defineProperty(window, 'velaAPI', {
    configurable: true,
    value: {
      invoke: vi.fn().mockResolvedValue({ success: true }),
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

describe('ArchFileViewer character projection', () => {
  it('renders the role graph Markdown as formatted read-only content instead of a source editor', async () => {
    await act(async () => root.render(
      <ArchFileViewer
        tabId="arch-characters"
        filePath="vela://core/characters"
        projectKey={PROJECT_PATH}
        content={ROSTER_MARKDOWN}
        savedContent={ROSTER_MARKDOWN}
      />,
    ))

    expect(container.querySelector('.cm-editor')).toBeNull()
    expect(container.querySelector('textarea')).toBeNull()
    expect(container.querySelectorAll('.assistant-content strong').length).toBeGreaterThan(0)
    expect([...container.querySelectorAll('.assistant-content strong')].map(node => node.textContent))
      .toContain('林照')
    expect([...container.querySelectorAll('.assistant-content em')].map(node => node.textContent))
      .toContain('沈砚')
    expect(container.querySelector('.assistant-content table')?.textContent).toContain('与沈砚互相竞争')
    expect(container.textContent).not.toContain('**林照**')
    expect(container.textContent).not.toContain('## 人物图谱')
    expect(container.querySelector('[title="保存（Cmd+S）"]')).toBeNull()
  })
})
