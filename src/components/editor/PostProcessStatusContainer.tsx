/**
 * 后处理状态面板容器。
 *
 * 负责冻结当前项目会话、读取持久化后处理状态、监听定稿/工作流完成事件
 * 自动刷新，并把已加载的状态、本地化函数和回调注入纯展示组件
 * `PostProcessStatusPanel`。展示组件本身不读取 store，也不接触事件总线。
 */

import { useCallback, useEffect, useState } from 'react'
import { useProjectStore } from '../../stores/project-store'
import {
  readPostProcessStatus,
  type PostProcessStatus,
} from '../../services/workflows/workflow-utils'
import { sameProjectSessionContext } from '../../shared/project-session-context'
import {
  captureProjectSession,
  isProjectSessionCurrent,
} from '../project-session-gate'
import { useI18n } from '../i18n/use-i18n'
import { onFinalizeComplete, onWorkflowComplete } from '../../application/ui/events'
import { PostProcessStatusPanel } from '../ui/PostProcessStatusPanel'

export interface PostProcessStatusContainerProps {
  /** 状态文件 scope 标识，如 'chapter_1_finalize' */
  scope: string
  /** 重试回调（传 stepKey 则单步重试，不传则重试全部失败步骤） */
  onRetry?: (stepKey?: string) => void
  /** 是否默认展开（默认 false，折叠显示摘要） */
  defaultExpanded?: boolean
  /** 加载状态后的回调，通知父组件是否有失败项 */
  onStatusLoad?: (hasFailure: boolean) => void
  /** 额外 CSS 类名 */
  className?: string
}

export function PostProcessStatusContainer({
  scope,
  onRetry,
  defaultExpanded = false,
  onStatusLoad,
  className,
}: PostProcessStatusContainerProps) {
  const [status, setStatus] = useState<PostProcessStatus | null>(null)
  const [loading, setLoading] = useState(true)
  const project = useProjectStore(s => s.currentProject)
  const { locale, text } = useI18n()

  // 加载状态文件
  const loadStatus = useCallback(async () => {
    const projectSession = captureProjectSession(project)
    if (!projectSession) return
    const s = await readPostProcessStatus(projectSession.projectPath, scope, projectSession)
    if (!isProjectSessionCurrent(projectSession)) return
    setStatus(s)
    setLoading(false)
  }, [project, scope])

  // Initial load
  useEffect(() => {
    let mounted = true
    const init = async () => {
      const projectSession = captureProjectSession(project)
      if (!projectSession) return
      setLoading(true)
      const s = await readPostProcessStatus(projectSession.projectPath, scope, projectSession)
      if (mounted && isProjectSessionCurrent(projectSession)) {
        setStatus(s)
        setLoading(false)
      }
    }
    init()
    return () => { mounted = false }
  }, [project, scope])

  // 定稿/工作流完成后自动刷新当前项目的后处理状态
  useEffect(() => {
    const matchesCurrentProject = (eventSession: Parameters<typeof sameProjectSessionContext>[0]) => {
      const projectSession = captureProjectSession(project)
      return !!projectSession && sameProjectSessionContext(projectSession, eventSession)
    }
    const unsub1 = onFinalizeComplete(({ projectSession }) => {
      if (matchesCurrentProject(projectSession)) void loadStatus()
    })
    const unsub2 = onWorkflowComplete(({ projectSession }) => {
      if (matchesCurrentProject(projectSession)) void loadStatus()
    })
    return () => { unsub1(); unsub2() }
  }, [loadStatus, project])

  if (loading) return null

  return (
    <PostProcessStatusPanel
      status={status}
      text={text}
      locale={locale}
      onRetry={onRetry}
      defaultExpanded={defaultExpanded}
      onStatusLoad={onStatusLoad}
      className={className}
    />
  )
}
