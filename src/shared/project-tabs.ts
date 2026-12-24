import type { RecentProjectEntry } from './recent-projects'
import { projectPathKey } from './project-session-context'

function tabKey(projectPath: string): string {
  return projectPathKey(projectPath) ?? projectPath
}

/**
 * 标题栏项目标签的稳定顺序。
 *
 * 已出现的标签保持原位；新打开的当前项目追加到末尾。
 * 关掉的标签不会因为还在最近列表里就自动回到标题栏。
 * 当前项目即使还没写进最近列表，也要出现在标签条上。
 */
export function mergeProjectTabs(
  previousTabs: readonly RecentProjectEntry[],
  recentProjects: readonly RecentProjectEntry[],
  currentProject: { name: string; path: string } | null,
): RecentProjectEntry[] {
  const latestByKey = new Map<string, RecentProjectEntry>()
  for (const project of recentProjects) {
    const key = tabKey(project.path)
    if (!latestByKey.has(key)) latestByKey.set(key, project)
  }
  if (currentProject) {
    const key = tabKey(currentProject.path)
    const existing = latestByKey.get(key)
    latestByKey.set(key, existing
      ? { ...existing, name: currentProject.name, path: currentProject.path }
      : {
          name: currentProject.name,
          path: currentProject.path,
          updatedAt: '',
        })
  }

  const next: RecentProjectEntry[] = []
  const seen = new Set<string>()
  const push = (projectPath: string) => {
    const key = tabKey(projectPath)
    if (seen.has(key)) return
    const latest = latestByKey.get(key)
    if (!latest) return
    seen.add(key)
    next.push(latest)
  }

  for (const tab of previousTabs) push(tab.path)
  if (currentProject) push(currentProject.path)
  return next
}

/** 打开成功后把这本书放到最近列表最前，并保留已有写作快照。 */
export function upsertRecentProject(
  recentProjects: readonly RecentProjectEntry[],
  project: { name: string; path: string; updatedAt: string },
): RecentProjectEntry[] {
  const key = tabKey(project.path)
  const existing = recentProjects.find(item => tabKey(item.path) === key)
  return [
    {
      ...(existing ?? {}),
      name: project.name,
      path: project.path,
      updatedAt: project.updatedAt,
    },
    ...recentProjects.filter(item => tabKey(item.path) !== key),
  ].slice(0, 20)
}
