/** 章节蓝图领域 db:* 子注册器（蓝图 CRUD、范围提交与角色同步回执）。 */
import {
  BlueprintRepository,
  type BlueprintData,
  type BlueprintRangeCommitRequest,
} from '../../repositories/blueprint-repository'
import { assertCurrentProjectPath, type DatabaseHandlerRegistrar } from './shared'

export function registerBlueprintDatabaseHandlers(register: DatabaseHandlerRegistrar): void {
  register('db:blueprint-get-all', async (_event, expectedProjectPath: string) => {
    assertCurrentProjectPath(expectedProjectPath)
    return BlueprintRepository.getAll()
  })

  register('db:blueprint-get', async (_event, chapterNumber: number, expectedProjectPath: string) => {
    assertCurrentProjectPath(expectedProjectPath)
    return BlueprintRepository.getByChapter(chapterNumber)
  })

  register('db:blueprint-upsert', async (_event, data: BlueprintData, expectedProjectPath: string) => {
    try {
      assertCurrentProjectPath(expectedProjectPath)
      BlueprintRepository.upsert(data)
      return { success: true }
    } catch (err) {
      return { success: false, error: String(err) }
    }
  })

  register('db:blueprint-upsert-many', async (_event, items: BlueprintData[], expectedProjectPath: string) => {
    try {
      assertCurrentProjectPath(expectedProjectPath)
      BlueprintRepository.upsertMany(items)
      return { success: true }
    } catch (err) {
      return { success: false, error: String(err) }
    }
  })

  register('db:blueprint-commit-range', async (
    _event,
    request: BlueprintRangeCommitRequest,
    expectedProjectPath: string,
  ) => {
    try {
      assertCurrentProjectPath(expectedProjectPath)
      return { success: true, receipt: BlueprintRepository.commitRange(request) }
    } catch (err) {
      return { success: false, error: String(err) }
    }
  })

  register('db:blueprint-character-sync-list-pending', async (
    _event,
    expectedProjectPath: string,
  ) => {
    assertCurrentProjectPath(expectedProjectPath)
    return BlueprintRepository.listPendingCharacterSyncOperations()
  })

  register('db:blueprint-character-sync-get', async (
    _event,
    operationId: string,
    expectedProjectPath: string,
  ) => {
    assertCurrentProjectPath(expectedProjectPath)
    return BlueprintRepository.getCharacterSyncOperation(operationId)
  })

  register('db:blueprint-character-sync-complete', async (
    _event,
    operationId: string,
    expectedProjectPath: string,
  ) => {
    try {
      assertCurrentProjectPath(expectedProjectPath)
      return {
        success: true,
        operation: BlueprintRepository.completeCharacterSyncOperation(operationId),
      }
    } catch (err) {
      return { success: false, error: String(err) }
    }
  })

  register('db:blueprint-update-notes', async (_event, chapterNumber: number, notes: string, expectedProjectPath: string) => {
    try {
      assertCurrentProjectPath(expectedProjectPath)
      const updated = BlueprintRepository.updateNotes(chapterNumber, notes)
      return { success: true, updated }
    } catch (err) {
      return { success: false, error: String(err) }
    }
  })

  register('db:blueprint-delete', async (_event, chapterNumber: number, expectedProjectPath: string) => {
    try {
      assertCurrentProjectPath(expectedProjectPath)
      BlueprintRepository.delete(chapterNumber)
      return { success: true }
    } catch (err) {
      return { success: false, error: String(err) }
    }
  })

  register('db:blueprint-clear-all', async (_event, expectedProjectPath: string) => {
    try {
      assertCurrentProjectPath(expectedProjectPath)
      BlueprintRepository.clearAll()
      return { success: true }
    } catch (err) {
      return { success: false, error: String(err) }
    }
  })
}
