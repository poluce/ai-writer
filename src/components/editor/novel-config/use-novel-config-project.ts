import { useProjectStore } from '../../../stores/project-store'
import type { NovelConfig, ProjectData } from '../../../shared/ipc-channels'

export interface NovelConfigProjectState {
  currentProject: ProjectData | null
  projectMatches: boolean
  config: NovelConfig | null
}

/**
 * 数据加载适配：只暴露当前 path 对应的项目配置，
 * 标签属于其他项目时 config 为 null，由界面呈现切换提示。
 */
export function useNovelConfigProject(projectKey: string): NovelConfigProjectState {
  const currentProject = useProjectStore(s => s.currentProject)
  const projectMatches = currentProject?.path === projectKey
  return {
    currentProject,
    projectMatches,
    config: projectMatches ? currentProject.novelConfig : null,
  }
}
