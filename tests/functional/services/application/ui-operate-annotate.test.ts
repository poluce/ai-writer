import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { handleRendererAction } from '../../../../src/application/agent/renderer-actions'
import { resetEditorSessionStores, useEditorStore } from '../../../../src/stores/editor-store'
import { useLayoutStore } from '../../../../src/stores/layout-store'
import { useLocaleStore } from '../../../../src/stores/locale-store'
import { useProjectStore } from '../../../../src/stores/project-store'
import { useUiAnnotationStore } from '../../../../src/stores/ui-annotation-store'

const PROJECT_PATH = 'C:\\novels\\ui-operate'
const originalEditorState = useEditorStore.getState()
const originalLayoutState = useLayoutStore.getState()
const originalProjectState = useProjectStore.getState()
const originalLocaleState = useLocaleStore.getState()

beforeEach(() => {
  useLocaleStore.setState({ locale: 'zh-CN', initialized: true })
  useProjectStore.setState({
    currentProject: {
      id: 'ui-operate',
      name: 'UI operate',
      path: PROJECT_PATH,
      novelConfig: { writingLanguage: 'zh-CN' },
    } as never,
  })
  resetEditorSessionStores()
  useLayoutStore.setState({
    sidebarOpen: true,
    sidebarView: 'project',
    settingsOpen: false,
    newProjectOpen: false,
    exportOpen: false,
  })
  useUiAnnotationStore.getState().clear()
})

afterEach(() => {
  useEditorStore.setState(originalEditorState)
  useLayoutStore.setState(originalLayoutState)
  useProjectStore.setState(originalProjectState)
  useLocaleStore.setState(originalLocaleState)
  useUiAnnotationStore.getState().clear()
})

describe('渲染层界面操作与标注', () => {
  it('打开设置中的外部工具协议分类后，设置页处于该分类', async () => {
    const result = await handleRendererAction({ type: 'operate_app', action: 'open', target: 'settings.mcp' })
    expect(result).toMatchObject({ ok: true })
    expect(useLayoutStore.getState().settingsOpen).toBe(true)
    expect(useLayoutStore.getState().settingsSection).toBe('mcp')
  })

  it('打开世界地图后，主工作区出现世界地图页', async () => {
    const result = await handleRendererAction({ type: 'operate_app', action: 'open', target: 'project.world-map' })
    expect(result).toMatchObject({ ok: true })
    const state = useEditorStore.getState()
    expect(state.tabs.find(tab => tab.id === state.activeTabId)).toMatchObject({ type: 'world-map' })
  })

  it('未知界面目标返回可用目标名单', async () => {
    const result = await handleRendererAction({ type: 'operate_app', action: 'open', target: 'nope' })
    expect(result).toMatchObject({ ok: false })
    if (!result || result.ok) return
    expect(result.error).toContain('未知界面目标「nope」')
    expect(result.error).toContain('settings.mcp')
  })

  it('给设置入口加标注后可以一次清除全部标注', async () => {
    const shown = await handleRendererAction({
      type: 'annotate_app',
      action: 'show',
      target: 'settings.mcp',
      note: '服务器在这里',
    })
    expect(shown).toMatchObject({ ok: true })
    expect(useUiAnnotationStore.getState().annotations).toHaveLength(1)
    expect(useLayoutStore.getState().settingsSection).toBe('mcp')

    const cleared = await handleRendererAction({ type: 'annotate_app', action: 'clear_all' })
    expect(cleared).toMatchObject({ ok: true })
    expect(useUiAnnotationStore.getState().annotations).toHaveLength(0)
  })
})
