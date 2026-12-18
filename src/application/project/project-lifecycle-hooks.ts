import { globalEventBus } from '../../shared/event-bus'
import type { ProjectSessionContext } from '../../shared/ipc-channels'
import { readActiveProject } from '../../services/active-project'
import { useCharacterStore } from '../../stores/character-store'
import { useDraftStore } from '../../stores/draft-store'
import { useProjectStore } from '../../stores/project-store'
import { useAgentStore } from '../../stores/agent-store'
import { skillRegistry } from '../../services/agent/skill-registry'
import {
  flushAgentConversations,
  loadProjectAgentConversations,
} from '../../services/agent/conversation-archive'
import {
  projectSessionContextFromProject,
  sameProjectSessionContext,
} from '../../shared/project-session-context'
import { getI18nState } from '../ui/i18n'
import type { ProjectLifecycleHooks } from '../../services/ports/renderer-services'

/** 项目事件结果只有在当前冻结会话仍是活动会话时才允许影响 UI。 */
export function isProjectSessionCurrent(projectSession: ProjectSessionContext): boolean {
  return sameProjectSessionContext(
    projectSession,
    projectSessionContextFromProject(readActiveProject()),
  )
}

/**
 * 主进程已经成功切换项目、renderer 即将发布新的 currentProject 前调用。
 * 先解除角色数组与旧项目的绑定，避免新项目页面短暂复用旧项目数据。
 */
export async function onProjectOpening(projectSession: ProjectSessionContext): Promise<void> {
  const previous = projectSessionContextFromProject(useProjectStore.getState().currentProject)
  if (previous && !sameProjectSessionContext(previous, projectSession)) {
    await flushAgentConversations(previous)
  }
  useCharacterStore.getState().beginProjectLoad(projectSession.projectPath)
  useDraftStore.getState().beginProjectLoad(projectSession.projectPath)
  useAgentStore.getState().beginProjectLoad()
}

/** 重扫技能注册表；失败只记日志，不影响项目打开。 */
async function reloadSkills(): Promise<void> {
  try {
    await skillRegistry.loadAll()
  } catch (error) {
    console.error('[ProjectService] 技能目录重载失败:', error)
  }
}

/**
 * 项目打开后的初始化 — 并行加载所有 Layer 2 数据
 * 由 project-store.openProject 成功后调用
 */
export async function onProjectOpened(
  projectSession: ProjectSessionContext,
): Promise<{ warnings: string[] }> {
  const text = getI18nState().text
  if (!isProjectSessionCurrent(projectSession)) return { warnings: [] }

  // 技能目录按项目变（`<项目>/.vela/skills` 只在这个项目下有），开项目必须重扫：
  // 注册表只在会话第一次用到时加载一次，否则先加载过的会话会一直用着
  // 没有项目技能的旧目录。这里已经在 currentProject 发布之后。
  void reloadSkills()

  // 并行加载角色卡和草稿列表
  const results = await Promise.allSettled([
    useCharacterStore.getState().load(projectSession.projectPath, projectSession),
    useDraftStore.getState().loadAllDrafts(projectSession.projectPath, projectSession),
    loadProjectAgentConversations(projectSession).then((archive) => {
      if (!isProjectSessionCurrent(projectSession)) return
      useAgentStore.getState().hydrateFromArchive(projectSession, archive)
    }),
  ])
  if (!isProjectSessionCurrent(projectSession)) return { warnings: [] }
  const warnings: string[] = []
  const characterError = useCharacterStore.getState().lastError
  if (characterError) warnings.push(text(
    `角色卡读取失败：${characterError}`,
    'Could not load character cards.',
  ))
  if (results[0].status === 'rejected' && !characterError) {
    warnings.push(text(
      `角色卡读取失败：${String(results[0].reason)}`,
      'Could not load character cards.',
    ))
  }
  if (results[1].status === 'rejected') {
    warnings.push(text(
      `草稿列表读取失败：${String(results[1].reason)}`,
      'Could not load the draft list.',
    ))
  }
  if (results[2].status === 'rejected') {
    warnings.push(text(
      `助手会话读取失败：${String(results[2].reason)}`,
      'Could not load assistant conversations.',
    ))
  }

  // 广播项目已就绪事件
  globalEventBus.emit('PROJECT_CHANGED', {
    projectPath: projectSession.projectPath,
    projectSession,
  })

  console.log('[ProjectService] 项目数据加载完成:', projectSession.projectPath)
  return { warnings }
}

/**
 * 项目关闭时的清理 — 重置所有 Layer 2 Store
 * 由 project-store.closeProject 调用
 */
export async function onProjectClosed(projectPath: string | null): Promise<void> {
  useAgentStore.getState().beginProjectLoad()
  // 项目技能随项目一起消失。
  void reloadSkills()
  const { useEditorStore } = await import('../../stores/editor-store')
  if (projectPath) {
    // 正常关闭只清理对应项目，保留其他项目的未保存草稿。
    useEditorStore.getState().clearProjectTabs(projectPath)
  } else {
    // 数据库状态未知且 renderer 已无项目身份时，不能保留任何可编辑 Tab。
    useEditorStore.getState().clearTabs()
  }

  disableProjectBindingsPreservingDrafts(projectPath)

  console.log('[ProjectService] 项目已关闭，第二层状态仓库已重置')
}

/**
 * 数据库身份异常时解除可写数据绑定，但保留用户尚未保存的标签页和后台草稿。
 * 项目身份被清空后，这些标签页不会进入编辑器；恢复项目后仍可由用户处理。
 */
export function disableProjectBindingsPreservingDrafts(projectPath: string | null): void {
  useCharacterStore.getState().reset()
  useDraftStore.getState().reset()

  console.log('[ProjectService] 已停用项目数据绑定并保留未保存草稿:', projectPath)
}

/**
 * 渲染层组合根使用的生命周期钩子集合。
 * 显式对象由 createRendererServices() 放进 RendererServices，而不是运行时注册全局变量。
 */
export const projectLifecycleHooks: ProjectLifecycleHooks = {
  onProjectOpening,
  onProjectOpened,
  onProjectClosed,
  disableProjectBindingsPreservingDrafts,
}
