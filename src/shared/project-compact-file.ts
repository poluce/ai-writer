import { projectPathKey } from './project-session-context'
import { resolveWritingLanguage } from './writing-language'

/** 旧项目根目录下的压缩提示词文件名，打开时迁到当前写作语言的压缩设定。 */
export const LEGACY_PROJECT_COMPACT_FILE_NAME = 'compact.md'

const COMPACT_FILE_NAMES = ['压缩设定.md', 'Compaction Settings.md'] as const

/** 项目根目录下用户可改写的压缩设定文件名，按项目写作语言固定。 */
export function projectCompactFileName(language: unknown): string {
  return resolveWritingLanguage(language) === 'en-US'
    ? 'Compaction Settings.md'
    : '压缩设定.md'
}

export function allProjectCompactFileNames(): readonly string[] {
  return [...COMPACT_FILE_NAMES, LEGACY_PROJECT_COMPACT_FILE_NAME]
}

export function isProjectCompactFileName(fileName: string): boolean {
  return (allProjectCompactFileNames() as readonly string[]).includes(fileName)
}

function compactPathKey(projectRoot: string, fileName: string): string | null {
  const separator = projectRoot.includes('\\') ? '\\' : '/'
  return projectPathKey(`${projectRoot.replace(/[\\/]+$/, '')}${separator}${fileName}`)
}

/** 判断路径是否为项目根目录下的压缩设定，含旧名 compact.md。 */
export function isProjectCompactFilePath(projectRoot: string, filePath: string): boolean {
  const fileKey = projectPathKey(filePath)
  if (!fileKey) return false
  return allProjectCompactFileNames().some((fileName) => compactPathKey(projectRoot, fileName) === fileKey)
}
