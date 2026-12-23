import { useState, useEffect } from 'react'
import { CheckCircle2, FolderOpen } from 'lucide-react'
import { useProjectStore } from '../../stores/project-store'
import { useLayoutStore } from '../../stores/layout-store'
import { useWorkflowStore } from '../../stores/workflow-store'
import { useI18n } from '../i18n/use-i18n'
import { APP_BRAND } from '../../shared/brand'
import { publicAssetUrl } from '../../shared/public-asset'
import { HoverTip, withHoverTip } from '../ui/HoverTip'

/** 底部状态栏 — JetBrains 风格：22px、深灰底、多分段、任务胶囊可点击 */
export default function StatusBar() {
  const currentProject = useProjectStore((s) => s.currentProject)
  const { text } = useI18n()

  return (
    <div
      className="writer-statusbar no-select flex items-center justify-between"
      style={{
        height: 'var(--height-statusbar)',
        fontSize: 10.5,
        flexShrink: 0,
      }}
    >
      {/* 左侧 */}
      <div className="flex items-center h-full">
        <StatusBarSegment title={`${text(APP_BRAND.zhName, APP_BRAND.enName)} v${__APP_VERSION__}`}>
          <img src={publicAssetUrl('logo.svg')} alt="logo" className="w-[11px] h-[11px] object-contain" />
          <span className="opacity-90 font-medium">{text(APP_BRAND.shortName, APP_BRAND.enName)}</span>
          <span className="font-mono" style={{ color: 'var(--color-text-muted)' }}>v{__APP_VERSION__}</span>
        </StatusBarSegment>

        {currentProject && (
          <StatusBarSegment title={currentProject.path}>
            <FolderOpen size={11} style={{ opacity: 0.7 }} />
            <span className="opacity-80 max-w-[180px] truncate">{currentProject.name}</span>
          </StatusBarSegment>
        )}
      </div>

      {/* 右侧：AI 任务胶囊 */}
      <div className="flex items-center h-full">
        <AITaskCapsule />
      </div>
    </div>
  )
}


// ===== AI 任务胶囊指示器（Layer 1）=====

/**
 * StatusBar 中心区域的 AI 工作流胶囊
 * - 无任务时不渲染
 * - 有任务时显示步骤名 + 微型进度条 + 百分比
 * - 多任务时显示 "N个任务运行中"
 * - 完成后短暂显示完成态然后淡出
 */
function AITaskCapsule() {
  const { text } = useI18n()
  // 使用 selector 精确订阅，避免 globalLogs 等高频字段导致被动重渲染
  const activeRuns = useWorkflowStore(s => s.activeRuns)
  const getActiveStepInfo = useWorkflowStore(s => s.getActiveStepInfo)
  // 使用 string 而非 object，避免引用变化导致不必要的 effect 重触发
  const [completedTitle, setCompletedTitle] = useState<string | null>(null)

  // 监听任务从有到无的转换，短暂显示完成态
  useEffect(() => {
    if (activeRuns.length === 0 && completedTitle) {
      const timer = setTimeout(() => setCompletedTitle(null), 1800)
      return () => clearTimeout(timer)
    }
  }, [activeRuns.length, completedTitle])

  // 监听任务完成事件：当活跃列表刚变为空时触发（只依赖 activeRuns.length）
  useEffect(() => {
    if (activeRuns.length > 0) return // 还有活跃任务，不做操作
    const { history } = useWorkflowStore.getState()
    if (history.length > 0) {
      const latest = history[0]
      if (latest.status === 'completed') {
        // 使用函数式更新，只有值实际不同时才触发重渲染
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setCompletedTitle(prev => {
          const newTitle = latest.title
          return prev === newTitle ? prev : newTitle
        })
      }
    }
  }, [activeRuns.length])

  const stepInfo = getActiveStepInfo()

  // 完成态渲染
  if (!stepInfo && completedTitle) {
    return (
      <div
        className="ai-task-capsule ai-task-capsule--complete"
        onClick={() => useLayoutStore.getState().openBottomTab('tasks')}
      >
        <CheckCircle2 size={10} />
        <span className="truncate">
          {text(`${completedTitle.replace(/^[^\s]+\s/, '')} 完成`, `${completedTitle.replace(/^[^\s]+\s/, '')} complete`)}
        </span>
      </div>
    )
  }

  // 无任务
  if (!stepInfo) return null

  const { stepName, progress, total, completed } = stepInfo

  // 多任务模式
  if (activeRuns.length > 1) {
    return (
      <HoverTip content={text('点击查看任务进度', 'View task progress')}>
      <div
        className="ai-task-capsule"
        onClick={() => useLayoutStore.getState().openBottomTab('tasks')}
      >
        {/* 脉冲圆点 */}
        <span
          className="w-[5px] h-[5px] rounded-full animate-pulse flex-shrink-0"
          style={{ backgroundColor: 'var(--color-accent)' }}
        />
        <span>{text(`${activeRuns.length}个任务运行中...`, `${activeRuns.length} tasks running...`)}</span>
      </div>
      </HoverTip>
    )
  }

  // 单任务模式：步骤名 + 微型进度条 + 百分比
  const effectiveProgress = Math.max(5, progress)
  return (
    <HoverTip content={text('点击查看任务详情', 'View task details')}>
    <div
      className="ai-task-capsule"
      onClick={() => useLayoutStore.getState().openBottomTab('tasks')}
    >
      {/* 脉冲圆点 */}
      <span
        className="w-[5px] h-[5px] rounded-full animate-pulse flex-shrink-0"
        style={{ backgroundColor: 'var(--color-accent)' }}
      />
      {/* 步骤名（截断） */}
      <span className="truncate max-w-[120px]">{stepName}</span>
      {/* 微型进度条 */}
      <div
        style={{
          width: 40,
          height: 2,
          borderRadius: 1,
          backgroundColor: 'rgba(var(--color-accent-rgb), 0.2)',
          overflow: 'hidden',
          flexShrink: 0,
        }}
      >
        <div
          style={{
            height: '100%',
            width: `${effectiveProgress}%`,
            backgroundColor: 'var(--color-accent)',
            borderRadius: 1,
            transition: 'width 0.5s ease',
          }}
        />
      </div>
      {/* 进度百分比 */}
      <span className="font-mono text-[0.62rem] flex-shrink-0 opacity-80">
        {completed}/{total}
      </span>
    </div>
    </HoverTip>
  )
}


/** 状态栏分段（可点击） */
function StatusBarSegment({
  children,
  title,
  onClick,
}: {
  children: React.ReactNode
  title?: string
  onClick?: () => void
}) {
  const segment = (
    <div
      className="writer-statusbar-segment flex items-center gap-1 px-2 h-full cursor-default transition-colors"
      aria-label={title}
      onClick={onClick}
      style={{ cursor: onClick ? 'pointer' : 'default' }}
    >
      {children}
    </div>
  )
  return withHoverTip(title, segment)
}
