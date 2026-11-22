/**
 * Sidebar — 左侧导航面板容器
 *
 * 纯路由容器，根据 sidebarView 切换子视图。
 * 所有子视图已拆分到 sidebar/ 子目录。
 */

import { useState, useEffect } from 'react'
import { BookOpen } from 'lucide-react'
import { useLayoutStore } from '../../stores/layout-store'
import { useProjectStore } from '../../stores/project-store'
import { ContextMenu } from '../ui/ContextMenu'
import { EmptyState } from '../ui/EmptyState'
import KnowledgePanel from './KnowledgePanel'
import ProjectTree from './sidebar/ProjectTree'
import CharactersView from './sidebar/CharactersView'
import {
  registerMenuSetter, unregisterMenuSetter,
  type SidebarMenuState,
} from './sidebar/sidebar-menu'
import { useLocaleStore } from '../../stores/locale-store'

/** 左侧面板 */
export default function Sidebar() {
  const sidebarView = useLayoutStore(s => s.sidebarView)
  const activeRailItem = useLayoutStore(s => s.activeRailItem)
  const currentProject = useProjectStore(s => s.currentProject)
  const text = useLocaleStore(s => s.text)
  // 全局右键菜单状态
  const [sidebarMenu, setSidebarMenu] = useState<SidebarMenuState | null>(null)

  // 注册 / 注销右键菜单 setter
  useEffect(() => {
    registerMenuSetter(setSidebarMenu)
    return () => { unregisterMenuSetter() }
  }, [])

  const viewTitles: Record<string, string> = {
    home:       text('主页', 'Home'),
    project:    text('项目结构', 'Project'),
    knowledge:  text('知识库', 'Knowledge'),
    characters: text('角色管理', 'Characters'),
    blueprint:  text('章节细纲', 'Chapter briefs'),
    world:      text('故事架构', 'Story architecture'),
    synopsis:   text('情节', 'Plot'),
    'plot-tree': text('剧情总览', 'Plot overview'),
  }
  const headerTitle = viewTitles[activeRailItem] ?? viewTitles[sidebarView]
  const workspaceNeedsProject = !currentProject && activeRailItem !== 'project'

  return (
    <div
      className="skin-workspace-panel w-full h-full flex flex-col overflow-hidden"
      style={{
        backgroundColor: 'var(--color-sidebar)',
        borderRight: '1px solid var(--color-border)',
      }}
    >
      <div className="panel-header">
        <span>{headerTitle}</span>
        <button
          type="button"
          onClick={() => useLayoutStore.getState().toggleSidebar()}
          title={text('收起侧边栏', 'Collapse sidebar')}
          aria-label={text('收起侧边栏', 'Collapse sidebar')}
          className="ml-auto flex h-6 w-6 items-center justify-center rounded transition-colors hover:bg-[var(--color-hover)]"
          style={{ color: 'var(--color-text-muted)' }}
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <path d="m11 17-5-5 5-5" />
            <path d="m18 17-5-5 5-5" />
          </svg>
        </button>
      </div>
      <div className="flex-1 overflow-y-auto py-1">
        {/* 空态收口：动作只在主区出现一次，这里只说明「打开项目后有什么」 */}
        {workspaceNeedsProject && (
          <EmptyState
            icon={<BookOpen size={28} />}
            message={text('未打开项目', 'No project open')}
            className="pb-[15vh] p-4"
            opacity={1}
          >
            <span
              className="text-xs text-center mt-0.5 leading-relaxed"
              style={{ color: 'var(--color-text-muted)' }}
            >
              {text(
                '打开项目后，这里显示当前视图的内容。',
                'Once a project is open, this view shows its content.',
              )}
            </span>
          </EmptyState>
        )}
        {!workspaceNeedsProject && sidebarView === 'project' && <ProjectTree />}
        {!workspaceNeedsProject && sidebarView === 'knowledge' && <KnowledgePanel />}
        {!workspaceNeedsProject && sidebarView === 'characters' && <CharactersView />}
      </div>

      {/* 动态右键菜单 */}
      {sidebarMenu && (
        <ContextMenu
          items={sidebarMenu.items}
          position={sidebarMenu.position}
          onClose={() => setSidebarMenu(null)}
        />
      )}
    </div>
  )
}
