import path from 'node:path'

import {
  allProjectRulesFileNames,
  projectRulesFileName,
} from '../../src/shared/project-agents-file'
import { resolveWritingLanguage } from '../../src/shared/writing-language'
import { getActiveProjectPath } from '../database-lifecycle'
import { ensureNamedProjectFile, readNamedProjectFile } from './project-root-named-file'

export function projectAgentsFilePath(projectRoot: string, language?: unknown): string {
  return path.join(projectRoot, projectRulesFileName(language))
}

/** 项目根没有规则文档时创建空文件；已有旧名文件则迁到当前写作语言的文件名。 */
export function ensureProjectAgentsFile(
  projectRoot = getActiveProjectPath(),
  language?: unknown,
): boolean {
  if (!projectRoot) return false
  return ensureNamedProjectFile(
    projectRoot,
    projectRulesFileName(resolveWritingLanguage(language)),
    allProjectRulesFileNames(),
  )
}

/** 读取规则文档正文。文件不存在或读失败时返回空字符串。 */
export function readProjectAgentsFile(projectRoot?: string | null, language?: unknown): string {
  if (!projectRoot) return ''
  return readNamedProjectFile(
    projectRoot,
    projectRulesFileName(resolveWritingLanguage(language)),
    allProjectRulesFileNames(),
  )
}
