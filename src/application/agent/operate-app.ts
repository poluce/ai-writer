import type { RendererActionResult } from '../../shared/agent-events'
import {
  formatUnknownUiTarget,
  getUiTarget,
  isUiTargetId,
  listUiTargetIds,
  type UiTargetId,
} from '../../shared/ui-targets'
import { confirm } from '../../shared/dialog-port'
import { getI18nState } from '../ui/i18n'
import { openBuiltinEditor } from '../editor/editor-file-openers'
import { useEditorStore } from '../../stores/editor-store'
import { useLayoutStore, type SettingsSection } from '../../stores/layout-store'
import { useProjectStore } from '../../stores/project-store'
import { windowClose } from '../../services/clients/window-client'
import { clickUiTarget, waitForUiTarget } from './ui-target-runtime'

function text(zh: string, en: string): string {
  return getI18nState().text(zh, en)
}

function fail(error: string): RendererActionResult {
  return { ok: false, error }
}

function ok(summary: string): RendererActionResult {
  return { ok: true, summary }
}

function requireProject(): RendererActionResult | null {
  if (useProjectStore.getState().currentProject) return null
  return fail(text('未打开小说项目，无法操作该界面入口。', 'No novel project is open, so this interface entry cannot be used.'))
}

function closeSettingsIfOpen(): void {
  if (useLayoutStore.getState().settingsOpen) useLayoutStore.getState().closeSettings()
}

function ensureProjectSidebar(): void {
  closeSettingsIfOpen()
  useLayoutStore.setState({ sidebarOpen: true, sidebarView: 'project', activeRailItem: 'project' })
}

function openStorySettings(): void {
  const project = useProjectStore.getState().currentProject
  if (!project) return
  closeSettingsIfOpen()
  useEditorStore.getState().openFile({
    id: 'config',
    name: text('作品设定', 'Story settings'),
    type: 'config',
    projectKey: project.path,
  })
}

const SETTINGS_SECTIONS: Record<string, SettingsSection> = {
  'settings.appearance': 'appearance',
  'settings.llm': 'llm',
  'settings.embedding': 'embedding',
  'settings.presets': 'presets',
  'settings.proxy': 'proxy',
  'settings.editor': 'editor',
  'settings.prompts': 'prompts',
  'settings.assistant': 'assistant',
  'settings.skills': 'skills',
  'settings.mcp': 'mcp',
  'settings.about': 'about',
}

async function reveal(targetId: string): Promise<RendererActionResult> {
  if (typeof document === 'undefined') {
    return ok(text(`已操作界面目标 ${targetId}`, `Operated interface target ${targetId}`))
  }
  const element = await waitForUiTarget(targetId)
  if (!element) {
    return fail(text(
      `界面目标「${targetId}」当前不可见。`,
      `Interface target "${targetId}" is not currently visible.`,
    ))
  }
  element.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  return ok(text(`已打开界面目标 ${targetId}`, `Opened interface target ${targetId}`))
}

async function operateTarget(targetId: UiTargetId, mode: 'open' | 'click'): Promise<RendererActionResult> {
  const definition = getUiTarget(targetId)
  if (!definition) return fail(formatUnknownUiTarget(targetId, getI18nState().locale === 'en-US' ? 'en-US' : 'zh-CN'))
  if (definition.requiresProject) {
    const missing = requireProject()
    if (missing) return missing
  }

  const layout = useLayoutStore.getState()

  switch (targetId) {
    case 'rail.project':
      layout.setSidebarView('project')
      openStorySettings()
      return reveal(targetId)
    case 'rail.cast':
      closeSettingsIfOpen()
      layout.setSidebarView('characters')
      return reveal(targetId)
    case 'rail.knowledge':
      closeSettingsIfOpen()
      layout.setSidebarView('knowledge')
      return reveal(targetId)
    case 'rail.settings':
      layout.openSettings()
      return reveal('settings.appearance')
    case 'sidebar.collapse':
      if (mode === 'click') layout.toggleSidebar()
      else useLayoutStore.setState({ sidebarOpen: false })
      return ok(text('已切换侧边栏展开状态', 'Toggled the sidebar'))
    case 'bottom.tasks':
      layout.openBottomTab('tasks')
      return reveal(targetId)
    case 'bottom.logs':
      layout.openBottomTab('log')
      return reveal(targetId)
    case 'bottom.models':
      layout.openBottomTab('models')
      return reveal(targetId)
    case 'assistant.agent':
      layout.openRightPanel('agent')
      return reveal(targetId)
    case 'assistant.architect':
      layout.openRightPanel('architect')
      return reveal(targetId)
    case 'assistant.blueprint':
      layout.openRightPanel('blueprint')
      return reveal(targetId)
    case 'assistant.writer':
      layout.openRightPanel('writer')
      return reveal(targetId)
    case 'assistant.review':
      layout.openRightPanel('review')
      return reveal(targetId)
    case 'title.menu':
      if (typeof document !== 'undefined') clickUiTarget('title.menu')
      return reveal(targetId)
    case 'dialog.new-project':
      layout.openNewProject()
      return reveal(targetId)
    case 'dialog.export':
      layout.openExport()
      return reveal(targetId)
    case 'app.quit': {
      const confirmed = await confirm(
        text('确认退出应用？', 'Quit the app?'),
        { title: text('退出应用', 'Quit app'), danger: true },
      )
      if (!confirmed) return fail(text('用户取消了退出应用。', 'The user cancelled quitting the app.'))
      await windowClose()
      return ok(text('已请求退出应用', 'Requested to quit the app'))
    }
    case 'project.story-settings':
      ensureProjectSidebar()
      openStorySettings()
      return reveal(targetId)
    case 'project.architecture':
      ensureProjectSidebar()
      openBuiltinEditor('world-building-editor', text('故事架构', 'Story architecture'), 'world-building')
      return reveal(targetId)
    case 'project.world-map':
      ensureProjectSidebar()
      openBuiltinEditor('world-map-editor', text('世界地图', 'World map'), 'world-map')
      return reveal(targetId)
    case 'project.synopsis':
      ensureProjectSidebar()
      openBuiltinEditor('synopsis-editor', text('故事大纲', 'Story outline'), 'synopsis')
      return reveal(targetId)
    case 'project.chapter-briefs':
      ensureProjectSidebar()
      openBuiltinEditor('chapter-card-editor', text('章节细纲', 'Chapter briefs'), 'chapter-card')
      return reveal(targetId)
    case 'project.plot-threads':
      ensureProjectSidebar()
      openBuiltinEditor('narrative-thread-editor', text('剧情线索', 'Plot threads'), 'narrative-thread', 'plot-tree')
      return reveal(targetId)
    case 'project.drafts':
    case 'project.manuscripts':
    case 'project.files':
    case 'project.more-actions':
      ensureProjectSidebar()
      return reveal(targetId)
    case 'project.clear-generated': {
      ensureProjectSidebar()
      const confirmed = await confirm(
        text('确认清除项目生成内容？', 'Clear generated project data?'),
        { title: text('清除项目生成内容', 'Clear generated project data'), danger: true },
      )
      if (!confirmed) {
        return fail(text('用户取消了清除项目生成内容。', 'The user cancelled clearing generated project data.'))
      }
      if (typeof document !== 'undefined') {
        clickUiTarget('project.more-actions')
        await waitForUiTarget('project.clear-generated')
        clickUiTarget('project.clear-generated')
      }
      return ok(text('已打开清除项目生成内容确认', 'Opened clear generated project data'))
    }
    case 'project.delete': {
      const project = useProjectStore.getState().currentProject
      if (!project) return fail(text('未打开小说项目，无法删除。', 'No novel project is open to delete.'))
      const confirmed = await confirm(
        text(
          `确认删除项目「${project.name}」？\n此操作会删除该项目目录下的小说正文、故事架构、角色、蓝图、知识库和所有项目数据。`,
          `Delete project "${project.name}"?\nThis removes its manuscripts, architecture, characters, blueprints, knowledge base, and all project data.`,
        ),
        { title: text('删除项目', 'Delete project'), confirmText: text('删除项目', 'Delete project'), danger: true },
      )
      if (!confirmed) return fail(text('用户取消了删除项目。', 'The user cancelled deleting the project.'))
      const success = await useProjectStore.getState().deleteProject(project.path)
      if (!success) return fail(text('删除项目失败。', 'Could not delete the project.'))
      return ok(text(`已删除项目「${project.name}」`, `Deleted project "${project.name}"`))
    }
    case 'settings.back':
      layout.closeSettings()
      return ok(text('已返回工作台', 'Returned to the workspace'))
    case 'novel-config.coreOutline':
    case 'novel-config.worldSetting':
    case 'novel-config.goldenFinger':
    case 'novel-config.protagonistProfile':
    case 'novel-config.globalGuidance':
    case 'novel-config.writingStyle':
      ensureProjectSidebar()
      openStorySettings()
      if (typeof document !== 'undefined') {
        await waitForUiTarget(targetId)
        clickUiTarget(targetId)
      }
      return reveal(targetId)
    default: {
      const section = SETTINGS_SECTIONS[targetId]
      if (section) {
        layout.openSettings(section)
        return reveal(targetId)
      }
      return fail(formatUnknownUiTarget(targetId, getI18nState().locale === 'en-US' ? 'en-US' : 'zh-CN'))
    }
  }
}

export async function handleOperateApp(action: {
  action: 'list' | 'open' | 'click'
  target?: string
}): Promise<RendererActionResult> {
  const language = getI18nState().locale === 'en-US' ? 'en-US' : 'zh-CN'
  if (action.action === 'list') {
    const lines = listUiTargetIds().map((id) => {
      const item = getUiTarget(id)
      const label = language === 'en-US' ? item?.en : item?.zh
      const visible = typeof document === 'undefined' ? '' : (document.querySelector(`[data-ui-target="${id}"]`) ? '' : language === 'en-US' ? ' (not currently visible)' : '（当前不可见）')
      return `${id} — ${label}${visible}`
    })
    return ok(lines.join('\n'))
  }

  const target = action.target?.trim() ?? ''
  if (!target) {
    return fail(text('open/click 必须提供 target。', 'open/click requires a target.'))
  }
  if (!isUiTargetId(target)) {
    return fail(formatUnknownUiTarget(target, language))
  }
  return operateTarget(target, action.action)
}
