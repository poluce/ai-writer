/**
 * DraftRepository — 草稿 (drafts 表 + contents 联动)
 *
 * 草稿是创作栈的主线。status='finalized' 代表定稿。
 * 正文统一存储在 contents 表中，drafts 只持有 content_id 外键。
 */
import { createHash } from 'node:crypto'
import type BetterSqlite3 from 'better-sqlite3'
import { getProjectDb } from '../database'
import { IdempotencyRepository, IDEMPOTENCY_SCOPES } from './idempotency-repository'
import { ContentRepository } from './content-repository'
import type { DraftSourceDependency } from '../../src/shared/draft-source-dependency'
import type { DraftFull, DraftMeta } from '../../src/shared/contracts/draft'
import { recentProjectExcerpt, type RecentProjectSnapshot } from '../../src/shared/recent-projects'

export type { DraftFull, DraftMeta }

const DRAFT_META_SELECT = `
  SELECT drafts.*, finalization_outbox.chapter_title
  FROM drafts
  LEFT JOIN finalization_outbox
    ON drafts.status = 'finalized' AND finalization_outbox.draft_id = drafts.id
`

function sha256(value: string): string {
    return createHash('sha256').update(value, 'utf8').digest('hex')
}

function parseDependencies(value: unknown): { dependencies: DraftSourceDependency[]; valid: boolean } {
    if (typeof value !== 'string') return { dependencies: [], valid: false }
    try {
        const parsed = JSON.parse(value) as unknown
        if (!Array.isArray(parsed) || parsed.length > 500) return { dependencies: [], valid: false }
        const dependencies: DraftSourceDependency[] = []
        const seen = new Set<number>()
        for (const raw of parsed) {
            if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { dependencies: [], valid: false }
            const dependency = raw as Record<string, unknown>
            const kind = dependency.kind
            if (
                !Number.isSafeInteger(dependency.draftId)
                || (dependency.draftId as number) < 1
                || typeof dependency.contentHash !== 'string'
                || !/^[a-f0-9]{64}$/u.test(dependency.contentHash)
                || seen.has(dependency.draftId as number)
                || !(kind === undefined || kind === 'candidate' || kind === 'finalized' || kind === 'legacy-finalized')
                || ((kind === 'finalized' || kind === 'legacy-finalized') && (
                    !Number.isSafeInteger(dependency.chapterNumber)
                    || (dependency.chapterNumber as number) < 1
                ))
                || (kind === 'finalized' && (
                    typeof dependency.finalizationId !== 'string'
                    || !dependency.finalizationId.trim()
                    || dependency.finalizationId.length > 500
                ))
                || (kind !== 'finalized' && dependency.finalizationId !== undefined)
                || ((kind === undefined || kind === 'candidate') && dependency.chapterNumber !== undefined)
            ) return { dependencies: [], valid: false }
            seen.add(dependency.draftId as number)
            const base = {
                draftId: dependency.draftId as number,
                contentHash: dependency.contentHash,
            }
            dependencies.push(kind === 'finalized'
                ? {
                    ...base,
                    kind,
                    chapterNumber: dependency.chapterNumber as number,
                    finalizationId: dependency.finalizationId as string,
                }
                : kind === 'legacy-finalized'
                    ? { ...base, kind, chapterNumber: dependency.chapterNumber as number }
                    : kind === 'candidate'
                        ? { ...base, kind }
                        : base)
        }
        return { dependencies, valid: true }
    } catch {
        return { dependencies: [], valid: false }
    }
}

interface DraftDependencyState {
    contentHash: string
    chapterNumber: number
    status: string
    sourceDependencies: DraftSourceDependency[]
    sourceDependenciesValid: boolean
    authoritativeFinalized: boolean
    finalizationId: string | null
    receiptContentHash: string | null
    receiptContentMatches: boolean
}

function dependencyStates(
    db: BetterSqlite3.Database,
    dependencyIds: readonly number[],
): Map<number, DraftDependencyState> {
    const states = new Map<number, DraftDependencyState>()
    const pendingIds = [...new Set(dependencyIds)]
    const queuedIds = new Set(pendingIds)
    for (let offset = 0; offset < pendingIds.length;) {
        const chunk = pendingIds.slice(offset, offset + 500)
        offset += chunk.length
        if (chunk.length === 0) continue
        const placeholders = chunk.map(() => '?').join(', ')
        const rows = db.prepare(`
          SELECT drafts.id, drafts.chapter_number, drafts.status, drafts.source_dependencies,
                 contents.body,
                 finalization_outbox.finalization_id,
                 finalization_outbox.content_hash AS receipt_content_hash,
                 finalization_outbox.content_snapshot,
                 NOT EXISTS (
                   SELECT 1 FROM drafts newer
                   WHERE newer.chapter_number = drafts.chapter_number
                     AND newer.status = 'finalized'
                     AND (newer.version > drafts.version OR (newer.version = drafts.version AND newer.id > drafts.id))
                 ) AS authoritative_finalized
          FROM drafts
          JOIN contents ON contents.id = drafts.content_id
          LEFT JOIN finalization_outbox ON finalization_outbox.draft_id = drafts.id
          WHERE drafts.id IN (${placeholders})
        `).all(...chunk) as Array<{
            id: number
            chapter_number: number
            status: string
            source_dependencies: string
            body: string
            finalization_id: string | null
            receipt_content_hash: string | null
            content_snapshot: string | null
            authoritative_finalized: number
        }>
        for (const row of rows) {
            const parsedDependencies = parseDependencies(row.source_dependencies)
            states.set(row.id, {
                contentHash: sha256(row.body),
                chapterNumber: row.chapter_number,
                status: row.status,
                sourceDependencies: parsedDependencies.dependencies,
                sourceDependenciesValid: parsedDependencies.valid,
                authoritativeFinalized: row.authoritative_finalized === 1,
                finalizationId: row.finalization_id,
                receiptContentHash: row.receipt_content_hash,
                receiptContentMatches: row.content_snapshot === null || row.content_snapshot === row.body,
            })
            if (!parsedDependencies.valid) continue
            for (const dependency of parsedDependencies.dependencies) {
                if (queuedIds.has(dependency.draftId)) continue
                queuedIds.add(dependency.draftId)
                pendingIds.push(dependency.draftId)
            }
        }
    }
    return states
}

function dependencyIsCurrent(
    dependency: DraftSourceDependency,
    state: DraftDependencyState | undefined,
): boolean {
    if (!state || state.contentHash !== dependency.contentHash) return false
    if (!('chapterNumber' in dependency)) return true
    if (
        state.status !== 'finalized'
        || !state.authoritativeFinalized
        || state.chapterNumber !== dependency.chapterNumber
    ) return false
    if (dependency.kind === 'legacy-finalized') return state.finalizationId === null
    return 'finalizationId' in dependency
        && state.finalizationId === dependency.finalizationId
        && state.receiptContentHash === dependency.contentHash
        && state.receiptContentMatches
}

function dependencyLineageIsCurrent(
    rootId: number,
    states: ReadonlyMap<number, DraftDependencyState>,
    memo: Map<number, boolean>,
): boolean {
    const cached = memo.get(rootId)
    if (cached !== undefined) return cached

    const visiting = new Set<number>([rootId])
    const stack: Array<{ draftId: number; nextDependencyIndex: number }> = [
        { draftId: rootId, nextDependencyIndex: 0 },
    ]
    while (stack.length > 0) {
        const frame = stack[stack.length - 1]
        if (!frame) break
        if (memo.has(frame.draftId)) {
            visiting.delete(frame.draftId)
            stack.pop()
            continue
        }

        const state = states.get(frame.draftId)
        if (!state || !state.sourceDependenciesValid) {
            memo.set(frame.draftId, false)
            visiting.delete(frame.draftId)
            stack.pop()
            continue
        }

        const dependency = state.sourceDependencies[frame.nextDependencyIndex]
        if (!dependency) {
            memo.set(frame.draftId, state.sourceDependencies.every(source => (
                dependencyIsCurrent(source, states.get(source.draftId))
                && memo.get(source.draftId) === true
            )))
            visiting.delete(frame.draftId)
            stack.pop()
            continue
        }
        frame.nextDependencyIndex += 1

        if (!dependencyIsCurrent(dependency, states.get(dependency.draftId))) {
            memo.set(frame.draftId, false)
            continue
        }
        if (memo.has(dependency.draftId)) continue
        if (visiting.has(dependency.draftId)) {
            memo.set(frame.draftId, false)
            continue
        }

        visiting.add(dependency.draftId)
        stack.push({ draftId: dependency.draftId, nextDependencyIndex: 0 })
    }
    return memo.get(rootId) === true
}

function dependenciesAreCurrent(
    dependencies: readonly DraftSourceDependency[],
    states: ReadonlyMap<number, DraftDependencyState>,
    memo: Map<number, boolean>,
): boolean {
    return dependencies.every(dependency => (
        dependencyIsCurrent(dependency, states.get(dependency.draftId))
        && dependencyLineageIsCurrent(dependency.draftId, states, memo)
    ))
}

function rowsToMeta(db: BetterSqlite3.Database, rows: Record<string, unknown>[]): DraftMeta[] {
    const parsed = rows.map(row => ({ row, ...parseDependencies(row.source_dependencies) }))
    const states = dependencyStates(
        db,
        parsed.flatMap(item => item.dependencies.map(dependency => dependency.draftId)),
    )
    const memo = new Map<number, boolean>()
    return parsed.map(({ row, dependencies, valid }) => rowToMeta(row, dependencies, valid, states, memo))
}

/** DB 行 → DraftMeta */
function rowToMeta(
    row: Record<string, unknown>,
    sourceDependencies: DraftSourceDependency[],
    dependenciesValid: boolean,
    states: ReadonlyMap<number, DraftDependencyState>,
    memo: Map<number, boolean>,
): DraftMeta {
    const chapterTitle = typeof row.chapter_title === 'string' && row.chapter_title.trim()
        ? row.chapter_title
        : undefined
    return {
        id: row.id as number,
        chapterNumber: row.chapter_number as number,
        ...(chapterTitle ? { chapterTitle } : {}),
        version: row.version as number,
        status: row.status as string,
        source: row.source as string,
        contentId: row.content_id as number,
        wordCount: row.word_count as number,
        sourceDependencies,
        dependenciesStale: !dependenciesValid || !dependenciesAreCurrent(sourceDependencies, states, memo),
        changeSummary: typeof row.change_summary === 'string' ? row.change_summary : '',
        recommended: Number(row.recommended) === 1,
        createdAt: row.created_at as string,
        updatedAt: row.updated_at as string,
    }
}

export class DraftRepository {
    /**
     * 创建草稿（先写 contents 再建 draft 记录）
     * 返回新建的 draft ID
     */
    static create(params: {
        chapterNumber: number
        version?: number
        source: 'write' | 'rewrite'
        content: string
        wordCount: number
        sourceDependencies?: DraftSourceDependency[]
        changeSummary?: string
    }): number {
        const db = getProjectDb()
        if (!db) throw new Error('[DraftRepository] 数据库未连接')

        // 事务内原子分配 version，避免 getNextVersion + create 竞态
        const tx = db.transaction(() => {
            const serializedDependencies = JSON.stringify(params.sourceDependencies ?? [])
            const parsedDependencies = parseDependencies(serializedDependencies)
            if (!parsedDependencies.valid) throw new Error('草稿来源依赖无效')
            const states = dependencyStates(
                db,
                parsedDependencies.dependencies.map(dependency => dependency.draftId),
            )
            if (!dependenciesAreCurrent(parsedDependencies.dependencies, states, new Map())) {
                throw new Error('草稿来源依赖已变化或不再是当前定稿，已拒绝保存')
            }

            const row = db.prepare(`
        SELECT MAX(version) as maxVer FROM drafts WHERE chapter_number = ?
      `).get(params.chapterNumber) as { maxVer: number | null }
            const version = (row.maxVer ?? 0) + 1

            const contentId = ContentRepository.create(params.content)
            db.prepare(`
        UPDATE drafts SET recommended = 0 WHERE chapter_number = ?
      `).run(params.chapterNumber)
            const result = db.prepare(`
        INSERT INTO drafts (
          chapter_number, version, source, content_id, word_count, source_dependencies,
          change_summary, recommended
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 1)
      `).run(
                params.chapterNumber,
                version,
                params.source,
                contentId,
                params.wordCount,
                serializedDependencies,
                (params.changeSummary ?? '').trim(),
            )
            return Number(result.lastInsertRowid)
        })

        return tx()
    }

    /** 列出章节的所有草稿（不含正文，按版本升序） */
    static listByChapter(chapterNumber: number): DraftMeta[] {
        const db = getProjectDb()
        if (!db) return []

        const rows = db.prepare(`
      ${DRAFT_META_SELECT}
      WHERE drafts.chapter_number = ?
      ORDER BY drafts.version ASC
    `).all(chapterNumber) as Record<string, unknown>[]

        return rowsToMeta(db, rows)
    }

    /** 列出全部章节的草稿元数据（按章节、版本升序） */
    static listAll(): DraftMeta[] {
        const db = getProjectDb()
        if (!db) return []

        const rows = db.prepare(`
      ${DRAFT_META_SELECT}
      ORDER BY drafts.chapter_number ASC, drafts.version ASC
    `).all() as Record<string, unknown>[]

        return rowsToMeta(db, rows)
    }

    /** 获取草稿元数据 */
    static getMeta(id: number): DraftMeta | null {
        const db = getProjectDb()
        if (!db) return null

        const row = db.prepare(`
          ${DRAFT_META_SELECT}
          WHERE drafts.id = ?
        `).get(id) as Record<string, unknown> | undefined

        return row ? rowsToMeta(db, [row])[0] ?? null : null
    }

    /** 获取草稿完整数据（含正文） */
    static getFull(id: number): DraftFull | null {
        const meta = DraftRepository.getMeta(id)
        if (!meta) return null

        const body = ContentRepository.getBody(meta.contentId)
        return { ...meta, content: body ?? '' }
    }

    /**
     * 当前采用版：已定稿优先；否则取推荐版；再否则取最新版。
     * Agent 默认读稿、检索和审稿对照都走这一条。
     */
    static getAdoptedByChapter(chapterNumber: number): DraftMeta | null {
        return DraftRepository.getFinalizedByChapter(chapterNumber)
            ?? DraftRepository.getRecommendedByChapter(chapterNumber)
            ?? DraftRepository.getLatestByChapter(chapterNumber)
    }

    static getRecommendedByChapter(chapterNumber: number): DraftMeta | null {
        const db = getProjectDb()
        if (!db) return null

        const row = db.prepare(`
      ${DRAFT_META_SELECT}
      WHERE drafts.chapter_number = ? AND drafts.recommended = 1
      ORDER BY drafts.version DESC LIMIT 1
    `).get(chapterNumber) as Record<string, unknown> | undefined

        return row ? rowsToMeta(db, [row])[0] ?? null : null
    }

    /** 获取章节最新版本的草稿 */
    static getLatestByChapter(chapterNumber: number): DraftMeta | null {
        const db = getProjectDb()
        if (!db) return null

        const row = db.prepare(`
      ${DRAFT_META_SELECT}
      WHERE drafts.chapter_number = ?
      ORDER BY drafts.version DESC LIMIT 1
    `).get(chapterNumber) as Record<string, unknown> | undefined

        return row ? rowsToMeta(db, [row])[0] ?? null : null
    }

    /** 获取章节已定稿的草稿 */
    static getFinalizedByChapter(chapterNumber: number): DraftMeta | null {
        const db = getProjectDb()
        if (!db) return null

        const row = db.prepare(`
      ${DRAFT_META_SELECT}
      WHERE drafts.chapter_number = ? AND drafts.status = 'finalized'
      ORDER BY drafts.version DESC LIMIT 1
    `).get(chapterNumber) as Record<string, unknown> | undefined

        return row ? rowsToMeta(db, [row])[0] ?? null : null
    }

    /** 获取下一个可用版本号 */
    static getNextVersion(chapterNumber: number): number {
        const db = getProjectDb()
        if (!db) return 1

        const row = db.prepare(`
      SELECT MAX(version) as maxVer FROM drafts WHERE chapter_number = ?
    `).get(chapterNumber) as { maxVer: number | null }

        return (row.maxVer ?? 0) + 1
    }

    /** 获取最大的已定稿章节号，如果没有则返回 0 */
    static getMaxFinalizedChapter(): number {
        const db = getProjectDb()
        if (!db) return 0
        const row = db.prepare(`
            SELECT MAX(chapter_number) as maxChapter
            FROM drafts
            WHERE status = 'finalized'
        `).get() as { maxChapter: number | null }
        return row?.maxChapter ?? 0
    }

    /** 更新草稿状态 */
    static updateStatus(id: number, status: string, wordCount?: number): void {
        const db = getProjectDb()
        if (!db) return
        const meta = DraftRepository.getMeta(id)
        if (!meta) return
        if (meta.status === 'finalized' && status !== 'finalized') {
            throw new Error('已定稿正文为不可变事实；如需再编辑，请创建新草稿或处理定稿冲突')
        }
        if (meta.status !== 'finalized' && status === 'finalized') {
            throw new Error('定稿必须通过原子定稿提交，不能单独更新草稿状态')
        }

        if (wordCount !== undefined) {
            db.prepare(`
        UPDATE drafts SET status = ?, word_count = ?, updated_at = datetime('now')
        WHERE id = ?
      `).run(status, wordCount, id)
        } else {
            db.prepare(`
        UPDATE drafts SET status = ?, updated_at = datetime('now')
        WHERE id = ?
      `).run(status, id)
        }
    }

    /** 更新草稿正文（同时更新 contents 表） */
    static updateContent(id: number, content: string, wordCount: number, changeSummary?: string): void {
        const meta = DraftRepository.getMeta(id)
        if (!meta) return
        if (meta.status === 'finalized') {
            throw new Error('已定稿正文为不可变事实；如需再编辑，请创建新草稿或处理定稿冲突')
        }

        ContentRepository.updateBody(meta.contentId, content)

        const db = getProjectDb()
        if (!db) return

        if (changeSummary !== undefined) {
            db.prepare(`
        UPDATE drafts SET word_count = ?, change_summary = ?, updated_at = datetime('now')
        WHERE id = ?
      `).run(wordCount, changeSummary.trim(), id)
            return
        }

        db.prepare(`
      UPDATE drafts SET word_count = ?, updated_at = datetime('now')
      WHERE id = ?
    `).run(wordCount, id)
    }

    static updateChangeSummary(id: number, changeSummary: string): void {
        const db = getProjectDb()
        if (!db) return
        db.prepare(`
      UPDATE drafts SET change_summary = ?, updated_at = datetime('now')
      WHERE id = ?
    `).run(changeSummary.trim(), id)
    }

    static markRecommended(id: number): DraftMeta {
        const db = getProjectDb()
        if (!db) throw new Error('[DraftRepository] 数据库未连接')
        const meta = DraftRepository.getMeta(id)
        if (!meta) throw new Error('草稿不存在')
        const tx = db.transaction(() => {
            db.prepare('UPDATE drafts SET recommended = 0 WHERE chapter_number = ?').run(meta.chapterNumber)
            db.prepare(`
        UPDATE drafts SET recommended = 1, updated_at = datetime('now')
        WHERE id = ?
      `).run(id)
        })
        tx()
        return DraftRepository.getMeta(id)!
    }

    static searchBodies(query: string, options: { includeAllVersions?: boolean; limit?: number } = {}): Array<{
        draftId: number
        chapterNumber: number
        version: number
        status: string
        recommended: boolean
        excerpt: string
    }> {
        const db = getProjectDb()
        if (!db) return []
        const needle = query.trim()
        if (!needle) return []
        const limit = Math.min(Math.max(options.limit ?? 20, 1), 50)
        const rows = db.prepare(`
      SELECT drafts.id AS draftId, drafts.chapter_number AS chapterNumber, drafts.version,
             drafts.status, drafts.recommended, contents.body
      FROM drafts
      JOIN contents ON contents.id = drafts.content_id
      WHERE drafts.status != 'archived'
      ORDER BY drafts.chapter_number ASC, drafts.version DESC
    `).all() as Array<{
            draftId: number
            chapterNumber: number
            version: number
            status: string
            recommended: number
            body: string
        }>

        const adoptedByChapter = new Map<number, number>()
        for (const row of rows) {
            const adopted = DraftRepository.getAdoptedByChapter(row.chapterNumber)
            if (adopted) adoptedByChapter.set(row.chapterNumber, adopted.version)
        }

        const hits: Array<{
            draftId: number
            chapterNumber: number
            version: number
            status: string
            recommended: boolean
            excerpt: string
        }> = []
        const lowered = needle.toLocaleLowerCase()
        for (const row of rows) {
            if (!options.includeAllVersions && row.version !== adoptedByChapter.get(row.chapterNumber)) continue
            const body = row.body ?? ''
            const index = body.toLocaleLowerCase().indexOf(lowered)
            if (index < 0) continue
            const start = Math.max(0, index - 36)
            const end = Math.min(body.length, index + needle.length + 36)
            hits.push({
                draftId: row.draftId,
                chapterNumber: row.chapterNumber,
                version: row.version,
                status: row.status,
                recommended: Number(row.recommended) === 1,
                excerpt: `${start > 0 ? '…' : ''}${body.slice(start, end)}${end < body.length ? '…' : ''}`,
            })
            if (hits.length >= limit) break
        }
        return hits
    }

    /**
     * 启动页「最近写作」快照：最近编辑的章节、各章最新草稿总字数、
     * 已定稿章节数与正文摘录。只读一次少量行，不加载整本书。
     */
    static getLauncherSummary(): Omit<RecentProjectSnapshot, 'totalChapters'> | null {
        const db = getProjectDb()
        if (!db) return null

        const totals = db.prepare(`
          WITH latest AS (
            SELECT chapter_number, word_count, status,
                   ROW_NUMBER() OVER (PARTITION BY chapter_number ORDER BY version DESC) AS rn
            FROM drafts
          )
          SELECT COUNT(*) AS chapterCount,
                 COALESCE(SUM(word_count), 0) AS totalWords,
                 COALESCE(SUM(CASE WHEN status = 'finalized' THEN 1 ELSE 0 END), 0) AS finalizedChapters
          FROM latest
          WHERE rn = 1
        `).get() as { chapterCount: number; totalWords: number; finalizedChapters: number } | undefined

        if (!totals || totals.chapterCount === 0) return null

        const last = db.prepare(`
          SELECT drafts.chapter_number AS chapterNumber,
                 drafts.content_id AS contentId,
                 finalization_outbox.chapter_title AS chapterTitle
          FROM drafts
          LEFT JOIN finalization_outbox ON finalization_outbox.draft_id = drafts.id
          ORDER BY drafts.updated_at DESC, drafts.id DESC
          LIMIT 1
        `).get() as { chapterNumber: number; contentId: number; chapterTitle: string | null } | undefined

        if (!last) return null

        const body = ContentRepository.getBody(last.contentId) ?? ''
        const excerpt = recentProjectExcerpt(body)

        return {
            lastChapterNumber: last.chapterNumber,
            lastChapterTitle: last.chapterTitle?.trim() || undefined,
            totalWords: totals.totalWords,
            finalizedChapters: totals.finalizedChapters,
            ...(excerpt ? { excerpt } : {}),
        }
    }

    /** 删除草稿（级联删除 revisions/reviews，但 contents 需手动清理） */
    static delete(id: number): void {
        const db = getProjectDb()
        if (!db) return

        db.transaction(() => {
            // 状态必须与 DELETE 位于同一权威事务；菜单打开时的 renderer 状态
            // 不能授权删除在确认期间已经定稿的事实。
            const target = db.prepare(`
              SELECT status, content_id FROM drafts WHERE id = ?
            `).get(id) as { status: string; content_id: number } | undefined
            if (!target) return
            if (target.status === 'finalized') {
                throw Object.assign(
                    new Error('草稿已定稿，请通过定稿删除入口清理正文及派生投影'),
                    { code: 'FINALIZED_DRAFT_DELETE_REQUIRED' as const },
                )
            }

            db.prepare('DELETE FROM drafts WHERE id = ?').run(id)

            // 【DB 迁移备注】：如果 contents.id 仍被 revision 或 review 引用，
            // SQLite 外键约束会阻止删除；此处保留原有孤立内容兼容策略。
            try { ContentRepository.delete(target.content_id) } catch { /* 被外键保护 */ }
        })()
    }

    /** 清空所有生成正文与派生产物，不删除角色卡或项目配置 */
    static clearAll(): void {
        const db = getProjectDb()
        if (!db) throw new Error('[DraftRepository] 数据库未连接')

        const tx = db.transaction(() => {
            // 旧版作者原稿导入的幂等回执（功能已下线，仅清理历史记录）
            IdempotencyRepository.deleteScope(IDEMPOTENCY_SCOPES.finalizedDraftImport)
            db.prepare('DELETE FROM post_process_steps').run()
            db.prepare('DELETE FROM post_process_runs').run()
            db.prepare('DELETE FROM reviews').run()
            db.prepare('DELETE FROM revisions').run()
            db.prepare('DELETE FROM drafts').run()
            db.prepare('DELETE FROM contents').run()
            db.prepare('DELETE FROM summary_snapshots').run()
        })

        tx()
    }
}
