import fs from 'node:fs'
import path from 'node:path'

import { projectInformationProjectionFileName } from '../../src/shared/project-information-projection'
import { resolveWritingLanguage } from '../../src/shared/writing-language'
import { getActiveProjectPath } from '../database-lifecycle'
import { ProjectCoreRepository } from '../repositories/project-core-repository'
import {
  PROJECT_INFORMATION_RESOURCE,
  UpdateLedgerRepository,
} from '../repositories/update-ledger-repository'
import { formatProjectInformationProjection } from './project-information-text'

const OTHER_PROJECTION_NAMES = ['项目信息.md', 'Project Information.md'] as const

let lastSyncError: string | null = null

export function lastProjectInformationProjectionError(): string | null {
  return lastSyncError
}

/** 从权威项目核心事实重写根目录只读投影。磁盘失败时保留数据库事实。 */
export function publishProjectInformationProjection(projectRoot = getActiveProjectPath()): boolean {
  if (!projectRoot) {
    lastSyncError = '项目路径未打开，无法同步项目信息投影'
    return false
  }
  try {
    UpdateLedgerRepository.ensureInitialized()
    const core = ProjectCoreRepository.get()
    if (!core) {
      lastSyncError = '项目核心记录不存在，无法同步项目信息投影'
      return false
    }
    const language = resolveWritingLanguage(core.writingLanguage)
    const revision = UpdateLedgerRepository.getRevision(PROJECT_INFORMATION_RESOURCE).revision
    const fileName = projectInformationProjectionFileName(language)
    const target = path.join(projectRoot, fileName)
    const content = formatProjectInformationProjection(core, language, revision)
    fs.writeFileSync(target, content, 'utf8')
    for (const other of OTHER_PROJECTION_NAMES) {
      if (other === fileName) continue
      const stale = path.join(projectRoot, other)
      if (fs.existsSync(stale)) fs.unlinkSync(stale)
    }
    lastSyncError = null
    return true
  } catch (error) {
    lastSyncError = error instanceof Error ? error.message : String(error)
    console.warn('[Vela] 项目信息投影写入失败，数据库事实保持不变，下次打开或更新时重试', error)
    return false
  }
}
