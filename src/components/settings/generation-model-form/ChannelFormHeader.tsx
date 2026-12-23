/**
 * 表单头部 — 返回列表、渠道标题（编辑渠道 / 新建渠道配置）与关闭按钮。
 */
import { ArrowLeft, X } from 'lucide-react'
import { useI18n } from '../../i18n/use-i18n'
import { HoverTip } from '../../ui/HoverTip'

export function ChannelFormHeader({
  channelName,
  onCancel,
}: {
  channelName: string
  onCancel: () => void
}) {
  const { text } = useI18n()

  return (
    <div className="flex items-center justify-between pb-3 border-b border-[var(--color-border)]">
      <button
        type="button"
        onClick={onCancel}
        className="flex items-center gap-1.5 text-xs font-medium text-[var(--color-text-muted)] hover:text-[var(--color-text)] transition-colors cursor-pointer py-1 px-2 rounded-md hover:bg-[var(--color-hover)]"
      >
        <ArrowLeft size={14} />
        <span>{text('返回列表', 'Back to list')}</span>
      </button>
      <span className="text-sm font-semibold" style={{ color: 'var(--color-text)' }}>
        {channelName ? text(`编辑渠道：${channelName}`, `Edit channel: ${channelName}`) : text('新建渠道配置', 'New channel configuration')}
      </span>
      <HoverTip content={text('取消并返回', 'Cancel and return')}>
      <button
        type="button"
        onClick={onCancel}
        aria-label={text('返回', 'Back')}
        className="p-1 rounded-md text-[var(--color-text-muted)] hover:text-[var(--color-text)] hover:bg-[var(--color-hover)] transition-colors cursor-pointer"
      >
        <X size={15} />
      </button>
      </HoverTip>
    </div>
  )
}
