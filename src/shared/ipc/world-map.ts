/**
 * world-map 领域 IPC 频道/类型契约。
 *
 * 由 src/shared/ipc-channels.ts 聚合导出，保持 channel 名、参数与返回值类型不变。
 */
import type { WorldMapData, WorldMapLoadResult, WorldMapSaveResult } from '../world-map'

export interface WorldMapChannels {
  'world-map:load': {
    args: [expectedProjectPath: string]
    return: WorldMapLoadResult
  }
  'world-map:save': {
    args: [expectedProjectPath: string, data: WorldMapData]
    return: WorldMapSaveResult
  }
}
