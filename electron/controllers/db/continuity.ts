/** 定稿连续性投影与一致性豁免领域 db:* 子注册器。 */
import { ConsistencyExemptionRepository } from '../../repositories/consistency-exemption-repository'
import { SummaryRepository } from '../../repositories/summary-repository'
import { assertCurrentProjectPath, type DatabaseHandlerRegistrar } from './shared'

export function registerContinuityDatabaseHandlers(register: DatabaseHandlerRegistrar): void {
  register('db:continuity-save-finalized', async (_event, request, expectedProjectPath: string) => {
    try {
      assertCurrentProjectPath(expectedProjectPath)
      SummaryRepository.saveFinalizedContinuity(request)
      return { success: true }
    } catch (err) {
      return { success: false, error: String(err) }
    }
  })

  register('db:continuity-save-character-state-candidates', async (_event, request, expectedProjectPath: string) => {
    try {
      assertCurrentProjectPath(expectedProjectPath)
      SummaryRepository.saveFinalizedCharacterStateCandidates(request)
      return { success: true }
    } catch (err) {
      return { success: false, error: String(err) }
    }
  })

  register('db:continuity-list-before', async (_event, chapterNumber: number, expectedProjectPath: string) => {
    assertCurrentProjectPath(expectedProjectPath)
    return SummaryRepository.listFinalizedContinuityBefore(chapterNumber)
  })

  register('db:continuity-read-source', async (_event, draftId: number, expectedProjectPath: string) => {
    assertCurrentProjectPath(expectedProjectPath)
    return SummaryRepository.readFinalizedSource(draftId)
  })

  register('db:consistency-exemption-list', async (_event, expectedProjectPath: string) => {
    assertCurrentProjectPath(expectedProjectPath)
    return ConsistencyExemptionRepository.list()
  })

  register('db:consistency-exemption-save', async (_event, stableFactKey: string, reason: string, expectedProjectPath: string) => {
    try {
      assertCurrentProjectPath(expectedProjectPath)
      ConsistencyExemptionRepository.save(stableFactKey, reason)
      return { success: true }
    } catch (error) {
      return { success: false, error: String(error) }
    }
  })

  register('db:consistency-exemption-revoke', async (_event, stableFactKey: string, expectedProjectPath: string) => {
    try {
      assertCurrentProjectPath(expectedProjectPath)
      ConsistencyExemptionRepository.revoke(stableFactKey)
      return { success: true }
    } catch (error) {
      return { success: false, error: String(error) }
    }
  })
}
