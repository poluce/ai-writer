import { useRef, type MouseEvent } from 'react'
import { Plus, X } from 'lucide-react'

import { mergeProjectTabs } from '../../shared/project-tabs'
import { sameProjectPathKey } from '../../shared/project-session-context'
import { useLayoutStore } from '../../stores/layout-store'
import { useProjectStore } from '../../stores/project-store'
import { useI18n } from '../i18n/use-i18n'
import { HoverTip } from '../ui/HoverTip'

export default function ProjectTabStrip() {
  const { text } = useI18n()
  const currentProject = useProjectStore(s => s.currentProject)
  const recentProjects = useProjectStore(s => s.recentProjects)
  const projectTabs = useProjectStore(s => s.projectTabs)
  const projectTabsReady = useProjectStore(s => s.projectTabsReady)
  const loading = useProjectStore(s => s.loading)
  const projectPickerOpen = useLayoutStore(s => s.projectPickerOpen)
  const tabs = mergeProjectTabs(
    projectTabsReady ? (projectTabs ?? []) : (recentProjects ?? []),
    recentProjects ?? [],
    currentProject,
  )
  const addButtonRef = useRef<HTMLButtonElement>(null)

  const openProjectTab = (projectPath: string) => {
    if (loading) return
    useLayoutStore.getState().closeProjectPicker()
    if (sameProjectPathKey(currentProject?.path, projectPath)) return
    void useProjectStore.getState().openProject(projectPath)
  }

  const closeProjectTab = async (event: MouseEvent, projectPath: string) => {
    event.preventDefault()
    event.stopPropagation()
    if (loading) return
    await useProjectStore.getState().closeProjectTab(projectPath)
  }

  return (
    <div className="writer-project-tabs" role="tablist" aria-label={text('项目', 'Projects')}>
      <div className="writer-project-tab-scroll">
        {tabs.map(tab => {
          const current = sameProjectPathKey(currentProject?.path, tab.path)
          const wrapped = current && !projectPickerOpen
          return (
            <div
              key={tab.path}
              className={`writer-project-tab${wrapped ? ' is-active' : ''}`}
            >
              <HoverTip content={tab.path}>
                <button
                  type="button"
                  role="tab"
                  aria-selected={current}
                  aria-label={tab.name}
                  disabled={loading}
                  className="writer-project-tab-label"
                  onClick={() => openProjectTab(tab.path)}
                >
                  <span className="truncate">{tab.name}</span>
                </button>
              </HoverTip>
              <HoverTip content={text('关闭', 'Close')}>
                <button
                  type="button"
                  className="writer-project-tab-close"
                  aria-label={text(`关闭「${tab.name}」`, `Close “${tab.name}”`)}
                  disabled={loading}
                  onClick={event => void closeProjectTab(event, tab.path)}
                >
                  <X size={11} strokeWidth={2} />
                </button>
              </HoverTip>
            </div>
          )
        })}
      </div>

      <HoverTip content={text('打开项目', 'Open project')}>
        <button
          ref={addButtonRef}
          type="button"
          className="writer-command-button writer-project-tab-add"
          aria-label={text('打开项目', 'Open project')}
          aria-expanded={projectPickerOpen}
          disabled={loading}
          onClick={() => {
            const layout = useLayoutStore.getState()
            if (layout.projectPickerOpen) layout.closeProjectPicker()
            else layout.openProjectPicker()
          }}
        >
          <Plus size={14} strokeWidth={1.8} />
        </button>
      </HoverTip>
    </div>
  )
}
