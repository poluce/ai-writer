import path from 'node:path'

import {
  allProjectCompactFileNames,
  projectCompactFileName,
} from '../../src/shared/project-compact-file'
import { resolveWritingLanguage } from '../../src/shared/writing-language'
import { getActiveProjectPath } from '../database-lifecycle'
import { ensureNamedProjectFile, readNamedProjectFile } from './project-root-named-file'

export function projectCompactFilePath(projectRoot: string, language?: unknown): string {
  return path.join(projectRoot, projectCompactFileName(language))
}

/** 项目根没有压缩设定时创建空文件；已有旧名文件则迁到当前写作语言的文件名。 */
export function ensureProjectCompactFile(
  projectRoot = getActiveProjectPath(),
  language?: unknown,
): boolean {
  if (!projectRoot) return false
  return ensureNamedProjectFile(
    projectRoot,
    projectCompactFileName(resolveWritingLanguage(language)),
    allProjectCompactFileNames(),
  )
}

/** 读取压缩设定。文件不存在或读失败时返回空字符串。 */
export function readProjectCompactFile(projectRoot?: string | null, language?: unknown): string {
  if (!projectRoot) return ''
  return readNamedProjectFile(
    projectRoot,
    projectCompactFileName(resolveWritingLanguage(language)),
    allProjectCompactFileNames(),
  )
}
