/**
 * 世界地图读写 — 渲染层只经项目会话访问 `.vela/world-map.json`。
 */

import type { ProjectSessionContext } from '../shared/ipc-channels'
import type {
  WorldMapData,
  WorldMapLoadResult,
  WorldMapSaveResult,
} from '../shared/world-map'
import { worldMapLoadWithSession, worldMapSaveWithSession } from './clients/world-map-client'


export async function loadWorldMap(projectSession: ProjectSessionContext): Promise<WorldMapLoadResult> {
  return worldMapLoadWithSession(projectSession, projectSession.projectPath)
}

export async function saveWorldMap(
  projectSession: ProjectSessionContext,
  data: WorldMapData,
): Promise<WorldMapSaveResult> {
  return worldMapSaveWithSession(projectSession, projectSession.projectPath, data)
}
