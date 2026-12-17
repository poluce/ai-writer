import type { ImportRunExecutionAuthority } from '../../src/shared/import-run'
import { assertExecutionAuthority } from './import-run-store'
import { prepare } from './import-run-parsing'
import {
  getRun,
  listResumable,
  listChapterBatch,
  deleteTerminalRun,
  listRecent,
} from './import-run-store'
import {
  getEffectReceipt,
  prepareEffectReceipt,
  commitEffectReceipt,
} from './import-run-effects'
import {
  startOrResume,
  renewExecution,
  requestCancel,
  cancelAtBoundary,
  completeBatch,
  advanceStage,
  fail,
  complete,
} from './import-run-execution'

export class ImportRunRepository {
  static assertExecutionAuthority(
    runId: string,
    authority: ImportRunExecutionAuthority,
    now = Date.now(),
  ): void {
    assertExecutionAuthority(runId, authority, now)
  }
  static prepare = prepare
  static get = getRun
  static deleteTerminal = deleteTerminalRun
  static listRecent = listRecent
  static listResumable = listResumable
  static listChapterBatch = listChapterBatch
  static getEffectReceipt = getEffectReceipt
  static prepareEffectReceipt = prepareEffectReceipt
  static commitEffectReceipt = commitEffectReceipt
  static startOrResume = startOrResume
  static renewExecution = renewExecution
  static requestCancel = requestCancel
  static cancelAtBoundary = cancelAtBoundary
  static completeBatch = completeBatch
  static advanceStage = advanceStage
  static fail = fail
  static complete = complete
}
