import { readProjectAgentsFile } from '../services/project-agents-file'
import { buildProjectAgentsFileBlock } from './agent-system-prompt'
import type { WritingLanguage } from '../../src/shared/writing-language'

export interface AgentsFilePromptState {
  text: string
  latestCompactionId: string | null
}

/** 取会话里最新一条已写入的压缩记录编号；还没有压缩时返回 null。 */
export function latestCompactionEntryId(
  entries: readonly { id: unknown; kind: string }[],
): string | null {
  for (let index = entries.length - 1; index >= 0; index -= 1) {
    const entry = entries[index]
    if (entry?.kind === 'pi.compaction') return String(entry.id)
  }
  return null
}

/**
 * 会话刚加载，或出现更新的压缩记录时重新读取规则文档；
 * 同一次会话加载期间，压缩记录编号没变就沿用内存里的快照。
 */
export function resolveAgentsFilePromptState(input: {
  stored: AgentsFilePromptState | null
  latestCompactionId: string | null
  projectPath?: string | null
  language?: WritingLanguage
}): { state: AgentsFilePromptState; reloaded: boolean } {
  if (input.stored && input.stored.latestCompactionId === input.latestCompactionId) {
    return { state: input.stored, reloaded: false }
  }
  return {
    state: {
      text: readProjectAgentsFile(input.projectPath, input.language),
      latestCompactionId: input.latestCompactionId,
    },
    reloaded: true,
  }
}

export function appendAgentsFilePrompt(
  basePrompt: string,
  agentsFileText: string,
  language: WritingLanguage,
): string {
  const block = buildProjectAgentsFileBlock(agentsFileText, language)
  if (!block) return basePrompt
  const factsMarker = language === 'en-US'
    ? 'Project facts come from read_project_information.'
    : '项目事实以 read_project_information 为准。'
  const index = basePrompt.lastIndexOf(factsMarker)
  if (index < 0) return `${basePrompt.trim()}\n\n${block}`
  const before = basePrompt.slice(0, index).trimEnd()
  const after = basePrompt.slice(index).trim()
  return [before, block, after].filter(part => part.length > 0).join('\n\n')
}
