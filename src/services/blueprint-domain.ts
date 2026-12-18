import type { BlueprintData } from '../shared/blueprint'
import type { ProjectSessionContext } from '../shared/ipc-channels'
import { dbBlueprintGetAllWithSession, dbBlueprintUpsertManyWithSession, dbBlueprintUpsertWithSession } from './clients/blueprint-client'

export type ChapterBlueprint = BlueprintData

export async function loadDirectoryBlueprints(
  expectedProjectPath: string,
  projectSession: ProjectSessionContext,
): Promise<ChapterBlueprint[]> {
  const blueprints = await dbBlueprintGetAllWithSession(projectSession, expectedProjectPath)
  return blueprints.sort((a, b) => a.chapterNumber - b.chapterNumber)
}

function assertIpcSuccess(result: { success: boolean; error?: string }, action: string): void {
  if (!result.success) {
    throw new Error(result.error || `${action}失败`)
  }
}

export async function saveChapterBlueprint(
  blueprint: ChapterBlueprint,
  expectedProjectPath: string,
  projectSession: ProjectSessionContext,
): Promise<void> {
  const result = await dbBlueprintUpsertWithSession(projectSession, blueprint, expectedProjectPath)
  assertIpcSuccess(result, '保存章节蓝图')
}

export async function saveAllBlueprints(
  blueprints: ChapterBlueprint[],
  expectedProjectPath: string,
  projectSession: ProjectSessionContext,
): Promise<void> {
  const result = await dbBlueprintUpsertManyWithSession(projectSession, blueprints, expectedProjectPath)
  assertIpcSuccess(result, '保存章节蓝图')
}
