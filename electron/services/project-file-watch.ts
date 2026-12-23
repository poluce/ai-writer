import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

import {
  isProjectInformationProjectionPath,
} from '../../src/shared/project-information-projection'
import { isExcludedWatchPath } from '../../src/shared/project-update-watch'
import { getActiveProjectPath } from '../database-lifecycle'
import {
  fileResourceKey,
  normalizeLedgerRelativePath,
  UpdateLedgerRepository,
} from '../repositories/update-ledger-repository'

export interface WatchedPathFingerprint {
  relativePath: string
  exists: boolean
  fingerprint: string
}

export function projectionMutationRejectedReason(language: 'zh-CN' | 'en-US' = 'zh-CN'): string {
  return language === 'en-US'
    ? 'Project Information.md / 项目信息.md is a read-only projection of project facts. Edit those facts in Novel Settings; this file cannot be written, renamed, deleted, or overwritten by import.'
    : '项目信息.md / Project Information.md 是项目事实的只读投影。请到《作品设定》修改这些事实；不能改写、重命名、删除或通过导入覆盖该文件。'
}

export function assertNotProjectInformationProjection(
  projectRoot: string,
  filePath: string,
  language: 'zh-CN' | 'en-US' = 'zh-CN',
): void {
  if (isProjectInformationProjectionPath(projectRoot, filePath)) {
    throw new Error(projectionMutationRejectedReason(language))
  }
}

export function relativePathFromProject(projectRoot: string, filePath: string): string | null {
  const root = path.resolve(projectRoot)
  const target = path.resolve(filePath)
  const relative = path.relative(root, target)
  if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) return null
  return normalizeLedgerRelativePath(relative)
}

function pathExists(absolutePath: string): boolean {
  try {
    fs.lstatSync(absolutePath)
    return true
  } catch {
    return false
  }
}

function hashBuffer(value: Buffer | string): string {
  return createHash('sha256').update(value).digest('hex')
}

function fingerprintPath(absolutePath: string): { exists: boolean; fingerprint: string } {
  if (!pathExists(absolutePath)) return { exists: false, fingerprint: 'missing' }
  const stat = fs.lstatSync(absolutePath)
  if (stat.isDirectory()) {
    const entries: string[] = []
    const walk = (dir: string, prefix: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (entry.name.startsWith('.')) continue
        const childPrefix = prefix ? `${prefix}/${entry.name}` : entry.name
        const childAbs = path.join(dir, entry.name)
        if (entry.isDirectory()) {
          entries.push(`dir:${childPrefix}`)
          walk(childAbs, childPrefix)
        } else if (entry.isFile()) {
          entries.push(`file:${childPrefix}:${hashBuffer(fs.readFileSync(childAbs))}`)
        }
      }
    }
    walk(absolutePath, '')
    entries.sort()
    return { exists: true, fingerprint: hashBuffer(entries.join('\n')) }
  }
  if (stat.isFile()) {
    return { exists: true, fingerprint: hashBuffer(fs.readFileSync(absolutePath)) }
  }
  return { exists: true, fingerprint: `other:${stat.mtimeMs}` }
}

export function captureWatchedPathFingerprints(
  projectRoot = getActiveProjectPath(),
): WatchedPathFingerprint[] {
  if (!projectRoot) return []
  try {
    const watched = UpdateLedgerRepository.watchedRelativePaths()
    return watched.map((relativePath) => {
      const absolutePath = path.join(projectRoot, ...relativePath.split('/'))
      const captured = fingerprintPath(absolutePath)
      return { relativePath, ...captured }
    })
  } catch {
    return []
  }
}

function watchedTargetsForChange(relativePath: string): string[] {
  const settings = UpdateLedgerRepository.getWatchSettings()
  const normalized = normalizeLedgerRelativePath(relativePath)
  const hits = new Set<string>()
  for (const watched of settings.files) {
    const watchPath = normalizeLedgerRelativePath(watched)
    if (!watchPath) continue
    if (normalized === watchPath || normalized.startsWith(`${watchPath}/`)) {
      hits.add(watchPath)
    }
  }
  return [...hits]
}

export function recordWatchedFileChange(
  filePath: string,
  options: { deleted?: boolean; projectRoot?: string | null } = {},
): void {
  const projectRoot = options.projectRoot ?? getActiveProjectPath()
  if (!projectRoot) return
  if (isProjectInformationProjectionPath(projectRoot, filePath)) return
  const relative = relativePathFromProject(projectRoot, filePath)
    ?? normalizeLedgerRelativePath(filePath)
  if (!relative || isExcludedWatchPath(relative)) return
  try {
    for (const watched of watchedTargetsForChange(relative)) {
      UpdateLedgerRepository.recordFileChange(watched, { deleted: options.deleted === true && watched === relative })
    }
  } catch (error) {
    console.warn('[Vela] 记录监听文件修订失败', error)
  }
}

export function recordWatchedRename(fromPath: string, toPath: string, projectRoot = getActiveProjectPath()): void {
  if (!projectRoot) return
  recordWatchedFileChange(fromPath, { deleted: true, projectRoot })
  recordWatchedFileChange(toPath, { projectRoot })
}

export function compareWatchedPathFingerprints(
  before: readonly WatchedPathFingerprint[],
  projectRoot = getActiveProjectPath(),
): void {
  if (!projectRoot) return
  const after = captureWatchedPathFingerprints(projectRoot)
  const afterByPath = new Map(after.map(item => [item.relativePath, item]))
  for (const previous of before) {
    const current = afterByPath.get(previous.relativePath)
    if (!current) continue
    if (previous.exists === current.exists && previous.fingerprint === current.fingerprint) continue
    const absolutePath = path.join(projectRoot, ...previous.relativePath.split('/'))
    recordWatchedFileChange(absolutePath, {
      deleted: previous.exists && !current.exists,
      projectRoot,
    })
  }
}

export function projectionFileWasMutated(
  projectRoot: string,
  beforeContent: string | null,
): boolean {
  for (const fileName of ['项目信息.md', 'Project Information.md']) {
    const absolutePath = path.join(projectRoot, fileName)
    const exists = pathExists(absolutePath)
    if (beforeContent === null && exists) return true
    if (beforeContent !== null && !exists) return true
    if (beforeContent !== null && exists) {
      const current = fs.readFileSync(absolutePath, 'utf8')
      if (current !== beforeContent) return true
    }
  }
  return false
}

export function readProjectionSnapshot(projectRoot: string): { fileName: string; content: string } | null {
  for (const fileName of ['项目信息.md', 'Project Information.md']) {
    const absolutePath = path.join(projectRoot, fileName)
    if (!pathExists(absolutePath)) continue
    return { fileName, content: fs.readFileSync(absolutePath, 'utf8') }
  }
  return null
}

export function restoreProjectionSnapshot(
  projectRoot: string,
  snapshot: { fileName: string; content: string } | null,
): void {
  for (const fileName of ['项目信息.md', 'Project Information.md']) {
    const absolutePath = path.join(projectRoot, fileName)
    if (snapshot && snapshot.fileName === fileName) {
      fs.writeFileSync(absolutePath, snapshot.content, 'utf8')
      continue
    }
    if (pathExists(absolutePath) && (!snapshot || snapshot.fileName !== fileName)) {
      fs.unlinkSync(absolutePath)
    }
  }
}

export { fileResourceKey }
