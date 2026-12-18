import { useCallback, useEffect, useRef } from 'react'

import type { EditorTab } from '../../../shared/contracts/editor-tab'
import { getI18nState } from '../../i18n/use-i18n'
import {
  findActiveTab,
  resolveAdjacentTabId,
  resolveFallbackActiveTabId,
  type TabSwitchDirection,
} from './editor-tab-selection'

interface UseEditorTabSessionOptions {
  projectPath: string | undefined
  tabs: readonly EditorTab[]
  activeTabId: string | null
  openFile: (tab: EditorTab) => void
  setActiveTab: (tabId: string) => void
}

/**
 * 编辑区 Tab 会话生命周期：
 * - 打开/切换项目后激活该项目自己的配置 Tab（以绝对路径区分项目）；
 * - activeTabId 失效时兜底激活第一个 Tab；
 * - 活跃 Tab 变化时把它平滑滚动到可见区域；
 * - 左右箭头在已打开 Tab 之间循环切换。
 */
export function useEditorTabSession({
  projectPath,
  tabs,
  activeTabId,
  openFile,
  setActiveTab,
}: UseEditorTabSessionOptions) {
  // 打开或切换项目后，激活该项目自己的配置 Tab。
  // project.id 对所有项目都可能相同，因此必须以绝对路径作为切换身份。
  // openFile 会复用同项目的现有配置 Tab，同时保留其他项目的未保存 Tab。
  useEffect(() => {
    if (!projectPath) return
    openFile({
      id: 'config',
      name: getI18nState().text('作品设定', 'Story settings'),
      type: 'config',
      projectKey: projectPath,
    })
  }, [projectPath, openFile])

  const activeTab = findActiveTab(tabs, activeTabId)

  // 防御性兜底：tabs 有内容但 activeTabId 无效时，激活第一个 tab。
  const fallbackActiveTabId = resolveFallbackActiveTabId(tabs, activeTabId)
  useEffect(() => {
    if (fallbackActiveTabId) setActiveTab(fallbackActiveTabId)
  }, [fallbackActiveTabId, setActiveTab])

  // Tab 条自动滚动到当前活跃 Tab。
  const tabBarRef = useRef<HTMLDivElement>(null)
  const activeTabRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (activeTabRef.current && tabBarRef.current) {
      activeTabRef.current.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' })
    }
  }, [activeTabId])

  /** 点击左右箭头时切换到上/下一个 Tab。 */
  const switchTab = useCallback((direction: TabSwitchDirection) => {
    const nextTabId = resolveAdjacentTabId(tabs, activeTabId, direction)
    if (nextTabId) setActiveTab(nextTabId)
  }, [tabs, activeTabId, setActiveTab])

  return { activeTab, tabBarRef, activeTabRef, switchTab }
}
