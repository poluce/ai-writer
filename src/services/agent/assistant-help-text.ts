import { skillRegistry } from './skill-registry'
import { getAllMentionTargets, getAllSlashCommands } from './intent-router'
import type { Locale } from '../../i18n/types'

export function generateHelpText(locale: Locale): string {
  const text = (zhCN: string, enUS: string) => locale === 'en-US' ? enUS : zhCN
  const skillCount = skillRegistry.listAll().length
  const commands = getAllSlashCommands(locale)
  const lines: string[] = [
    text('## AI Writer AI 助手 — 帮助', '## AI Writer Assistant — Help'),
    '',
    text('### 可用命令', '### Available commands'),
    ...commands
      .filter(command => command.source === 'builtin_command')
      .map(command => `- \`/${command.name}\` — ${command.description}`),
    '',
    text('### @ 提及', '### @ mentions'),
    text(
      '输入 `@` 可提示助手用工具读取项目上下文：故事架构、角色卡、蓝图、知识库等。提及不会预先塞进消息。',
      `Type \`@\` to hint that the assistant should use tools for project context: ${getAllMentionTargets(locale).map(target => target.displayName).join(', ')}. Mentions are not prefetched into the message.`,
    ),
    '',
    text('### 可用工具', '### Available tools'),
    text(
      `读写与工作流工具在主进程执行。当前已加载 **${skillCount}** 个 Skill。`,
      `Read, write, and workflow tools run in the main process. Currently loaded: **${skillCount}** skills.`,
    ),
    '',
    text('### Skill 命令', '### Skill commands'),
  ]
  for (const command of commands.filter(command => command.source === 'skill')) {
    lines.push(`- \`/${command.name}\` — ${command.description}`)
  }
  lines.push('', text('有任何创作问题，直接问我即可！', 'Ask me whenever you need help with your story.'))
  return lines.join('\n')
}
