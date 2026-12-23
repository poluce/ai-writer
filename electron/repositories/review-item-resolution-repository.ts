import { getProjectDb } from '../database'

export const REVIEW_ITEM_STATUSES = ['open', 'fixed', 'still_open', 'wont_fix'] as const
export type ReviewItemStatus = typeof REVIEW_ITEM_STATUSES[number]

export interface ReviewItemResolution {
  reviewId: number
  itemId: string
  status: ReviewItemStatus
  checkedDraftId: number | null
  evidence: string
  note: string
  updatedAt: string
}

function requireDb() {
  const db = getProjectDb()
  if (!db) throw new Error('项目数据库未打开')
  return db
}

function rowToResolution(row: Record<string, unknown>): ReviewItemResolution {
  return {
    reviewId: row.review_id as number,
    itemId: row.item_id as string,
    status: row.status as ReviewItemStatus,
    checkedDraftId: typeof row.checked_draft_id === 'number' ? row.checked_draft_id : null,
    evidence: typeof row.evidence === 'string' ? row.evidence : '',
    note: typeof row.note === 'string' ? row.note : '',
    updatedAt: row.updated_at as string,
  }
}

export class ReviewItemResolutionRepository {
  static listByReview(reviewId: number): ReviewItemResolution[] {
    return requireDb().prepare(`
      SELECT * FROM review_item_resolutions
      WHERE review_id = ?
      ORDER BY item_id ASC
    `).all(reviewId).map(row => rowToResolution(row as Record<string, unknown>))
  }

  static upsert(input: {
    reviewId: number
    itemId: string
    status: ReviewItemStatus
    checkedDraftId?: number | null
    evidence?: string
    note?: string
  }): ReviewItemResolution {
    const itemId = input.itemId.trim()
    if (!itemId) throw new Error('审稿条目 ID 不能为空')
    if (!REVIEW_ITEM_STATUSES.includes(input.status)) throw new Error('审稿条目状态无效')
    requireDb().prepare(`
      INSERT INTO review_item_resolutions (
        review_id, item_id, status, checked_draft_id, evidence, note, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, datetime('now'))
      ON CONFLICT(review_id, item_id) DO UPDATE SET
        status = excluded.status,
        checked_draft_id = excluded.checked_draft_id,
        evidence = excluded.evidence,
        note = excluded.note,
        updated_at = datetime('now')
    `).run(
      input.reviewId,
      itemId,
      input.status,
      input.checkedDraftId ?? null,
      (input.evidence ?? '').trim(),
      (input.note ?? '').trim(),
    )
    const row = requireDb().prepare(`
      SELECT * FROM review_item_resolutions WHERE review_id = ? AND item_id = ?
    `).get(input.reviewId, itemId) as Record<string, unknown>
    return rowToResolution(row)
  }
}
