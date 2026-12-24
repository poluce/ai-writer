/**
 * SidebarShared — sidebar components shared by the project tree.
 *
 * Non-component helpers live in focused `.ts` modules beside this file so
 * Fast Refresh can preserve this component's state during development.
 */

import type { MouseEvent } from 'react'
import { CheckCircle2 } from 'lucide-react'

import { renderIcon } from './sidebar-icons'
import { withHoverTip } from '../../ui/HoverTip'

interface LeafItemProps {
  iconName: string
  label: string
  desc?: string
  badge?: string
  badgeDone?: boolean
  badgeColor?: string
  doneLabel?: string
  onClick?: () => void
  onContextMenu?: (event: MouseEvent) => void
  uiTarget?: string
}

/** 叶子节点（无子级，带可选状态徽章） */
export function LeafItem({
  iconName,
  label,
  desc,
  badge,
  badgeDone,
  badgeColor,
  doneLabel,
  onClick,
  onContextMenu,
  uiTarget,
}: LeafItemProps) {
  const row = (
    <div
      className="tree-item gap-1.5 cursor-pointer select-none"
      style={{ paddingLeft: 8 }}
      data-ui-target={uiTarget}
      onClick={onClick}
      onContextMenu={onContextMenu}
    >
      <span className="flex-shrink-0" style={{ color: 'var(--color-text-muted)' }}>{renderIcon(iconName, 14)}</span>
      <span className="text-sm font-medium flex-1 min-w-0 truncate" style={{ color: 'var(--color-text)' }}>{label}</span>
      {badgeDone ? (
        withHoverTip(
          doneLabel,
          <span
          className="flex-shrink-0 ml-auto"
          aria-label={doneLabel}
          style={{ color: 'var(--color-success)', display: 'flex', alignItems: 'center' }}
        >
          <CheckCircle2 size={12} />
        </span>,
        )
      ) : badge ? (
        <span
          className="text-[0.7rem] flex-shrink-0 ml-auto"
          style={{ color: badgeColor || 'var(--color-text-muted)' }}
        >
          {badge}
        </span>
      ) : null}
    </div>
  )
  return withHoverTip(desc, row)
}
