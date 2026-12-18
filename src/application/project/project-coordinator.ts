/**
 * ProjectService — 项目生命周期与跨 Store 协调的单例调度层
 *
 * 职责：
 * 1. 项目打开/关闭时统一初始化/清空 Layer 2 Store（character、draft）
 * 2. 监听 EventBus 事件，驱动 Store 数据刷新
 * 3. 同步 editor-store 中已打开 Tab 的内容（定稿后磁盘文件已变更的场景）
 *
 * 设计原则：
 * - 组件不再自行 useEffect 加载数据、不再监听 window 事件
 * - 所有跨 Store 联动都经过此 Service
 * - Store 只暴露纯数据 + 操作方法，不包含生命周期逻辑
 */

import { globalEventBus, type EventPayloadMap } from '../../shared/event-bus'
import { useProjectStore } from '../../stores/project-store'
import { useCharacterStore } from '../../stores/character-store'
import { useDraftStore } from '../../stores/draft-store'
import { useEditorStore } from '../../stores/editor-store'
import { getI18nState } from '../ui/i18n'
import { subscribeAgentConversationPersistence } from '../../services/agent/conversation-archive'
import {
  projectSessionContextFromProject,
  sameProjectSessionContext,
} from '../../shared/project-session-context'
import { isProjectSessionCurrent } from './project-lifecycle-hooks'
import {
  reconcileFinalizationCompletion,
  type FinalizationCompletion,
  type FinalizationSnapshot,
} from '../../services/finalization-snapshot'

export {
  disableProjectBindingsPreservingDrafts,
  onProjectClosed,
  onProjectOpening,
  onProjectOpened,
  projectLifecycleHooks,
} from './project-lifecycle-hooks'

/** 存放解绑函数，用于 dispose 时清理 */
let disposers: Array<() => void> = []

function runProjectEventTask(label: () => string, task: () => Promise<void>): void {
  void task().catch((error) => {
    const message = error instanceof Error ? error.message : String(error)
    const locale = getI18nState().locale
    const localizedLabel = label()
    console.error(`[ProjectService] ${localizedLabel}:`, error)
    globalEventBus.emit('SYSTEM_NOTICE', {
      level: 'error',
      message: locale === 'zh-CN' ? `${localizedLabel}：${message}` : localizedLabel,
    })
  })
}

/**
 * 初始化 ProjectService — 注册所有事件监听与项目生命周期钩子
 * 应在 App 挂载时调用一次
 */
export function initProjectService(): void {
  const text = getI18nState().text
  // 防止重复初始化
  if (disposers.length > 0) return

  // === 监听 EventBus 事件 ===

  // 工作流完成 → 刷新文件树 + 草稿（覆盖所有工作流类型）
  disposers.push(
    globalEventBus.on('WORKFLOW_COMPLETE', (payload) => runProjectEventTask(
      () => text('工作流完成后的项目刷新失败', 'Could not refresh project data after workflow completion'),
      async () => {
      // 工作流完成 → 刷新文件树 + 草稿（覆盖保留工作流类型）
      console.log('[ProjectService] WORKFLOW_COMPLETE 事件触发:', payload.type)
      if (!isProjectSessionCurrent(payload.projectSession)) return

      // 刷新文件树（所有工作流完成后都需要）
      console.log('[ProjectService] 开始刷新文件树...')
      await useProjectStore.getState().refreshFileTree(
        payload.projectPath,
        undefined,
        payload.projectSession,
      )
      if (!isProjectSessionCurrent(payload.projectSession)) return
      console.log('[ProjectService] 文件树刷新完成')

      // 根据工作流类型精准刷新
      if (payload.type === 'chapter_finalize') {
        // 章节定稿完成 → 刷新草稿 + 角色卡（定稿后处理会更新角色状态）
        console.log('[ProjectService] 刷新草稿和角色卡...')
        await Promise.all([
          useDraftStore.getState().loadAllDrafts(payload.projectPath, payload.projectSession),
          useCharacterStore.getState().load(payload.projectPath, payload.projectSession),
        ])
        if (!isProjectSessionCurrent(payload.projectSession)) return
        console.log('[ProjectService] 草稿和角色卡刷新完成')
      }
      },
    ))
  )

  // 定稿完成 → 刷新草稿 + 角色 + 文件树 + 同步编辑器 Tab
  disposers.push(
    globalEventBus.on('FINALIZE_COMPLETE', (payload) => runProjectEventTask(
      () => text('定稿后的项目刷新失败', 'Could not refresh project data after finalization'),
      async () => {
      const project = useProjectStore.getState().currentProject
      if (!project || !sameProjectSessionContext(
        projectSessionContextFromProject(project),
        payload.projectSession,
      )) return

      // 只用完成事件携带的不可变快照结算 tab。不得为此回读数据库正文，
      // 否则完成事件可能覆盖用户在定稿等待期间的新编辑。
      syncFinalizedDraftTab(payload)

      await Promise.all([
        useDraftStore.getState().loadChapterDrafts(
          payload.chapterNumber,
          payload.projectPath,
          payload.projectSession,
        ),
        useCharacterStore.getState().load(payload.projectPath, payload.projectSession),
        useProjectStore.getState().refreshFileTree(
          payload.projectPath,
          undefined,
          payload.projectSession,
        ),
      ])
      if (!isProjectSessionCurrent(payload.projectSession)) return
      },
    ))
  )

  // 资源刷新请求（由知识库等模块触发）
  disposers.push(
    globalEventBus.on('REFRESH_RESOURCE', (payload) => runProjectEventTask(
      () => text('项目资源刷新失败', 'Could not refresh project resources'),
      async () => {
      const projectPath = payload.projectPath
      if (!isProjectSessionCurrent(payload.projectSession)) return
      const resources = payload.resources
      if (resources.includes('all') || resources.includes('characterCards')) {
        await useCharacterStore.getState().load(projectPath, payload.projectSession)
        if (!isProjectSessionCurrent(payload.projectSession)) return
      }
      if (resources.includes('all') || resources.includes('drafts')) {
        await useDraftStore.getState().loadAllDrafts(projectPath, payload.projectSession)
        if (!isProjectSessionCurrent(payload.projectSession)) return
      }
      if (resources.includes('all') || resources.includes('fileTree')) {
        await useProjectStore.getState().refreshFileTree(
          projectPath,
          undefined,
          payload.projectSession,
        )
        if (!isProjectSessionCurrent(payload.projectSession)) return
      }
      },
    ))
  )

  subscribeAgentConversationPersistence()
  console.log('[ProjectService] 已初始化，事件监听已注册')
}

/**
 * 将定稿完成事件与原始不可变快照进行精确 reconciliation。
 * 绝不回读数据库正文：完成事件晚到时必须保留用户后续编辑。
 */
function syncFinalizedDraftTab(payload: EventPayloadMap['FINALIZE_COMPLETE']): void {
  const snapshot: FinalizationSnapshot = {
    tabId: payload.tabId,
    projectPath: payload.projectPath,
    projectSession: payload.projectSession,
    draftId: payload.draftId,
    chapterNumber: payload.chapterNumber,
    chapterTitle: payload.chapterTitle,
    content: payload.snapshotContent,
    contentRevision: payload.contentRevision,
  }
  const completion: FinalizationCompletion = {
    finalizationId: payload.finalizationId,
    contentHash: payload.contentHash,
    contentRevision: payload.contentRevision,
    draftId: payload.draftId,
    projectPath: payload.projectPath,
    projectSession: payload.projectSession,
    publicationStatus: payload.publicationStatus,
  }
  useEditorStore.setState(state => ({
    tabs: state.tabs.map(tab => reconcileFinalizationCompletion(tab, snapshot, completion)),
  }))
}

/**
 * 销毁 ProjectService — 清理所有事件监听
 * 生命周期钩子由启动入口安装的 RendererServices 提供，不在这里反注册。
 * 通常在 App 卸载时调用
 */
export function disposeProjectService(): void {
  for (const dispose of disposers) {
    dispose()
  }
  disposers = []
  console.log('[ProjectService] 已销毁')
}
