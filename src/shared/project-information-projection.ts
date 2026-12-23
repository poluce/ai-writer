import { projectPathKey } from './project-session-context'
import { resolveWritingLanguage, type WritingLanguage } from './writing-language'

const PROJECTION_FILE_NAMES = ['项目信息.md', 'Project Information.md'] as const

/** 项目信息只读投影文件名，按项目写作语言固定。 */
export function projectInformationProjectionFileName(language: unknown): string {
  return resolveWritingLanguage(language) === 'en-US'
    ? 'Project Information.md'
    : '项目信息.md'
}

function projectionPathKey(projectRoot: string, fileName: string): string | null {
  const separator = projectRoot.includes('\\') ? '\\' : '/'
  return projectPathKey(`${projectRoot.replace(/[\\/]+$/, '')}${separator}${fileName}`)
}

/** 判断路径是否为项目根目录下的项目信息只读投影。 */
export function isProjectInformationProjectionPath(
  projectRoot: string,
  filePath: string,
): boolean {
  const fileKey = projectPathKey(filePath)
  if (!fileKey) return false
  return PROJECTION_FILE_NAMES.some((fileName) => projectionPathKey(projectRoot, fileName) === fileKey)
}

export function isProjectInformationProjectionFileName(fileName: string): boolean {
  return (PROJECTION_FILE_NAMES as readonly string[]).includes(fileName)
}

const LEGACY_PROJECTION_NOTES = [
  '这是只读投影，供打开查看。修改请到《作品设定》。不要直接改这个文件。',
  'This is a read-only projection for viewing. Edit these facts in Novel Settings. Do not modify this file directly.',
]

/** 旧投影文件开头若还留着说明文字，显示时去掉，只保留项目信息正文。 */
export function stripProjectInformationProjectionNote(content: string): string {
  const trimmed = content.replace(/^\uFEFF/, '')
  for (const note of LEGACY_PROJECTION_NOTES) {
    if (trimmed.startsWith(note)) {
      return trimmed.slice(note.length).replace(/^\s+/, '')
    }
  }
  return content
}

export type { WritingLanguage }
