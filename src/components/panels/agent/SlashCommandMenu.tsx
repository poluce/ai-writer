/**
 * SlashCommandMenu — / 命令选择菜单
 *
 * 用户输入 / 时弹出的命令搜索和选择面板。
 */
import { Sparkles, Zap } from 'lucide-react'
import { searchSlashCommands, type SlashCommand } from '../../../services/agent/intent-router'
import { useI18n } from '../../i18n/use-i18n'
import ComposerSuggestMenu from './ComposerSuggestMenu'

interface Props {
  /** 搜索关键词（/ 后面的文字） */
  query: string
  /** 选择命令的回调 */
  onSelect: (command: SlashCommand) => void
  /** 关闭菜单 */
  onClose: () => void
  /** 菜单位置 */
  position?: { bottom: number; left: number }
}

export default function SlashCommandMenu({ query, onSelect, onClose, position }: Props) {
  const { locale } = useI18n()
  const { text } = useI18n()
  const results = searchSlashCommands(query, locale)

  return (
    <ComposerSuggestMenu
      query={query}
      results={results}
      getKey={command => command.name}
      header={text('命令', 'Commands')}
      width={280}
      maxHeight={300}
      onSelect={onSelect}
      onClose={onClose}
      position={position}
      renderItem={(command) => (
        <>
          <span style={{ color: 'var(--color-accent)' }}>
            {command.source === 'skill' ? <Sparkles size={13} /> : <Zap size={13} />}
          </span>
          <div className="flex-1 min-w-0">
            <div className="font-medium">/{command.name}</div>
            <div
              className="text-[0.68rem] truncate"
              style={{ color: 'var(--color-text-muted)' }}
            >
              {command.description}
            </div>
          </div>
          {command.source === 'skill' && (
            <span
              className="text-[0.6rem] px-1.5 py-0.5 rounded-full flex-shrink-0"
              style={{
                backgroundColor: 'color-mix(in srgb, var(--color-success) 12%, transparent)',
                color: 'var(--color-success-text)',
              }}
            >
              Skill
            </span>
          )}
        </>
      )}
    />
  )
}
