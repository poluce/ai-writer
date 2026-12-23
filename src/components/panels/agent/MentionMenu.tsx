/**
 * MentionMenu — @ 提及选择菜单
 *
 * 用户输入 @ 时弹出的上下文资源选择面板。
 */
import {
  BookOpen,
  ClipboardCheck,
  FileStack,
  FileText,
  Map,
  Users,
  type LucideIcon,
} from 'lucide-react'
import { searchMentionTargets, type MentionTarget } from '../../../services/agent/intent-router'
import { useI18n } from '../../i18n/use-i18n'
import ComposerSuggestMenu from './ComposerSuggestMenu'

const mentionTargetIcons = {
  architecture: Map,
  character: Users,
  blueprint: ClipboardCheck,
  knowledge: BookOpen,
  chapter: FileStack,
  file: FileText,
} satisfies Record<MentionTarget['type'], LucideIcon>

interface Props {
  /** 搜索关键词（@ 后面的文字） */
  query: string
  /** 选择提及目标的回调 */
  onSelect: (target: MentionTarget) => void
  /** 关闭菜单 */
  onClose: () => void
  /** 菜单位置 */
  position?: { bottom: number; left: number }
}

export default function MentionMenu({ query, onSelect, onClose, position }: Props) {
  const { locale } = useI18n()
  const { text } = useI18n()
  const results = searchMentionTargets(query, locale)

  return (
    <ComposerSuggestMenu
      query={query}
      results={results}
      getKey={target => target.value}
      header={text('引用上下文', 'Reference context')}
      width={240}
      maxHeight={260}
      onSelect={onSelect}
      onClose={onClose}
      position={position}
      renderItem={(target) => {
        const TargetIcon = mentionTargetIcons[target.type]
        return (
          <>
            <span className="flex-shrink-0" style={{ color: 'var(--color-text-muted)' }} aria-hidden="true">
              <TargetIcon size={14} strokeWidth={1.8} />
            </span>
            <span className="font-medium">{target.displayName}</span>
          </>
        )
      }}
    />
  )
}
