import { useEffect } from 'react'

import { OpenProjectFirstPage } from '../panels/OpenProjectFirstPage'
import { useI18n } from '../i18n/use-i18n'
import { useLayoutStore } from '../../stores/layout-store'
import { useProjectStore } from '../../stores/project-store'

/**
 * 已打开项目时，用同一张启动页盖在工作区上面。
 * 工作区保持挂载，标题栏项目标签也还在，选书或返回都不用先拆掉当前界面。
 */
export function ProjectPickerOverlay() {
  const { text } = useI18n()
  const projectPickerOpen = useLayoutStore(s => s.projectPickerOpen)
  const hasOpenProject = useProjectStore(s => Boolean(s.currentProject))
  const visible = projectPickerOpen && hasOpenProject

  useEffect(() => {
    if (!visible) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      useLayoutStore.getState().closeProjectPicker()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [visible])

  if (!visible) return null

  return (
    <div
      className="project-picker-overlay"
      role="dialog"
      aria-modal="true"
      aria-label={text('打开项目', 'Open project')}
    >
      <OpenProjectFirstPage mode="launcher" />
    </div>
  )
}
