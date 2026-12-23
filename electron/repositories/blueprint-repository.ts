/**
 * BlueprintRepository — 章节蓝图 (blueprints 表)
 *
 * 取代旧的 chapter-repository.ts，管理章节的规划元数据。
 */
import { createHash } from 'node:crypto'

import { getProjectDb } from '../database'
import { UpdateLedgerRepository } from './update-ledger-repository'
import { CharacterRosterRepository } from './character-roster-repository'
import { IdempotencyRepository, IDEMPOTENCY_SCOPES } from './idempotency-repository'
import { ensureIdempotencySchema } from './idempotency-schema'
import type { IdempotencyRecord } from './idempotency-repository'
import { blueprintCharacterSyncFactError } from '../../src/shared/blueprint-character-sync-evidence'
import type { BlueprintData } from '../../src/shared/blueprint'
import type {
    BlueprintCharacterSyncCompletionReceipt,
    BlueprintCharacterSyncOperation,
    BlueprintRangeCommitMode,
    BlueprintRangeCommitReceipt,
    BlueprintRangeCommitRequest,
} from '../../src/shared/contracts/blueprint-commit'

export type {
    BlueprintCharacterSyncCompletionReceipt,
    BlueprintCharacterSyncOperation,
    BlueprintRangeCommitMode,
    BlueprintRangeCommitReceipt,
    BlueprintRangeCommitRequest,
}

/** 蓝图行类型（DB 蛇形命名） */
export interface BlueprintRow {
    chapter_number: number
    title: string
    role: string
    purpose: string
    key_events: string
    characters: string
    suspense_hook: string
    user_guidance: string
    notes: string
    notes_updated_at: string
    created_at: string
    updated_at: string
}

/** 前端使用的驼峰接口；定义在 shared，供渲染层与提案校验共用。 */
export type { BlueprintData } from '../../src/shared/blueprint'

interface StoredBlueprintCommitSyncState {
    operationId: string
    payloadHash: string
    createdAt: string
    updatedAt?: string
    completedAt?: string
    completionReceipt?: BlueprintCharacterSyncCompletionReceipt
}

interface StoredBlueprintCommitState {
    mode: BlueprintRangeCommitMode
    startChapter: number
    endChapter: number
    characterSyncInput: BlueprintData[]
    sync: StoredBlueprintCommitSyncState
}

interface BlueprintCharacterSyncOperationRow {
    operation_id: string
    blueprint_commit_operation_id: string
    blueprint_commit_payload_hash: string
    status: 'pending' | 'completed'
    start_chapter: number
    end_chapter: number
    character_sync_input: string
    completion_receipt: string | null
    created_at: string
    updated_at: string
    completed_at: string | null
}

const SHA256_HEX = /^[a-f0-9]{64}$/u

function rowToData(row: BlueprintRow): BlueprintData {
    let chars: string[] = []
    try { chars = JSON.parse(row.characters) } catch { /* 容错 */ }
    return {
        chapterNumber: row.chapter_number,
        title: row.title,
        role: row.role,
        purpose: row.purpose,
        keyEvents: row.key_events,
        characters: chars,
        suspenseHook: row.suspense_hook,
        userGuidance: row.user_guidance,
        notes: row.notes,
        notesUpdatedAt: row.notes_updated_at,
    }
}

function requireProjectDb(): NonNullable<ReturnType<typeof getProjectDb>> {
    const db = getProjectDb()
    if (!db) throw new Error('项目数据库未打开')
    return db
}

let blueprintLedgerSuppress = 0

function recordBlueprintLedger(changedChapters: readonly number[]): void {
    if (blueprintLedgerSuppress > 0) return
    UpdateLedgerRepository.recordBlueprintChange(changedChapters)
}

function withSuppressedBlueprintLedger<T>(operation: () => T): T {
    blueprintLedgerSuppress += 1
    try {
        return operation()
    } finally {
        blueprintLedgerSuppress -= 1
    }
}

function ensureBlueprintCommitSchema(db: NonNullable<ReturnType<typeof getProjectDb>>): void {
    ensureIdempotencySchema(db)
    // 蓝图角色同步只保留 pending 队列；完成的回执合并进蓝图提交的幂等结果。
    db.exec(`
      CREATE TABLE IF NOT EXISTS blueprint_character_sync_operations (
        operation_id TEXT PRIMARY KEY,
        blueprint_commit_operation_id TEXT NOT NULL UNIQUE,
        blueprint_commit_payload_hash TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'completed')),
        start_chapter INTEGER NOT NULL,
        end_chapter INTEGER NOT NULL,
        character_sync_input TEXT NOT NULL,
        completion_receipt TEXT DEFAULT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now')),
        completed_at TEXT DEFAULT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_blueprint_character_sync_status
        ON blueprint_character_sync_operations(status, created_at);
    `)
}

/** Caller owns the surrounding transaction when composing a multi-fact project clear. */
export function clearBlueprintFactsWithinTransaction(
    db: NonNullable<ReturnType<typeof getProjectDb>>,
): void {
    ensureBlueprintCommitSchema(db)
    db.prepare('DELETE FROM blueprint_character_sync_operations').run()
    // 蓝图提交的幂等回执与蓝图事实同域，清空蓝图时一并清理。
    IdempotencyRepository.deleteScope(IDEMPOTENCY_SCOPES.blueprintCommit)
    db.prepare('DELETE FROM blueprints').run()
}

function characterSyncOperationId(blueprintCommitOperationId: string): string {
    return `blueprint-sync-${blueprintCommitOperationId}`
}

function canonicalize(value: unknown): unknown {
    if (Array.isArray(value)) return value.map(canonicalize)
    if (!value || typeof value !== 'object') return value
    return Object.fromEntries(
        Object.entries(value as Record<string, unknown>)
            .filter(([, entry]) => entry !== undefined)
            .sort(([left], [right]) => left.localeCompare(right, 'en-US'))
            .map(([key, entry]) => [key, canonicalize(entry)]),
    )
}

function commitPayloadHash(request: BlueprintRangeCommitRequest): string {
    return createHash('sha256').update(JSON.stringify(canonicalize({
        mode: request.mode,
        startChapter: request.startChapter,
        endChapter: request.endChapter,
        blueprints: request.blueprints,
    }))).digest('hex')
}

function assertExactRange(request: BlueprintRangeCommitRequest): void {
    const { operationId, startChapter, endChapter, blueprints } = request
    if (!operationId.trim()) throw new Error('蓝图提交缺少操作 ID')
    if (request.mode !== 'full' && request.mode !== 'replace-range') {
        throw new Error('蓝图提交模式无效')
    }
    if (
        !Number.isInteger(startChapter)
        || !Number.isInteger(endChapter)
        || startChapter < 1
        || endChapter < startChapter
    ) {
        throw new Error('蓝图提交范围无效')
    }
    if (request.mode === 'full' && startChapter !== 1) {
        throw new Error('全量蓝图提交必须从第 1 章开始')
    }

    const expectedNumbers = Array.from(
        { length: endChapter - startChapter + 1 },
        (_, index) => startChapter + index,
    )
    const actualNumbers = blueprints.map(item => item.chapterNumber)
    if (
        actualNumbers.length !== expectedNumbers.length
        || new Set(actualNumbers).size !== actualNumbers.length
        || expectedNumbers.some(chapterNumber => !actualNumbers.includes(chapterNumber))
    ) {
        throw new Error(`蓝图提交必须完整且唯一地覆盖第 ${startChapter}–${endChapter} 章`)
    }
}

function readExactRange(
    db: NonNullable<ReturnType<typeof getProjectDb>>,
    request: Pick<BlueprintRangeCommitRequest, 'mode' | 'operationId' | 'startChapter' | 'endChapter'>,
): BlueprintData[] {
    const rows = db.prepare(`
      SELECT * FROM blueprints
      WHERE chapter_number BETWEEN ? AND ?
      ORDER BY chapter_number ASC
    `).all(request.startChapter, request.endChapter) as BlueprintRow[]
    const snapshot = rows.map(rowToData)
    assertExactRange({ ...request, blueprints: snapshot })
    return snapshot
}

function parseCharacterSyncInput(serialized: string): BlueprintData[] {
    let parsed: unknown
    try {
        parsed = JSON.parse(serialized)
    } catch {
        throw new Error('蓝图角色同步操作的冻结输入已损坏')
    }
    if (!Array.isArray(parsed)) throw new Error('蓝图角色同步操作的冻结输入格式无效')
    return parsed as BlueprintData[]
}

function parseCompletionReceipt(
    serialized: string | null,
): BlueprintCharacterSyncCompletionReceipt | undefined {
    if (serialized === null) return undefined
    let parsed: unknown
    try {
        parsed = JSON.parse(serialized)
    } catch {
        throw new Error('蓝图角色同步完成回执已损坏')
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error('蓝图角色同步完成回执格式无效')
    }
    return parsed as BlueprintCharacterSyncCompletionReceipt
}

function rowToCharacterSyncOperation(
    row: BlueprintCharacterSyncOperationRow,
): BlueprintCharacterSyncOperation {
    const completionReceipt = parseCompletionReceipt(row.completion_receipt)
    if (row.status === 'pending' && completionReceipt) {
        throw new Error('待处理蓝图角色同步操作不应包含完成回执')
    }
    if (row.status === 'completed' && !completionReceipt) {
        throw new Error('已完成蓝图角色同步操作缺少完成回执')
    }
    return {
        operationId: row.operation_id,
        blueprintCommitOperationId: row.blueprint_commit_operation_id,
        blueprintCommitPayloadHash: row.blueprint_commit_payload_hash,
        status: row.status,
        startChapter: row.start_chapter,
        endChapter: row.end_chapter,
        characterSyncInput: parseCharacterSyncInput(row.character_sync_input),
        ...(completionReceipt ? { completionReceipt } : {}),
        createdAt: row.created_at,
        updatedAt: row.updated_at,
        ...(row.completed_at ? { completedAt: row.completed_at } : {}),
    }
}

function readCharacterSyncOperation(
    db: NonNullable<ReturnType<typeof getProjectDb>>,
    operationId: string,
): BlueprintCharacterSyncOperation | null {
    const row = db.prepare(`
      SELECT
        operation_id,
        blueprint_commit_operation_id,
        blueprint_commit_payload_hash,
        status,
        start_chapter,
        end_chapter,
        character_sync_input,
        completion_receipt,
        created_at,
        updated_at,
        completed_at
      FROM blueprint_character_sync_operations
      WHERE operation_id = ?
    `).get(operationId) as BlueprintCharacterSyncOperationRow | undefined
    return row ? rowToCharacterSyncOperation(row) : null
}

function parseStoredBlueprintCommitState(record: IdempotencyRecord): StoredBlueprintCommitState {
    let parsed: unknown
    try {
        parsed = JSON.parse(record.responseJson)
    } catch {
        throw new Error('蓝图提交幂等回执损坏')
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error('蓝图提交幂等回执格式无效')
    }
    const value = parsed as Partial<StoredBlueprintCommitState>
    if (
        (value.mode !== 'full' && value.mode !== 'replace-range')
        || !Number.isInteger(value.startChapter)
        || !Number.isInteger(value.endChapter)
        || !Array.isArray(value.characterSyncInput)
        || !value.sync
        || typeof value.sync !== 'object'
    ) throw new Error('蓝图提交幂等回执格式无效')
    const sync = value.sync as Partial<StoredBlueprintCommitSyncState>
    if (
        typeof sync.operationId !== 'string'
        || typeof sync.payloadHash !== 'string'
        || typeof sync.createdAt !== 'string'
    ) throw new Error('蓝图提交幂等回执格式无效')
    return {
        mode: value.mode,
        startChapter: value.startChapter as number,
        endChapter: value.endChapter as number,
        characterSyncInput: value.characterSyncInput as BlueprintData[],
        sync: sync as StoredBlueprintCommitSyncState,
    }
}

function readStoredBlueprintCommit(
    operationId: string,
): { record: IdempotencyRecord; state: StoredBlueprintCommitState } | null {
    const record = IdempotencyRepository.find(IDEMPOTENCY_SCOPES.blueprintCommit, operationId)
    if (!record) return null
    return { record, state: parseStoredBlueprintCommitState(record) }
}

function characterSyncOperationFromState(
    commitOperationId: string,
    state: StoredBlueprintCommitState,
): BlueprintCharacterSyncOperation {
    const completed = Boolean(state.sync.completionReceipt)
    return {
        operationId: state.sync.operationId,
        blueprintCommitOperationId: commitOperationId,
        blueprintCommitPayloadHash: state.sync.payloadHash,
        status: completed ? 'completed' : 'pending',
        startChapter: state.startChapter,
        endChapter: state.endChapter,
        characterSyncInput: state.characterSyncInput,
        ...(state.sync.completionReceipt ? { completionReceipt: state.sync.completionReceipt } : {}),
        createdAt: state.sync.createdAt,
        updatedAt: state.sync.completedAt ?? state.sync.updatedAt ?? state.sync.createdAt,
        ...(state.sync.completedAt ? { completedAt: state.sync.completedAt } : {}),
    }
}

function resolveCharacterSyncOperation(
    db: NonNullable<ReturnType<typeof getProjectDb>>,
    commitOperationId: string,
    state: StoredBlueprintCommitState,
): BlueprintCharacterSyncOperation {
    if (state.sync.completionReceipt) {
        const completed = characterSyncOperationFromState(commitOperationId, state)
        assertAuthoritativeCharacterSyncCompletion(completed)
        return completed
    }
    // 未完成阶段以 pending 队列行为权威证据；队列行缺失或被篡改时 fail closed。
    const pending = readCharacterSyncOperation(db, state.sync.operationId)
    if (!pending || pending.status !== 'pending') {
        throw new Error('蓝图提交缺少可恢复的角色同步操作')
    }
    if (
        pending.blueprintCommitPayloadHash !== state.sync.payloadHash
        || pending.startChapter !== state.startChapter
        || pending.endChapter !== state.endChapter
        || JSON.stringify(pending.characterSyncInput) !== JSON.stringify(state.characterSyncInput)
    ) {
        throw new Error('蓝图提交与角色同步队列不一致')
    }
    return pending
}

function commitOperationIdFromSyncOperationId(syncOperationId: string): string | null {
    const prefix = 'blueprint-sync-'
    return syncOperationId.startsWith(prefix) ? syncOperationId.slice(prefix.length) : null
}

function buildRangeCommitReceipt(
    db: NonNullable<ReturnType<typeof getProjectDb>>,
    operationId: string,
    payloadHash: string,
    state: StoredBlueprintCommitState,
    idempotent: boolean,
): BlueprintRangeCommitReceipt {
    const persisted = readExactRange(db, {
        mode: state.mode,
        operationId,
        startChapter: state.startChapter,
        endChapter: state.endChapter,
    })
    const snapshot = snapshotWithCharacterSyncFacts(persisted, state.characterSyncInput)
    const characterSyncOperation = resolveCharacterSyncOperation(db, operationId, state)
    return {
        mode: state.mode,
        operationId,
        payloadHash,
        idempotent,
        startChapter: state.startChapter,
        endChapter: state.endChapter,
        chapterNumbers: snapshot.map(blueprint => blueprint.chapterNumber),
        snapshot,
        characterSyncInput: state.characterSyncInput,
        characterSyncOperation,
    }
}

function authoritativeCharacterSyncCompletionReceipt(
    operation: BlueprintCharacterSyncOperation,
): BlueprintCharacterSyncCompletionReceipt {
    const roster = CharacterRosterRepository.read()
    if (roster.status !== 'ready' && roster.status !== 'empty') {
        throw new Error('角色名单当前不可验证，已拒绝完成蓝图角色同步')
    }
    const factError = blueprintCharacterSyncFactError(operation.characterSyncInput, roster.entries)
    if (factError) throw new Error(`${factError}，已拒绝完成蓝图角色同步`)

    // 角色名单提交改为通用幂等表后，蓝图角色同步通过同一 operationId 的幂等回执取证。
    const evidence = IdempotencyRepository.find(
        IDEMPOTENCY_SCOPES.characterRoster,
        operation.operationId,
    )
    if (!evidence) {
        return {
            blueprintCommitOperationId: operation.blueprintCommitOperationId,
            operationId: operation.operationId,
            status: 'already-satisfied',
        }
    }
    let stored: { revision?: unknown; projectionHash?: unknown }
    try {
        stored = JSON.parse(evidence.responseJson) as { revision?: unknown; projectionHash?: unknown }
    } catch {
        throw new Error('角色名单幂等回执损坏')
    }
    const committedRevision = stored.revision
    const projectionHash = stored.projectionHash
    if (
        typeof committedRevision !== 'number'
        || typeof projectionHash !== 'string'
        || committedRevision < 1
        || committedRevision > roster.revision
        || !SHA256_HEX.test(evidence.requestHash)
        || !SHA256_HEX.test(projectionHash)
        || (committedRevision === roster.revision && projectionHash !== roster.projectionHash)
    ) {
        throw new Error('角色名单操作证据与当前事实不匹配，已拒绝完成蓝图角色同步')
    }
    return {
        blueprintCommitOperationId: operation.blueprintCommitOperationId,
        operationId: operation.operationId,
        status: 'committed',
        rosterReceipt: {
            operationId: operation.operationId,
            payloadHash: evidence.requestHash,
            revision: committedRevision,
            idempotent: false,
        },
    }
}

function assertAuthoritativeCharacterSyncCompletion(
    operation: BlueprintCharacterSyncOperation,
): void {
    if (operation.status !== 'completed' || !operation.completionReceipt) return
    const authoritative = authoritativeCharacterSyncCompletionReceipt(operation)
    if (
        JSON.stringify(canonicalize(operation.completionReceipt))
        !== JSON.stringify(canonicalize(authoritative))
    ) {
        throw new Error('蓝图角色同步完成回执与角色名单事实不匹配')
    }
}

function snapshotWithCharacterSyncFacts(
    persisted: readonly BlueprintData[],
    characterSyncInput: readonly BlueprintData[],
): BlueprintData[] {
    const inputByChapter = new Map(
        characterSyncInput.map(blueprint => [blueprint.chapterNumber, blueprint] as const),
    )
    return persisted.map((blueprint) => {
        const input = inputByChapter.get(blueprint.chapterNumber)
        if (!input) return blueprint
        return {
            ...blueprint,
            ...(input.relationshipHints === undefined ? {} : { relationshipHints: input.relationshipHints }),
            ...(input.newCharacterCandidates === undefined
                ? {}
                : { newCharacterCandidates: input.newCharacterCandidates }),
        }
    })
}

function samePersistedBlueprint(left: BlueprintData, right: BlueprintData): boolean {
    return left.chapterNumber === right.chapterNumber
        && left.title === right.title
        && left.role === right.role
        && left.purpose === right.purpose
        && left.keyEvents === right.keyEvents
        && JSON.stringify(left.characters) === JSON.stringify(right.characters)
        && left.suspenseHook === right.suspenseHook
        && left.userGuidance === right.userGuidance
        && left.notes === right.notes
        && left.notesUpdatedAt === right.notesUpdatedAt
}

export class BlueprintRepository {
    /** 获取所有蓝图（按章节号排序） */
    static getAll(): BlueprintData[] {
        const db = requireProjectDb()

        const rows = db.prepare(
            'SELECT * FROM blueprints ORDER BY chapter_number ASC'
        ).all() as BlueprintRow[]

        return rows.map(rowToData)
    }

    /** 获取单个蓝图 */
    static getByChapter(chapterNumber: number): BlueprintData | null {
        const db = requireProjectDb()

        const row = db.prepare(
            'SELECT * FROM blueprints WHERE chapter_number = ?'
        ).get(chapterNumber) as BlueprintRow | undefined

        return row ? rowToData(row) : null
    }

    /** 获取蓝图总数 */
    static count(): number {
        const db = requireProjectDb()

        const row = db.prepare(
            'SELECT COUNT(*) as cnt FROM blueprints'
        ).get() as { cnt: number }

        return row.cnt
    }

    /** 插入或更新蓝图 */
    static upsert(data: BlueprintData): void {
        const db = requireProjectDb()

        db.prepare(`
      INSERT INTO blueprints (
        chapter_number, title, role, purpose, key_events, characters,
        suspense_hook, user_guidance, notes, notes_updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(chapter_number) DO UPDATE SET
        title = excluded.title,
        role = excluded.role,
        purpose = excluded.purpose,
        key_events = excluded.key_events,
        characters = excluded.characters,
        suspense_hook = excluded.suspense_hook,
        user_guidance = excluded.user_guidance,
        notes = excluded.notes,
        notes_updated_at = excluded.notes_updated_at,
        updated_at = datetime('now')
    `).run(
            data.chapterNumber,
            data.title,
            data.role,
            data.purpose,
            data.keyEvents,
            JSON.stringify(data.characters),
            data.suspenseHook,
            data.userGuidance,
            data.notes,
            data.notesUpdatedAt,
        )
        recordBlueprintLedger([data.chapterNumber])
    }

    /** 批量插入/更新蓝图（事务） */
    static upsertMany(items: BlueprintData[]): void {
        const db = requireProjectDb()

        const tx = db.transaction(() => {
            withSuppressedBlueprintLedger(() => {
                for (const item of items) {
                    BlueprintRepository.upsert(item)
                }
            })
        })
        tx()
        recordBlueprintLedger(items.map(item => item.chapterNumber))
    }

    /** Pure read-back of the operation ledger and its currently bound range/sync evidence. */
    static getCommittedRangeOperation(operationId: string): BlueprintRangeCommitReceipt | null {
        if (!operationId.trim()) throw new Error('蓝图提交缺少操作 ID')
        const db = requireProjectDb()
        ensureBlueprintCommitSchema(db)
        const stored = readStoredBlueprintCommit(operationId)
        if (!stored) return null
        return buildRangeCommitReceipt(db, operationId, stored.record.requestHash, stored.state, false)
    }

    /** 完整逻辑范围只提交一次，并在同一事务内回读验证后返回收据。 */
    static commitRange(request: BlueprintRangeCommitRequest): BlueprintRangeCommitReceipt {
        assertExactRange(request)
        const db = requireProjectDb()
        ensureBlueprintCommitSchema(db)
        const payloadHash = commitPayloadHash(request)
        const tx = db.transaction(() => {
            const existing = readStoredBlueprintCommit(request.operationId)
            if (existing) {
                if (existing.record.requestHash !== payloadHash) {
                    throw new Error('操作 ID 已被用于不同的蓝图提交，已拒绝覆盖')
                }
                return buildRangeCommitReceipt(
                    db,
                    request.operationId,
                    payloadHash,
                    existing.state,
                    true,
                )
            }

            const changedChapters = new Set<number>(request.blueprints.map(item => item.chapterNumber))
            if (request.mode === 'full') {
                const removed = db.prepare(
                    'SELECT chapter_number AS chapterNumber FROM blueprints WHERE chapter_number < ? OR chapter_number > ?',
                ).all(request.startChapter, request.endChapter) as Array<{ chapterNumber: number }>
                for (const row of removed) changedChapters.add(row.chapterNumber)
                db.prepare(
                    'DELETE FROM blueprints WHERE chapter_number < ? OR chapter_number > ?',
                ).run(request.startChapter, request.endChapter)
            }
            withSuppressedBlueprintLedger(() => {
                for (const blueprint of request.blueprints) {
                    BlueprintRepository.upsert(blueprint)
                }
            })
            recordBlueprintLedger([...changedChapters])

            const persisted = readExactRange(db, request)

            const expectedByChapter = new Map(
                request.blueprints.map(blueprint => [blueprint.chapterNumber, blueprint] as const),
            )
            for (const saved of persisted) {
                const expected = expectedByChapter.get(saved.chapterNumber)
                if (!expected || !samePersistedBlueprint(saved, expected)) {
                    throw new Error(`蓝图提交回读不一致：第 ${saved.chapterNumber} 章`)
                }
            }

            const characterSyncInput = request.blueprints.map(blueprint => ({ ...blueprint }))
            const syncOperationId = characterSyncOperationId(request.operationId)
            db.prepare(`
              INSERT INTO blueprint_character_sync_operations (
                operation_id,
                blueprint_commit_operation_id,
                blueprint_commit_payload_hash,
                start_chapter,
                end_chapter,
                character_sync_input
              ) VALUES (?, ?, ?, ?, ?, ?)
            `).run(
                syncOperationId,
                request.operationId,
                payloadHash,
                request.startChapter,
                request.endChapter,
                JSON.stringify(characterSyncInput),
            )
            const pendingSync = readCharacterSyncOperation(db, syncOperationId)
            if (!pendingSync) throw new Error('蓝图提交未创建可恢复的角色同步操作')
            const state: StoredBlueprintCommitState = {
                mode: request.mode,
                startChapter: request.startChapter,
                endChapter: request.endChapter,
                characterSyncInput,
                sync: {
                    operationId: syncOperationId,
                    payloadHash,
                    // 与队列行保持同一时间戳格式，保证 effect receipt 权威校验可比较。
                    createdAt: pendingSync.createdAt,
                },
            }
            // 幂等回执与蓝图事实、角色同步队列同事务落盘：
            // 重试时直接复用回执，不再依赖独立的 commit_operations 表。
            IdempotencyRepository.put(
                IDEMPOTENCY_SCOPES.blueprintCommit,
                request.operationId,
                payloadHash,
                state,
            )

            return buildRangeCommitReceipt(db, request.operationId, payloadHash, state, false)
        })
        return tx()
    }

    /** Lists durable post-commit work that can be resumed after an app restart. */
    static listPendingCharacterSyncOperations(): BlueprintCharacterSyncOperation[] {
        const db = requireProjectDb()
        ensureBlueprintCommitSchema(db)
        const rows = db.prepare(`
          SELECT
            operation_id,
            blueprint_commit_operation_id,
            blueprint_commit_payload_hash,
            status,
            start_chapter,
            end_chapter,
            character_sync_input,
            completion_receipt,
            created_at,
            updated_at,
            completed_at
          FROM blueprint_character_sync_operations
          WHERE status = 'pending'
          ORDER BY created_at ASC, operation_id ASC
        `).all() as BlueprintCharacterSyncOperationRow[]
        return rows.map(rowToCharacterSyncOperation)
    }

    static getCharacterSyncOperation(operationId: string): BlueprintCharacterSyncOperation | null {
        if (!operationId.trim()) throw new Error('蓝图角色同步操作 ID 不能为空')
        const db = requireProjectDb()
        ensureBlueprintCommitSchema(db)
        const pending = readCharacterSyncOperation(db, operationId)
        if (pending) {
            if (pending.status === 'completed') assertAuthoritativeCharacterSyncCompletion(pending)
            return pending
        }
        const commitOperationId = commitOperationIdFromSyncOperationId(operationId)
        if (!commitOperationId) return null
        const stored = readStoredBlueprintCommit(commitOperationId)
        if (!stored) return null
        const operation = characterSyncOperationFromState(commitOperationId, stored.state)
        if (operation.status !== 'completed') return null
        assertAuthoritativeCharacterSyncCompletion(operation)
        return operation
    }

    static completeCharacterSyncOperation(
        operationId: string,
    ): BlueprintCharacterSyncOperation {
        if (!operationId.trim()) throw new Error('蓝图角色同步操作 ID 不能为空')
        const db = requireProjectDb()
        ensureBlueprintCommitSchema(db)
        const tx = db.transaction(() => {
            const pending = readCharacterSyncOperation(db, operationId)
            if (pending) {
                if (pending.status === 'completed') {
                    assertAuthoritativeCharacterSyncCompletion(pending)
                    return pending
                }
                const completionReceipt = authoritativeCharacterSyncCompletionReceipt(pending)
                const stored = readStoredBlueprintCommit(pending.blueprintCommitOperationId)
                if (!stored) throw new Error('蓝图提交幂等回执不存在')
                const completedAt = new Date().toISOString()
                const nextState: StoredBlueprintCommitState = {
                    ...stored.state,
                    sync: {
                        ...stored.state.sync,
                        completedAt,
                        completionReceipt,
                    },
                }
                IdempotencyRepository.updateResponse(
                    IDEMPOTENCY_SCOPES.blueprintCommit,
                    pending.blueprintCommitOperationId,
                    nextState,
                )
                // 队列语义：完成后删除待办行，完成回执已合并进幂等结果。
                db.prepare(`
                  DELETE FROM blueprint_character_sync_operations
                  WHERE operation_id = ? AND status = 'pending'
                `).run(operationId)
                return characterSyncOperationFromState(pending.blueprintCommitOperationId, nextState)
            }

            const commitOperationId = commitOperationIdFromSyncOperationId(operationId)
            if (!commitOperationId) throw new Error('待处理蓝图角色同步操作不存在')
            const stored = readStoredBlueprintCommit(commitOperationId)
            if (!stored || !stored.state.sync.completionReceipt) {
                throw new Error('待处理蓝图角色同步操作不存在')
            }
            const completed = characterSyncOperationFromState(commitOperationId, stored.state)
            assertAuthoritativeCharacterSyncCompletion(completed)
            return completed
        })
        return tx()
    }

    /** 删除蓝图 */
    static delete(chapterNumber: number): void {
        const db = requireProjectDb()

        db.prepare('DELETE FROM blueprints WHERE chapter_number = ?').run(chapterNumber)
        recordBlueprintLedger([chapterNumber])
    }

    /** 删除所有章节蓝图 */
    static clearAll(): void {
        const db = requireProjectDb()
        const chapters = BlueprintRepository.getAll().map(item => item.chapterNumber)
        const tx = db.transaction(() => {
            clearBlueprintFactsWithinTransaction(db)
        })
        tx()
        recordBlueprintLedger(chapters)
    }

    /** 仅更新 notes 字段 */
    static updateNotes(chapterNumber: number, notes: string): boolean {
        const db = requireProjectDb()

        const result = db.prepare(`
      UPDATE blueprints
      SET notes = ?, notes_updated_at = datetime('now'), updated_at = datetime('now')
      WHERE chapter_number = ?
    `).run(notes, chapterNumber)
        if (result.changes > 0) recordBlueprintLedger([chapterNumber])
        return result.changes > 0
    }
}
