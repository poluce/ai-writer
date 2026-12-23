import { projectRulesFileName } from './project-agents-file'
import { isProjectInformationProjectionFileName } from './project-information-projection'
import { projectPathKey } from './project-session-context'

/** 本项目助手更新监听设置。默认打开项目信息，并附带界面状态。 */
export interface ProjectUpdateWatchSettings {
  projectInformation: boolean
  architecture: boolean
  blueprint: boolean
  characters: boolean
  narrativeThreads: boolean
  /** 是否把本轮界面快照发给助手。缺省为 true，保持既有行为。 */
  interfaceState: boolean
  files: string[]
}

export const DEFAULT_PROJECT_UPDATE_WATCH_SETTINGS: ProjectUpdateWatchSettings = {
  projectInformation: true,
  architecture: false,
  blueprint: false,
  characters: false,
  narrativeThreads: false,
  interfaceState: true,
  files: [projectRulesFileName('zh-CN')],
}

export function normalizeProjectUpdateWatchSettings(
  value: unknown,
): ProjectUpdateWatchSettings {
  const source = value && typeof value === 'object'
    ? value as Partial<ProjectUpdateWatchSettings>
    : {}
  const files = Array.isArray(source.files)
    ? source.files.filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
    : []
  return {
    projectInformation: source.projectInformation !== false,
    architecture: source.architecture === true,
    blueprint: source.blueprint === true,
    characters: source.characters === true,
    narrativeThreads: source.narrativeThreads === true,
    interfaceState: source.interfaceState !== false,
    files: [...new Set(files.map(item => item.trim()))],
  }
}

/** 把文件树路径收成项目相对路径；无法归属当前项目时返回 null。 */
export function projectRelativeWatchPath(projectRoot: string, targetPath: string): string | null {
  const trimmed = targetPath.trim()
  if (!trimmed) return null
  const rootKey = projectPathKey(projectRoot)
  const targetKey = projectPathKey(trimmed)
  if (!rootKey || !targetKey || targetKey === rootKey) return null

  const prefix = rootKey.endsWith('\\') ? rootKey : `${rootKey}\\`
  if (targetKey.startsWith(prefix)) {
    const normalizedRoot = projectRoot.replace(/\//g, '\\').replace(/\\+$/, '')
    const normalizedTarget = trimmed.replace(/\//g, '\\')
    if (normalizedTarget.toLocaleLowerCase('en-US').startsWith(`${normalizedRoot.toLocaleLowerCase('en-US')}\\`)) {
      return normalizedTarget.slice(normalizedRoot.length + 1)
    }
    return targetKey.slice(prefix.length)
  }

  if (!/^[A-Za-z]:[\\/]/.test(trimmed) && !trimmed.startsWith('\\\\') && !trimmed.startsWith('/')) {
    return trimmed.replace(/\//g, '\\')
  }
  return null
}

export function isExcludedWatchPath(relativePath: string): boolean {
  const segments = relativePath.split(/[\\/]+/).filter(Boolean)
  if (segments.length === 0) return true
  if (segments.some(segment => segment.startsWith('.'))) return true
  return isProjectInformationProjectionFileName(segments[segments.length - 1] ?? '')
}
