import { projectPathKey } from './project-session-context'
import { resolveWritingLanguage, type WritingLanguage } from './writing-language'

/** 旧项目根目录下的助手规范文件名，打开时迁到当前写作语言的规则文档。 */
export const LEGACY_PROJECT_RULES_FILE_NAME = 'Agents.md'

const RULES_FILE_NAMES = ['规则文档.md', 'Rules Document.md'] as const

/** 项目根目录下用户可改写的规则文档文件名，按项目写作语言固定。 */
export function projectRulesFileName(language: unknown): string {
  return resolveWritingLanguage(language) === 'en-US'
    ? 'Rules Document.md'
    : '规则文档.md'
}

export function allProjectRulesFileNames(): readonly string[] {
  return [...RULES_FILE_NAMES, LEGACY_PROJECT_RULES_FILE_NAME]
}

export function isProjectAgentsFileName(fileName: string): boolean {
  return (allProjectRulesFileNames() as readonly string[]).includes(fileName)
}

function rulesPathKey(projectRoot: string, fileName: string): string | null {
  const separator = projectRoot.includes('\\') ? '\\' : '/'
  return projectPathKey(`${projectRoot.replace(/[\\/]+$/, '')}${separator}${fileName}`)
}

/** 判断路径是否为项目根目录下的规则文档，含旧名 Agents.md。 */
export function isProjectAgentsFilePath(projectRoot: string, filePath: string): boolean {
  const fileKey = projectPathKey(filePath)
  if (!fileKey) return false
  return allProjectRulesFileNames().some((fileName) => rulesPathKey(projectRoot, fileName) === fileKey)
}

export type { WritingLanguage }
