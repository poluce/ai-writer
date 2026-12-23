/**
 * 结构化角色名单的公开 seam。
 *
 * 外部 interface 只有 read/commit。校验与规范化、确定性投影与哈希、合并与
 * 手工编辑策略、提交策略规划、快照读取及 SQLite 持久化原语分别位于
 * character-roster/ 下的单一职责模块；事务边界、幂等回执、revision 守卫、
 * 权威投影写入与回读校验仍在本入口的同一事务内原子完成。当前旧角色写入
 * 路径仍可兼容，后续 ticket 再统一收口。
 */
import { IdempotencyRepository, IDEMPOTENCY_SCOPES } from './idempotency-repository'
import { UpdateLedgerRepository } from './update-ledger-repository'
import type {
  CharacterRosterCommitReceipt,
  CharacterRosterCommitRequest,
  CharacterRosterSnapshot,
} from '../../src/shared/character-roster'
import { ensureCharacterRosterSchema } from './character-roster-schema'
import { planRosterCommit } from './character-roster/roster-commit-plan'
import { normalizeRosterCommitRequest, rosterRequestPayloadHash } from './character-roster/roster-normalization'
import {
  hashRosterText,
  renderCharacterRosterMarkdown,
  rosterFactHash,
} from './character-roster/roster-projection'
import {
  assertRosterReadBack,
  readRosterSnapshot,
  readRosterWritingLanguage,
} from './character-roster/roster-read'
import {
  assertCurrentFinalizedSource,
  hasFinalizedDraft,
  readRosterMeta,
  readStoredRosterEntries,
  replaceManualRosterCards,
  requireRosterDb,
  updateBlueprintReferencesForManualEdit,
  upsertRosterCards,
  writeReadyRosterMeta,
} from './character-roster/roster-storage'

export { renderCharacterRosterMarkdown }

export class CharacterRosterRepository {
  static read(): CharacterRosterSnapshot {
    const db = requireRosterDb()
    ensureCharacterRosterSchema(db)
    return readRosterSnapshot(db)
  }

  static commit(candidate: CharacterRosterCommitRequest): CharacterRosterCommitReceipt {
    const db = requireRosterDb()
    ensureCharacterRosterSchema(db)
    const request = normalizeRosterCommitRequest(candidate)
    const requestPayloadHash = rosterRequestPayloadHash(request)

    return db.transaction(() => {
      const existingOperation = IdempotencyRepository.find(
        IDEMPOTENCY_SCOPES.characterRoster,
        request.operationId,
      )
      if (existingOperation) {
        if (existingOperation.requestHash !== requestPayloadHash) {
          throw new Error('操作 ID 已被用于不同的角色名单，已拒绝覆盖')
        }
        // 幂等 replay 只是“该操作已被观察到”的无写入查询，不能把历史
        // committed_revision 冒充为当前事实。返回读取时的完整当前快照，保证
        // receipt.revision 始终与 receipt.snapshot.revision 一致，也不会暗示
        // 较早 payload 在后续提交后又重新生效。
        const snapshot = readRosterSnapshot(db)
        return {
          operationId: request.operationId,
          payloadHash: requestPayloadHash,
          revision: snapshot.revision,
          idempotent: true,
          snapshot,
        }
      }

      const meta = readRosterMeta(db)
      if (request.expectedRevision !== meta.revision) {
        throw new Error('角色名单 revision 已过期，已拒绝覆盖')
      }
      const existingEntries = readStoredRosterEntries()
      const currentSnapshot = readRosterSnapshot(db)
      const plan = planRosterCommit(request, meta, existingEntries, currentSnapshot.status, {
        assertCurrentFinalizedSource: source => assertCurrentFinalizedSource(db, source),
        hasFinalizedDraft: chapterNumber => hasFinalizedDraft(db, chapterNumber),
      })
      const writingLanguage = readRosterWritingLanguage()
      const projection = renderCharacterRosterMarkdown(plan.committedEntries, writingLanguage)
      const projectionHash = hashRosterText(projection)
      const factHash = rosterFactHash(plan.committedEntries)
      const nextRevision = meta.revision + 1

      // adoption 的唯一职责是以已有结构化卡片重建只读投影。它不能重写
      // cards 表，否则“采用已有卡片”会变成一次隐式数据迁移。
      if (plan.isManualEdit) {
        // 手工保存提交的是完整名单快照。同一事务内先清空再回填并更新蓝图
        // 引用；回滚时不会留下半个名单或过期引用。
        replaceManualRosterCards(db, plan.committedEntries)
        updateBlueprintReferencesForManualEdit(
          db,
          plan.renameByOriginal,
          new Set(plan.committedEntries.map(entry => entry.name)),
        )
      } else if (!plan.preserveCards) {
        upsertRosterCards(plan.committedEntries)
      }
      // 权威投影的唯一写入点留在公开 commit 事务内，保证 changes 守卫与
      // 回读校验不可被拆分模块绕过。
      const coreUpdate = db.prepare(`
        UPDATE project_core
        SET characters_arch = ?
        WHERE id = 'main'
      `).run(projection)
      if (coreUpdate.changes !== 1) throw new Error('项目主台账未初始化，已拒绝提交角色名单')

      writeReadyRosterMeta(db, nextRevision, projectionHash, factHash)
      IdempotencyRepository.put(
        IDEMPOTENCY_SCOPES.characterRoster,
        request.operationId,
        requestPayloadHash,
        { revision: nextRevision, projectionHash },
      )

      const snapshot = assertRosterReadBack(
        db,
        nextRevision,
        plan.committedEntries,
        projection,
        projectionHash,
        factHash,
      )
      UpdateLedgerRepository.recordCharactersChange()
      return {
        operationId: request.operationId,
        payloadHash: requestPayloadHash,
        revision: nextRevision,
        idempotent: false,
        snapshot,
      }
    })()
  }
}
