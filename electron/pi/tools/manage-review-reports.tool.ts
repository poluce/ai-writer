import type { AgentTool } from '@earendil-works/pi-agent-core'
import { Type } from 'typebox'

import { StringEnum } from './string-enum'
import { isProjectDatabaseOpen } from '../../database-lifecycle'
import { capturePiProjectContext } from '../project-context'
import { DraftRepository } from '../../repositories/draft-repository'
import {
  ReviewRepository,
  type ReviewFull,
  type ReviewMeta,
  type ReviewSummary,
} from '../../repositories/review-repository'
import type { RendererActionSink } from '../renderer-action'
import {
  parseHumanConfirmedReviewSnapshot,
  renderHumanConfirmedReviewBrief,
} from '../../../src/shared/human-confirmed-review'
import { parseReviewItemIndex, reviewItemId } from '../../../src/shared/review-item-id'
import { checkBookConsistency } from './project-record-ops'
import {
  REVIEW_ITEM_STATUSES,
  ReviewItemResolutionRepository,
  type ReviewItemStatus,
} from '../../repositories/review-item-resolution-repository'
import {
  writingLanguageText,
  type WritingLanguage,
} from '../../../src/shared/writing-language'

/**
 * 非破坏性审稿报告管理工具：列出报告元数据、读取报告正文、关闭已打开的 Tab。
 *
 * 报告正文以结构化 JSON 存在 reviews.content 里；读取动作让助手拿到与作者
 * 看板一致的摘要、问题清单与章节目标核验，避免绕过工具去翻数据库。
 * 删除是独立工具 delete_review_report 的职责。
 */
export const REVIEW_REPORT_ACTIONS = ['list', 'read', 'list_open', 'resolve_item', 'check_book', 'close'] as const

type ReviewReportAction = typeof REVIEW_REPORT_ACTIONS[number]

function resolveReviewReportAction(rawAction: string): ReviewReportAction {
  if (rawAction === 'close' || rawAction === '关闭' || rawAction === '收起') return 'close'
  if (rawAction === 'read' || rawAction === '读取' || rawAction === '查看') return 'read'
  if (rawAction === 'list_open' || rawAction === '未销项' || rawAction === '待处理') return 'list_open'
  if (rawAction === 'resolve_item' || rawAction === '销项' || rawAction === '标记处理') return 'resolve_item'
  if (rawAction === 'check_book' || rawAction === '全书核对' || rawAction === '跨章核对') return 'check_book'
  return 'list'
}

export function isManageReviewReportsWrite(params: Record<string, unknown>): boolean {
  return resolveReviewReportAction(String(params.action ?? 'list').toLowerCase().trim()) === 'resolve_item'
}

interface ReviewReportItem {
  itemId: string
  category: string
  severity: string
  description: string
  quote?: string
}

function extractReviewItems(full: ReviewFull): ReviewReportItem[] {
  if (full.kind === 'confirmation') {
    const snapshot = parseHumanConfirmedReviewSnapshot(full.content)
    return (snapshot?.items ?? []).map((item, index) => ({
      itemId: reviewItemId(index),
      category: item.category,
      severity: item.severity,
      description: item.description,
      quote: item.quote,
    }))
  }
  try {
    const parsed = JSON.parse(full.content) as unknown
    if (!isRecord(parsed) || !Array.isArray(parsed.items)) return []
    return parsed.items.filter(isRecord).map((item, index) => ({
      itemId: reviewItemId(index),
      category: typeof item.category === 'string' ? item.category : '',
      severity: typeof item.severity === 'string' ? item.severity : 'warning',
      description: typeof item.description === 'string' ? item.description : '',
      quote: typeof item.quote === 'string' ? item.quote : undefined,
    }))
  } catch {
    return []
  }
}

function resolutionStatusOf(reviewId: number, itemId: string): ReviewItemStatus {
  return ReviewItemResolutionRepository.listByReview(reviewId)
    .find(entry => entry.itemId === itemId)?.status ?? 'open'
}

function requireOpenProject(text: (zhCN: string, enUS: string) => string): void {
  if (!capturePiProjectContext()) {
    throw new Error(text(
      '未打开小说项目：capturePiProjectContext() 没有返回当前项目会话。',
      'No novel project is currently open: capturePiProjectContext() returned no project session.',
    ))
  }
  if (!isProjectDatabaseOpen()) {
    throw new Error(text(
      '项目数据库未初始化：isProjectDatabaseOpen() 为 false。',
      'Project database is not initialized: isProjectDatabaseOpen() is false.',
    ))
  }
}

function formatReviewLine(item: ReviewSummary, isEn: boolean): string {
  const adopted = DraftRepository.getAdoptedByChapter(item.chapterNumber)
  const stale = adopted && adopted.version !== item.draftVersion
  const adoptedNote = adopted
    ? (isEn
      ? ` · adopted v${adopted.version}${stale ? ' · stale vs adopted' : ''}`
      : ` · 当前采用 v${adopted.version}${stale ? ' · 相对采用版已过期' : ''}`)
    : ''
  return isEn
    ? `- Chapter ${item.chapterNumber} r${item.reviewIndex} (ID: ${item.id} · draft v${item.draftVersion}${adoptedNote} · created ${item.createdAt})`
    : `- 第 ${item.chapterNumber} 章 r${item.reviewIndex}（ID: ${item.id} · 草稿 v${item.draftVersion}${adoptedNote} · 创建于 ${item.createdAt}）`
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

function goalStatusLabel(status: string, isEn: boolean): string {
  if (status === 'completed') return isEn ? 'completed' : '已完成'
  if (status === 'unmet') return isEn ? 'unmet' : '未完成'
  return isEn ? 'unknown' : '待核实'
}

function formatReviewReport(
  full: ReviewFull,
  chapterNumber: number,
  draftVersion: number,
  isEn: boolean,
  language: WritingLanguage,
): string {
  const kindLabel = full.kind === 'confirmation'
    ? (isEn ? 'author confirmation snapshot' : '人工确认快照')
    : (isEn ? 'AI review' : 'AI 审稿')
  const lines: string[] = [
    isEn
      ? `### Review report (ID ${full.id} · Chapter ${chapterNumber} r${full.reviewIndex} · draft v${draftVersion} · ${kindLabel} · created ${full.createdAt})`
      : `### 审稿报告（ID ${full.id} · 第 ${chapterNumber} 章 r${full.reviewIndex} · 草稿 v${draftVersion} · ${kindLabel} · 创建于 ${full.createdAt}）`,
  ]
  if (full.sourceReviewId !== null) {
    lines.push(isEn ? `Source review: ${full.sourceReviewId}` : `来源审稿：${full.sourceReviewId}`)
  }

  if (full.kind === 'confirmation') {
    const snapshot = parseHumanConfirmedReviewSnapshot(full.content)
    lines.push('')
    if (snapshot) {
      lines.push(isEn ? '### Confirmed checklist' : '### 作者确认的修稿清单')
      lines.push(renderHumanConfirmedReviewBrief(snapshot, language))
    } else {
      lines.push(isEn
        ? 'The confirmation snapshot could not be parsed; returning the raw body:'
        : '确认快照无法解析；以下为原文：')
      lines.push('')
      lines.push('```')
      lines.push(full.content)
      lines.push('```')
    }
    return lines.join('\n')
  }

  let parsed: unknown = null
  try {
    parsed = JSON.parse(full.content)
  } catch {
    parsed = null
  }
  if (!isRecord(parsed)) {
    lines.push('')
    lines.push(isEn
      ? 'The stored body is not structured JSON; returning it verbatim:'
      : '报告正文不是结构化 JSON，按原文返回：')
    lines.push('')
    lines.push('```')
    lines.push(full.content)
    lines.push('```')
    return lines.join('\n')
  }

  const summary = typeof parsed.summary === 'string' ? parsed.summary : ''
  const items = extractReviewItems(full)
  lines.push('')
  lines.push(`${isEn ? 'Summary' : '摘要'}：${summary || (isEn ? '(none)' : '（无）')}`)
  lines.push(`${isEn ? `Items (${items.length})` : `问题清单（${items.length} 条）`}：`)
  items.forEach((item) => {
    const status = resolutionStatusOf(full.id, item.itemId)
    lines.push(`${item.itemId}. [${item.severity}] ${item.category} · ${status}`)
    lines.push(`   ${isEn ? 'Details' : '描述'}：${item.description}`)
    if (item.quote?.trim()) {
      lines.push(`   ${isEn ? 'Quote' : '原文引用'}：「${item.quote}」`)
    }
  })

  const rawGoalReview = parsed.goalReview ?? parsed.goalReviews
  if (isRecord(rawGoalReview) && Array.isArray(rawGoalReview.items) && rawGoalReview.items.length > 0) {
    lines.push('')
    lines.push(isEn ? 'Chapter goals:' : '章节目标核验：')
    for (const goal of rawGoalReview.items.filter(isRecord)) {
      const id = typeof goal.id === 'string' ? goal.id : ''
      const status = typeof goal.status === 'string' ? goal.status : 'unknown'
      lines.push(`- ${id} · ${goalStatusLabel(status, isEn)}`)
      if (typeof goal.description === 'string' && goal.description.trim()) {
        lines.push(`  ${isEn ? 'Reason' : '依据'}：${goal.description}`)
      }
      const evidence = Array.isArray(goal.evidence) ? goal.evidence.filter(isRecord) : []
      for (const entry of evidence) {
        if (typeof entry.quote === 'string' && entry.quote.trim()) {
          lines.push(`  ${isEn ? 'Evidence' : '证据'}：「${entry.quote}」`)
        }
      }
    }
  }

  const confirmation = ReviewRepository.getLatestConfirmation(full.id)
  lines.push('')
  if (confirmation) {
    const confirmedSnapshot = parseHumanConfirmedReviewSnapshot(confirmation.content)
    if (confirmedSnapshot) {
      lines.push(isEn
        ? `### Author-confirmed checklist (snapshot ID ${confirmation.id})`
        : `### 作者已确认的修稿清单（确认快照 ID ${confirmation.id}）`)
      lines.push(renderHumanConfirmedReviewBrief(confirmedSnapshot, language))
    } else {
      lines.push(isEn
        ? 'A confirmation snapshot exists but could not be parsed; use the full report above.'
        : '存在确认快照但无法解析；请以完整报告为准。')
    }
  } else {
    lines.push(isEn
      ? 'The author has not confirmed this checklist yet; treat the full report above as reference and ask the author to confirm before revising.'
      : '作者尚未确认这份清单；以上完整报告仅作参考，修稿前请先请作者确认。')
  }

  return lines.join('\n')
}

function resolveReviewForRead(
  reviewId: number | undefined,
  draftId: number | undefined,
  chapterNumber: number | undefined,
  text: (zhCN: string, enUS: string) => string,
): ReviewFull {
  let meta: ReviewMeta | null = null
  if (reviewId !== undefined) {
    meta = ReviewRepository.getMeta(reviewId)
  } else {
    const summaries = chapterNumber !== undefined
      ? ReviewRepository.listSummaries({ chapterNumber })
      : draftId !== undefined
        ? ReviewRepository.listSummaries({ draftId })
        : []
    meta = summaries.at(-1) ?? null
  }
  if (!meta) {
    throw new Error(text(
      `没有找到匹配的审稿报告。请求 review_id=${reviewId ?? '无'}，chapter_number=${chapterNumber ?? '无'}，draft_id=${draftId ?? '无'}。当前可用报告：${ReviewRepository.listSummaries().map(item => `ID ${item.id} / 第${item.chapterNumber}章`).join('、') || '无'}。`,
      `No matching review report was found. Requested review_id=${reviewId ?? 'none'}, chapter_number=${chapterNumber ?? 'none'}, draft_id=${draftId ?? 'none'}. Available reports: ${ReviewRepository.listSummaries().map(item => `ID ${item.id} / chapter ${item.chapterNumber}`).join(', ') || 'none'}.`,
    ))
  }
  const full = ReviewRepository.getFull(meta.id)
  if (!full) {
    throw new Error(text(
      isProjectDatabaseOpen()
        ? `审稿报告 ${meta.id} 的正文读取失败：报告元数据存在，但完整记录已不在数据库中。`
        : `审稿报告 ${meta.id} 的正文读取失败：项目数据库当前未打开。`,
      isProjectDatabaseOpen()
        ? `The body of review report ${meta.id} could not be read: metadata exists, but the full record is no longer in the database.`
        : `The body of review report ${meta.id} could not be read: the project database is not open.`,
    ))
  }
  return full
}

export interface ManageReviewReportsToolOptions {
  readOnly?: boolean
}

export function createManageReviewReportsTool(
  language: WritingLanguage,
  rendererAction: RendererActionSink,
  options: ManageReviewReportsToolOptions = {},
): AgentTool<ReturnType<typeof buildSchema>> {
  const isEn = language === 'en-US'
  const text = (zhCN: string, enUS: string) => writingLanguageText(language, zhCN, enUS)
  const schema = buildSchema(language)

  return {
    name: 'manage_review_reports',
    label: 'Manage Review Reports',
    description: isEn
      ? 'Review report manager: list/read reports, list unresolved items, mark an item fixed/still_open/wont_fix against a later draft, and close open report tabs. Use delete_review_report to permanently delete a report.'
      : '审稿报告管理工具：列出/读取报告、列出尚未销项的问题、按后续草稿把条目标记为已修复/仍在/不修，以及关闭已打开的报告 Tab。永久删除报告请使用 delete_review_report。',
    parameters: schema,
    isWriteOperation: isManageReviewReportsWrite,
    execute: async (_id, params) => {
      requireOpenProject(text)

      const action = resolveReviewReportAction(String(params.action ?? 'list').toLowerCase().trim())
      if (options.readOnly && action === 'resolve_item') {
        throw new Error(text(
            '当前助手只能读取审稿报告，不能销项。',
            'This assistant can only read review reports and cannot resolve items.',
        ))
      }
      const reviewId = params.review_id
      const draftId = params.draft_id
      const chapterNumber = params.chapter_number

      if (action === 'list') {
        const reports = ReviewRepository.listSummaries({ reviewId, draftId, chapterNumber })
        if (reports.length === 0) {
          return {
            content: [{ type: 'text', text: text(
              '当前项目没有匹配的审稿报告。',
              'No matching review reports in the current project.',
            ) }],
            details: { action, total: 0, reports: [] },
          }
        }

        const lines: string[] = [
          text(
            `### 审稿报告清单（共 ${reports.length} 份）：\n`,
            `### Review Reports (${reports.length} total):\n`,
          ),
        ]
        for (const item of reports) lines.push(formatReviewLine(item, isEn))

        return {
          content: [{ type: 'text', text: lines.join('\n') }],
          details: { action, total: reports.length, reports },
        }
      }

      if (action === 'check_book') {
        const items = checkBookConsistency()
        if (items.length === 0) {
          return {
            content: [{ type: 'text', text: text(
              '全书核对没有发现待确认矛盾。已对照登记表、同一对象的跨章数量和角色称呼。若登记表为空，请先 seed_records 或 append_ledger，再重新核对。',
              'Book-wide check found no pending contradictions. Ledger values, same-object counts, and character titles were compared. If the ledger is empty, seed_records or append_ledger first, then check again.',
            ) }],
            details: { ok: true, empty: true, action, items: [] },
          }
        }
        return {
          content: [{ type: 'text', text: [
            text(`### 全书待确认矛盾（${items.length} 条）`, `### Book-wide pending contradictions (${items.length})`),
            text('这些只是待确认项，不会自动改事实。', 'These are pending items only; facts are not changed automatically.'),
            ...items.map(item => `- [${item.kind}] ${item.subject} · ${item.detail} · ${item.excerpt}`),
          ].join('\n') }],
          details: { ok: true, action, total: items.length, items },
        }
      }

      if (action === 'list_open') {
        const reports = ReviewRepository.listSummaries({ reviewId, draftId, chapterNumber })
          .filter(item => item.kind !== 'confirmation')
        const openItems: Array<Record<string, unknown>> = []
        const lines: string[] = []
        for (const report of reports) {
          const full = ReviewRepository.getFull(report.id)
          if (!full) continue
          for (const item of extractReviewItems(full)) {
            const status = resolutionStatusOf(full.id, item.itemId)
            if (status === 'fixed' || status === 'wont_fix') continue
            openItems.push({
              reviewId: full.id,
              chapterNumber: report.chapterNumber,
              itemId: item.itemId,
              status,
              severity: item.severity,
              description: item.description,
            })
            const adopted = DraftRepository.getAdoptedByChapter(report.chapterNumber)
            const versionNote = adopted
              ? text(
                ` · 报告基于 v${report.draftVersion} · 当前采用 v${adopted.version}`,
                ` · report on v${report.draftVersion} · adopted v${adopted.version}`,
              )
              : ''
            lines.push(text(
              `- 报告 ${full.id} 第 ${report.chapterNumber} 章 ${item.itemId} [${item.severity}] ${status}${versionNote}：${item.description}`,
              `- Report ${full.id} chapter ${report.chapterNumber} ${item.itemId} [${item.severity}] ${status}${versionNote}: ${item.description}`,
            ))
          }
        }
        return {
          content: [{ type: 'text', text: lines.length === 0
            ? text('当前没有尚未销项的审稿问题。', 'There are no unresolved review items.')
            : `${text('### 尚未销项的审稿问题', '### Unresolved review items')}\n${lines.join('\n')}` }],
          details: { action, total: openItems.length, items: openItems },
        }
      }

      if (action === 'resolve_item') {
        const full = resolveReviewForRead(reviewId, draftId, chapterNumber, text)
        const itemId = String(params.item_id ?? '').trim()
        const status = String(params.item_status ?? '').trim() as ReviewItemStatus
        const items = extractReviewItems(full)
        const itemIndex = parseReviewItemIndex(itemId)
        if (itemIndex === null || !items[itemIndex]) {
          throw new Error(text(
            'resolve_item 需要有效的 item_id，例如 item-1。可先 read 报告查看条目编号。',
            'resolve_item requires a valid item_id such as item-1. Read the report first to see item IDs.',
          ))
        }
        if (!REVIEW_ITEM_STATUSES.includes(status) || status === 'open') {
          throw new Error(text(
            'item_status 必须是 fixed、still_open 或 wont_fix',
            'item_status must be fixed, still_open, or wont_fix',
          ))
        }
        const checkedDraftId = params.checked_draft_id ?? draftId
        if (checkedDraftId !== undefined) {
          const checked = DraftRepository.getMeta(checkedDraftId)
          if (!checked) {
            throw new Error(text(
              `核对草稿不存在：checked_draft_id=${checkedDraftId}。`,
              `The checked draft was not found: checked_draft_id=${checkedDraftId}.`,
            ))
          }
        }
        const saved = ReviewItemResolutionRepository.upsert({
          reviewId: full.id,
          itemId,
          status,
          checkedDraftId: checkedDraftId ?? null,
          evidence: params.evidence,
          note: params.note,
        })
        return {
          content: [{ type: 'text', text: text(
            `已将审稿报告 ${full.id} 的 ${itemId} 标记为 ${status}。`,
            `Marked review report ${full.id} ${itemId} as ${status}.`,
          ) }],
          details: { action, resolution: saved },
        }
      }

      if (action === 'read') {
        const full = resolveReviewForRead(reviewId, draftId, chapterNumber, text)
        const draft = DraftRepository.getMeta(full.baseDraftId)
        const targetChapter = draft?.chapterNumber ?? chapterNumber ?? 0
        const draftVersion = draft?.version ?? 0
        return {
          content: [{ type: 'text', text: formatReviewReport(full, targetChapter, draftVersion, isEn, language) }],
          details: {
            action,
            reviewId: full.id,
            chapterNumber: targetChapter,
            draftVersion,
            reviewIndex: full.reviewIndex,
            kind: full.kind,
            sourceReviewId: full.sourceReviewId,
            content: full.content,
            ...(full.kind === 'review'
              ? { confirmedReviewId: ReviewRepository.getLatestConfirmation(full.id)?.id ?? null }
              : {}),
          },
        }
      }

      if (reviewId !== undefined) {
        const meta = ReviewRepository.getMeta(reviewId)
        if (!meta) {
          throw new Error(text(
            `未找到 ID 为 ${reviewId} 的审稿报告。当前可用报告：${ReviewRepository.listSummaries().map(item => `ID ${item.id}`).join('、') || '无'}。`,
            `Review report with ID ${reviewId} was not found. Available reports: ${ReviewRepository.listSummaries().map(item => `ID ${item.id}`).join(', ') || 'none'}.`,
          ))
        }
        const targetChapter = chapterNumber
          ?? DraftRepository.getMeta(meta.baseDraftId)?.chapterNumber
        await rendererAction({
          type: 'close_editor_tab',
          target: 'review-report',
          reviewId,
          ...(targetChapter === undefined ? {} : { chapterNumber: targetChapter }),
        })
        return {
          content: [{ type: 'text', text: targetChapter === undefined
            ? text(
              `已关闭审稿报告（ID: ${reviewId}）的 Tab。`,
              `Closed the review report tab (ID: ${reviewId}).`,
            )
            : text(
              `已关闭第 ${targetChapter} 章审稿报告 r${meta.reviewIndex}（ID: ${reviewId}）的 Tab。`,
              `Closed the Chapter ${targetChapter} review report r${meta.reviewIndex} tab (ID: ${reviewId}).`,
            ) }],
          details: {
            action,
            reviewId,
            reviewIndex: meta.reviewIndex,
            ...(targetChapter === undefined ? {} : { chapterNumber: targetChapter }),
          },
        }
      }

      if (chapterNumber === undefined) {
        throw new Error(text(
          'close 操作必须提供 review_id 或 chapter_number。',
          'close requires either review_id or chapter_number.',
        ))
      }

      await rendererAction({ type: 'close_editor_tab', target: 'review-report', chapterNumber })
      return {
        content: [{ type: 'text', text: text(
          `已关闭第 ${chapterNumber} 章的审稿报告 Tab。`,
          `Closed the review report tabs for Chapter ${chapterNumber}.`,
        ) }],
        details: { action, chapterNumber },
      }
    },
  }
}

function buildSchema(language: WritingLanguage) {
  const text = (zhCN: string, enUS: string) => writingLanguageText(language, zhCN, enUS)
  return Type.Object({
    action: Type.Optional(StringEnum(REVIEW_REPORT_ACTIONS, {
      description: text(
        '操作类型："list" 列出审稿报告；"read" 读取报告正文；"list_open" 列出尚未销项的问题；"resolve_item" 按后续草稿标记条目；"check_book" 全书待确认矛盾；"close" 关闭已打开的审稿报告 Tab。',
        'Operation: "list", "read", "list_open", "resolve_item", "check_book" (same-object book-wide pending contradictions), or "close".',
      ),
    })),
    item_id: Type.Optional(Type.String({
      description: text('审稿条目 ID，例如 item-1。resolve_item 必填。', 'Review item ID such as item-1. Required for resolve_item.'),
    })),
    item_status: Type.Optional(StringEnum(['fixed', 'still_open', 'wont_fix'] as const, {
      description: text('resolve_item 的处理结果：fixed 已修复，still_open 仍在，wont_fix 不修。', 'Resolution for resolve_item: fixed, still_open, or wont_fix.'),
    })),
    checked_draft_id: Type.Optional(Type.Integer({
      minimum: 1,
      description: text('核对时所依据的草稿 ID。', 'Draft ID used when checking whether the item was fixed.'),
    })),
    evidence: Type.Optional(Type.String({
      description: text('销项证据，例如当前稿中对应的新句子。', 'Evidence for the resolution, such as the replacement sentence in the current draft.'),
    })),
    note: Type.Optional(Type.String({
      description: text('销项备注。', 'Optional resolution note.'),
    })),
    review_id: Type.Optional(Type.Integer({
      minimum: 1,
      description: text(
        '审稿报告数据库 ID（list 过滤 / read 精确读取 / close 定位均可使用）。',
        'Review report database ID (used for filtering with list, reading with read, or targeting with close).',
      ),
    })),
    draft_id: Type.Optional(Type.Integer({
      minimum: 1,
      description: text(
        '草稿版本 ID：list 时只列出该草稿派生的审稿报告；read 时读取该草稿最新一份报告。',
        'Draft version ID: list only review reports derived from that draft; read the latest report for that draft.',
      ),
    })),
    chapter_number: Type.Optional(Type.Integer({
      minimum: 1,
      description: text(
        '章节序号：list/close 该章报告；read 时读取该章最新一份报告。',
        'Chapter number: list or close reports for that chapter; read the latest report for that chapter.',
      ),
    })),
  })
}
