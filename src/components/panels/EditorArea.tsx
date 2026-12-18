import { useEditorStore } from '../../stores/editor-store'
import { useLayoutStore } from '../../stores/layout-store'
import { useProjectStore } from '../../stores/project-store'
import { EditorCloseConfirmDialogs } from './editor-area/EditorCloseConfirmDialogs'
import { EditorMenus } from './editor-area/EditorMenus'
import { EditorShellFallback } from './editor-area/EditorShellFallback'
import { EditorTabBar } from './editor-area/EditorTabBar'
import { EditorTabContent } from './editor-area/EditorTabContent'
import {
  resolveEditorAreaShellView,
  resolveEditorTabContentRoute,
  resolveRevisionMergeView,
} from './editor-area/editor-area-routes'
import { useEditorSaveFlows } from './editor-area/use-editor-save-flows'
import { useEditorTabClose } from './editor-area/use-editor-tab-close'
import { useEditorTabMenus } from './editor-area/use-editor-tab-menus'
import { useEditorTabSession } from './editor-area/use-editor-tab-session'
import '../editor/novel-editor.css'

/**
 * 中间主编辑区协调器。
 *
 * 只负责读取 store、组合 Tab 会话/关闭/菜单/保存流程，并把纯路由决定交给
 * editor-area/ 下的纯选择器与专注子组件。所有 hooks 都在条件渲染之前调用，
 * 因此项目切换后的配置 Tab 激活、⌘W 快捷键与关闭确认状态在角色/知识库等
 * 固定页面下仍保持原有行为。
 */
export default function EditorArea() {
  const currentProject = useProjectStore((s) => s.currentProject)
  const tabs = useEditorStore(s => s.tabs)
  const activeTabId = useEditorStore(s => s.activeTabId)
  const openFile = useEditorStore(s => s.openFile)
  const setActiveTab = useEditorStore(s => s.setActiveTab)
  const sidebarView = useLayoutStore((s) => s.sidebarView)
  const activeRailItem = useLayoutStore((s) => s.activeRailItem)

  // ===== 所有 Hooks 必须在条件 return 之前 =====

  const session = useEditorTabSession({
    projectPath: currentProject?.path,
    tabs,
    activeTabId,
    openFile,
    setActiveTab,
  })
  const close = useEditorTabClose({ tabs, currentProject })
  const menus = useEditorTabMenus({
    setActiveTab,
    tryCloseTab: close.tryCloseTab,
    tryBatchClose: close.tryBatchClose,
  })
  const saveFlows = useEditorSaveFlows(currentProject, session.activeTab)

  // ===== 条件渲染 =====
  const shell = resolveEditorAreaShellView({
    project: currentProject,
    sidebarView,
    activeRailItem,
    tabCount: tabs.length,
  })

  // 未打开项目、角色/知识库固定页、或有项目但无 Tab：交给外壳视图组件。
  if (shell.kind !== 'tabs') {
    return <EditorShellFallback view={shell} />
  }

  // shell 为 tabs 时项目必然存在；这里只用于收窄类型。
  if (!currentProject) return null

  const activeTab = session.activeTab
  const route = resolveEditorTabContentRoute(activeTab, currentProject.path)
  const mergeView = resolveRevisionMergeView(activeTab, currentProject.path)

  return (
    <div
      className="skin-workspace-page w-full h-full flex flex-col overflow-hidden"
      style={{ backgroundColor: 'var(--color-editor-bg)' }}
    >
      {/* Tab 条：左右箭头 + 可横向滚动区域 + 三个点菜单 */}
      <EditorTabBar
        tabs={tabs}
        activeTabId={activeTabId}
        tabBarRef={session.tabBarRef}
        activeTabRef={session.activeTabRef}
        moreButtonRef={menus.moreButtonRef}
        onActivateTab={setActiveTab}
        onTabContextMenu={menus.openTabMenu}
        onCloseRequest={close.tryCloseTab}
        onSwitchTab={session.switchTab}
        onToggleMoreMenu={menus.toggleMoreMenu}
      />

      {/* 编辑区主体 */}
      <div className="flex-1 overflow-hidden">
        <EditorTabContent
          route={route}
          mergeView={mergeView}
          onSaveRecovery={saveFlows.saveRecoveryCandidate}
          onSavePhysical={saveFlows.savePhysicalChapter}
          onCommitMerge={saveFlows.commitMergedRevision}
          onDismissMerge={saveFlows.dismissRevisionMerge}
          onCancelMerge={saveFlows.cancelRevisionMerge}
        />
      </div>

      {/* Tab 右键菜单与三个点菜单（已打开的编辑器列表 + Tab 操作） */}
      <EditorMenus
        tabs={tabs}
        activeTabId={activeTabId}
        tabMenu={menus.tabMenu}
        moreMenuOpen={menus.moreMenuOpen}
        moreMenuPosition={menus.moreMenuPosition}
        onCloseTabMenu={menus.closeTabMenu}
        onCloseMoreMenu={menus.closeMoreMenu}
        onIntent={menus.handleMenuIntent}
      />

      {/* 关闭未保存 Tab 的单个/批量确认弹窗 */}
      <EditorCloseConfirmDialogs
        tabs={tabs}
        closeConfirm={close.closeConfirm}
        batchCloseConfirm={close.batchCloseConfirm}
        onDismissCloseConfirm={close.dismissCloseConfirm}
        onDismissBatchClose={close.dismissBatchClose}
        onConfirmDiscardClose={close.confirmDiscardClose}
        onConfirmDiscardBatch={close.confirmDiscardBatch}
      />
    </div>
  )
}
