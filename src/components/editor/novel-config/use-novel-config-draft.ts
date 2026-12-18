import { useCallback } from 'react'
import { useProjectStore } from '../../../stores/project-store'
import type { NovelConfig, ProjectData } from '../../../shared/ipc-channels'
import {
  captureProjectSession,
  isProjectSessionPath,
} from '../../project-session-gate'
import { buildNovelConfigFieldPatch } from './novel-config-model'

export interface NovelConfigDraft {
  update: <K extends keyof NovelConfig>(key: K, value: NovelConfig[K]) => void
}

/**
 * 草稿状态适配：每次字段编辑都冻结当前项目会话后写入 store，
 * 并由调用方传入的 scheduleAutoSave 触发防抖持久化。
 */
export function useNovelConfigDraft(
  projectKey: string,
  currentProject: ProjectData | null,
  config: NovelConfig | null,
  scheduleAutoSave: () => void,
): NovelConfigDraft {
  const updateNovelConfig = useProjectStore(s => s.updateNovelConfig)

  const update = useCallback(<K extends keyof NovelConfig>(key: K, value: NovelConfig[K]) => {
    if (!config) return
    const projectSession = captureProjectSession(currentProject)
    if (!projectSession || !isProjectSessionPath(projectSession, projectKey)) return
    updateNovelConfig(buildNovelConfigFieldPatch(key, value), projectSession)
    scheduleAutoSave()
  }, [config, currentProject, projectKey, scheduleAutoSave, updateNovelConfig])

  return { update }
}
