/**
 * 后处理状态面板 — 纯展示组件
 *
 * 展示后处理流水线各步骤的成功/失败状态，
 * 并提供单步重试和全部重试入口。
 * 数据加载、项目会话校验与事件刷新由调用方容器负责，本组件只接收
 * 已加载的状态、本地化函数与回调，不直接读取任何 store 或事件总线。
 *
 * 使用场景：
 * - 草稿箱章节卡片（定稿后处理状态）
 * - 故事架构页（角色卡提取状态）
 */

import { useEffect, useState } from 'react'
import { RefreshCw, CheckCircle2, XCircle, AlertTriangle, Clock, ChevronDown, ChevronUp } from 'lucide-react'
import { Button } from './Button'
import { HoverTip, withHoverTip } from './HoverTip'
import { cn } from '../../lib/utils'
import type { PostProcessStatus } from '../../services/workflows/workflow-utils'
import type { I18nLocale, I18nText } from '../i18n/use-i18n'

interface PostProcessStatusPanelProps {
  /** 已加载的后处理状态；null 时不渲染（由容器负责加载与事件刷新）。 */
  status: PostProcessStatus | null
  /** 调用方注入的本地化函数，纯展示组件不自行读取语言 store。 */
  text: I18nText
  /** 当前界面语言，仅用于绝对时间格式。 */
  locale?: I18nLocale
  /** 重试回调（传 stepKey 则单步重试，不传则重试全部失败步骤） */
  onRetry?: (stepKey?: string) => void
  /** 是否默认展开（默认 false，折叠显示摘要） */
  defaultExpanded?: boolean
  /** 加载状态后的回调，通知父组件是否有失败项 */
  onStatusLoad?: (hasFailure: boolean) => void
  /** 额外 CSS 类名 */
  className?: string
}

type StepPresentation = 'success' | 'pending' | 'failed'

/**
 * A fresh post-process run persists every step before it attempts any of them.
 * The database default is `ok = false`, so distinguish that pending shape from
 * a failed attempt by requiring durable failure evidence.
 */
function getStepPresentation(step: PostProcessStatus['steps'][string]): StepPresentation {
  if (step.ok) return 'success'

  const hasFailureEvidence = Number(step.attemptCount) > 0
    || Boolean(step.error?.trim())
    || Boolean(step.lastAttemptAt?.trim())
    || Boolean(step.completedAt?.trim())

  return hasFailureEvidence ? 'failed' : 'pending'
}

export function PostProcessStatusPanel({
  status,
  text,
  locale = 'zh-CN',
  onRetry,
  defaultExpanded = false,
  onStatusLoad,
  className,
}: PostProcessStatusPanelProps) {
  const [expanded, setExpanded] = useState(defaultExpanded)

  // 状态变化时回调给父组件
  useEffect(() => {
    if (!status) return
    const isFailed = Object.values(status.steps).some(
      step => getStepPresentation(step) === 'failed',
    )
    if (onStatusLoad) {
      onStatusLoad(isFailed)
    }
  }, [status, onStatusLoad])

  // 无状态文件 → 不渲染
  if (!status) return null

  const steps = Object.entries(status.steps).map(([key, step]) => ({
    key,
    step,
    presentation: getStepPresentation(step),
  }))
  const failedSteps = steps.filter(({ presentation }) => presentation === 'failed')
  const pendingSteps = steps.filter(({ presentation }) => presentation === 'pending')
  const successCount = steps.filter(({ presentation }) => presentation === 'success').length
  const totalCount = steps.length
  const hasFailure = failedSteps.length > 0
  const hasCriticalFailure = failedSteps.some(({ step }) => step.critical)

  if (!hasFailure && pendingSteps.length > 0) {
    return (
      <div className={cn(
        'flex items-center gap-1.5 px-2 py-1 rounded text-[10px] text-[var(--color-text-secondary)]',
        'bg-amber-500/8',
        className,
      )}>
        <Clock size={12} className="text-[var(--color-warning,#f59e0b)]" />
        <span>{text(
          `${status.sourceLabel} 正在处理（${successCount}/${totalCount}）`,
          `${status.sourceLabel} Processing (${successCount}/${totalCount})`,
        )}</span>
      </div>
    )
  }

  if (!hasFailure) {
    return (
      <div className={cn(
        'flex items-center gap-1.5 px-2 py-1 rounded text-[10px] text-[var(--color-success-text,#386042)]',
        'bg-green-500/8',
        className,
      )}>
        <CheckCircle2 size={12} />
        <span>{text(
          `${status.sourceLabel} 完成（${successCount}/${totalCount}）`,
          `${status.sourceLabel} complete (${successCount}/${totalCount})`,
        )}</span>
      </div>
    )
  }

  // 有失败 → 显示带折叠的详情面板
  return (
    <div className={cn(
      'rounded-md border overflow-hidden',
      hasCriticalFailure
        ? 'border-red-500 bg-red-500/8'
        : 'border-amber-500 bg-amber-500/8',
      className,
    )}>
      {/* 折叠头部 */}
      <button
        onClick={() => setExpanded(!expanded)}
        className="w-full flex items-center justify-between px-3 py-2 text-left cursor-pointer hover:opacity-80 transition-opacity"
      >
        <div className="flex items-center gap-1.5">
          <AlertTriangle size={13} className={
            hasCriticalFailure
              ? 'text-[var(--color-error,#ef4444)]'
              : 'text-[var(--color-warning,#f59e0b)]'
          } />
          <span className="text-[11px] font-medium text-[var(--color-text)]">
            {text(
              `${status.sourceLabel} — ${failedSteps.length} 个步骤失败`,
              `${status.sourceLabel} — ${failedSteps.length} ${failedSteps.length === 1 ? 'step' : 'steps'} failed`,
            )}
          </span>
          <span className="text-[10px] text-[var(--color-text-muted)]">
            ({successCount}/{totalCount})
          </span>
        </div>
        {expanded ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
      </button>

      {/* 展开详情 */}
      {expanded && (
        <div className="px-3 pb-2.5 space-y-1">
          {steps.map(({ key, step, presentation }) => (
            <div
              key={key}
              className="flex items-center justify-between gap-2 py-1 text-[11px]"
            >
              <div className="flex items-center gap-1.5 min-w-0">
                {presentation === 'success' ? (
                  <CheckCircle2 size={12} className="text-[var(--color-success,#22c55e)] shrink-0" />
                ) : presentation === 'pending' ? (
                  <Clock size={12} className="text-[var(--color-warning,#f59e0b)] shrink-0" />
                ) : (
                  <XCircle size={12} className="text-[var(--color-error,#ef4444)] shrink-0" />
                )}
                <span className={cn(
                  'truncate',
                  presentation === 'success'
                    ? 'text-[var(--color-text-secondary)]'
                    : 'text-[var(--color-text)]',
                )}>
                  {step.label}
                </span>
                {presentation === 'pending' && (
                  <span className="shrink-0 text-[9px] text-[var(--color-text-muted)]">
                    {text('处理中', 'In progress')}
                  </span>
                )}
                {step.critical && presentation === 'failed' && (
                  <span className="shrink-0 px-1 py-0.5 rounded text-[9px] bg-red-500/15 text-[var(--color-error-text)]">
                    {text('关键', 'Critical')}
                  </span>
                )}
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {presentation === 'success' ? (
                  <span className="text-[10px] text-[var(--color-text-muted)]">
                    {step.completedAt ? new Date(step.completedAt).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' }) : ''}
                  </span>
                ) : presentation === 'failed' ? (
                  <>
                    {withHoverTip(
                      step.error,
                      <span className="text-[10px] text-[var(--color-error-text,#8F3020)] max-w-[120px] truncate">
                      {step.error || text('失败', 'Failed')}
                    </span>,
                    )}
                    {onRetry && (
                      <HoverTip content={text('重试此步骤', 'Retry this step')}>
                      <button
                        onClick={(e) => { e.stopPropagation(); onRetry(key) }}
                        className="p-0.5 rounded hover:bg-[var(--color-hover)] transition-colors cursor-pointer"
                        aria-label={text('重试此步骤', 'Retry this step')}
                      >
                        <RefreshCw size={11} className="text-[var(--color-accent)]" />
                      </button>
                      </HoverTip>
                    )}
                  </>
                ) : (
                  <span className="text-[10px] text-[var(--color-text-muted)]">
                    {text('等待执行', 'Waiting')}
                  </span>
                )}
              </div>
            </div>
          ))}

          {/* 底部操作栏 */}
          <div className="flex items-center justify-between pt-1.5 border-t border-[var(--color-border)]">
            <div className="flex items-center gap-1 text-[10px] text-[var(--color-text-muted)]">
              <Clock size={10} />
              <span>
                {text(
                  `上次尝试 ${new Date(status.updatedAt).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })}`,
                  `Last attempt ${new Date(status.updatedAt).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })}`,
                )}
              </span>
            </div>
            {onRetry && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => onRetry()}
                className="gap-1"
              >
                <RefreshCw size={10} />
                {text('重试失败步骤', 'Retry failed steps')}
              </Button>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
