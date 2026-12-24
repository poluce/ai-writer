/**
 * 界面交互：打开设置分类、世界地图、作品设定目录或章节草稿后，对应页面和标注可见。
 */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import '../../../src/index.css'
import SettingsPage from '../../../src/components/settings/SettingsPage'
import NovelConfigEditor from '../../../src/components/editor/NovelConfigEditor'
import ProjectTree from '../../../src/components/panels/sidebar/ProjectTree'
import { UiAnnotationHost } from '../../../src/components/UiAnnotationHost'
import { handleRendererAction } from '../../../src/application/agent/renderer-actions'
import { setActiveProjectSessionContext } from '../../../src/shared/project-session-context'
import { useEditorStore } from '../../../src/stores/editor-store'
import { useLayoutStore } from '../../../src/stores/layout-store'
import { useLocaleStore } from '../../../src/stores/locale-store'
import { useProjectStore } from '../../../src/stores/project-store'
import { useUiAnnotationStore } from '../../../src/stores/ui-annotation-store'
import type { ProjectData } from '../../../src/shared/ipc-channels'

vi.mock('../../../src/services/clients/draft-client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../src/services/clients/draft-client')>()
  return {
    ...actual,
    dbDraftGetLatestWithSession: vi.fn(async () => ({
      id: 21,
      chapterNumber: 1,
      chapterTitle: '第一章',
      version: 1,
      status: 'draft',
    })),
    dbDraftGetMetaWithSession: vi.fn(async () => ({
      id: 21,
      chapterNumber: 1,
      chapterTitle: '第一章',
      version: 1,
      status: 'draft',
    })),
    dbDraftGetFullWithSession: vi.fn(async () => ({
      id: 21,
      chapterNumber: 1,
      content: '风停了。\n他推开门。\n灯还亮着。',
    })),
  }
})

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const PROJECT_PATH = 'C:\\novels\\ui-operate-annotate'
const originalLocale = useLocaleStore.getState()
const originalLayout = useLayoutStore.getState()
const originalProject = useProjectStore.getState()

let root: Root
let container: HTMLDivElement

function project(): ProjectData {
  return {
    id: 'ui-operate-annotate',
    name: '界面操作',
    path: PROJECT_PATH,
    novelConfig: {
      writingLanguage: 'zh-CN',
      genre: '都市',
      subGenre: '',
      targetAudience: '全龄',
      totalChapters: 12,
      wordsPerChapter: 3000,
      plotStructure: 'three_act',
      narrativePOV: 'third_limited',
      coreOutline: '大纲',
      worldSetting: '世界',
      goldenFinger: '金手指',
      protagonistProfile: '主角',
      globalGuidance: '要求',
      writingStyle: '短句',
      referenceWorks: '',
      needsGoldenFinger: true,
    },
    characterStates: '',
    createdAt: '',
    updatedAt: '',
  }
}

beforeEach(async () => {
  useLocaleStore.setState({ locale: 'zh-CN', initialized: true })
  useProjectStore.setState({ currentProject: project(), recentProjects: [] })
  setActiveProjectSessionContext({
    projectId: 'ui-operate-annotate',
    projectPath: PROJECT_PATH,
  })
  useLayoutStore.setState({
    sidebarOpen: true,
    sidebarView: 'project',
    settingsOpen: false,
    settingsSection: 'appearance',
  })
  useUiAnnotationStore.getState().clear()
  Object.defineProperty(window, 'velaAPI', {
    configurable: true,
    value: {
      invoke: vi.fn(async (channel: string) => {
        if (channel === 'mcp:load-config') return { success: true, servers: [] }
        if (channel === 'mcp:get-servers-status') return []
        if (channel === 'mcp:list-tools' || channel === 'mcp:get-tools') return []
        if (channel === 'fs:list-dir' || channel === 'db:draft-list-all' || channel === 'db:blueprint-get-all') return []
        if (channel === 'db:project-core-get') {
          return { premise: '', charactersArch: '', worldbuilding: '', synopsis: '' }
        }
        if (channel === 'db:character-roster-read') {
          return { status: 'empty', revision: 0, entries: [], renderedMarkdown: '' }
        }
        if (channel === 'chapter:list-incomplete-deletions') return { success: true, operations: [] }
        if (channel === 'db:narrative-thread-list') return []
        if (channel === 'db:draft-get-latest' || channel === 'db:draft-get-meta') {
          return { id: 21, chapterNumber: 1, chapterTitle: '第一章', version: 1, status: 'draft' }
        }
        if (channel === 'db:draft-get-full') {
          return { id: 21, chapterNumber: 1, content: '风停了。\n他推开门。\n灯还亮着。' }
        }
        return { success: true }
      }),
      on: vi.fn(() => () => {}),
      once: vi.fn(),
      send: vi.fn(),
      setZoomLevel: vi.fn(),
      setZoomFactor: vi.fn(),
      getZoomLevel: vi.fn(() => 0),
    },
  })
  container = document.createElement('div')
  container.style.width = '1100px'
  container.style.height = '760px'
  document.body.append(container)
  root = createRoot(container)
})

afterEach(async () => {
  await act(async () => root.unmount())
  container.remove()
  Reflect.deleteProperty(window, 'velaAPI')
  useUiAnnotationStore.getState().clear()
  useLocaleStore.setState(originalLocale, true)
  useLayoutStore.setState(originalLayout, true)
  useProjectStore.setState(originalProject, true)
  setActiveProjectSessionContext(null)
})

describe('打开页面后可以看到目标和标注', () => {
  it('打开设置中的外部工具协议分类后，该分类和标注同时可见', async () => {
    await act(async () => {
      root.render(
        <>
          <SettingsPage onBack={() => undefined} />
          <UiAnnotationHost />
        </>,
      )
    })
    await act(async () => {
      await handleRendererAction({
        type: 'annotate_app',
        action: 'show',
        target: 'settings.mcp',
        note: '服务器列表在这里',
      })
    })
    expect(useLayoutStore.getState().settingsSection).toBe('mcp')
    expect(document.querySelector('[data-ui-target="settings.mcp"]')).not.toBeNull()
    expect(document.body.textContent).toContain('服务器列表在这里')
  })

  it('打开世界地图后，项目树中的世界地图入口和标注可见', async () => {
    await act(async () => {
      root.render(
        <>
          <ProjectTree />
          <UiAnnotationHost />
        </>,
      )
    })
    await act(async () => {
      await handleRendererAction({
        type: 'annotate_app',
        action: 'show',
        target: 'project.world-map',
        note: '从这里打开地图',
      })
    })
    const state = useEditorStore.getState()
    expect(state.tabs.find(tab => tab.id === state.activeTabId)?.type).toBe('world-map')
    expect(document.querySelector('[data-ui-target="project.world-map"]')).not.toBeNull()
    expect(document.body.textContent).toContain('从这里打开地图')
  })

  it('打开作品设定的文风配置后，该目录项和标注可见', async () => {
    await act(async () => {
      root.render(
        <>
          <NovelConfigEditor projectKey={PROJECT_PATH} />
          <UiAnnotationHost />
        </>,
      )
    })
    await act(async () => {
      await handleRendererAction({
        type: 'annotate_app',
        action: 'show',
        target: 'novel-config.writingStyle',
        note: '文风写在这里',
      })
    })
    expect(document.querySelector('[data-ui-target="novel-config.writingStyle"]')).not.toBeNull()
    expect(document.body.textContent).toContain('文风写在这里')
  })

  it('打开章节草稿后，标注出现在指定段落旁边', async () => {
    await act(async () => {
      root.render(
        <div>
          <div data-draft-editor="">
            <p data-draft-paragraph="1">风停了。</p>
            <p data-draft-paragraph="2">他推开门。</p>
            <p data-draft-paragraph="3">灯还亮着。</p>
          </div>
          <UiAnnotationHost />
        </div>,
      )
    })
    await act(async () => {
      await handleRendererAction({
        type: 'annotate_app',
        action: 'show',
        chapterNumber: 1,
        quote: '他推开门。',
        note: '这一段是转折',
      })
    })
    expect(useEditorStore.getState().tabs.some(tab => tab.type === 'chapter' && tab.chapterNumber === 1)).toBe(true)
    expect(document.querySelector('[data-draft-paragraph="2"]')).not.toBeNull()
    expect(document.body.textContent).toContain('这一段是转折')
  })
})
