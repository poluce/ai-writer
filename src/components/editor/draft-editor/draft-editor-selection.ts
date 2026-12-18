/**
 * 草稿编辑器内与选区引用、审稿维度相关的纯文本/选择变换。
 */
import type { Locale } from '../../../i18n/types'
import { REVIEW_DIMENSION_KEYS, formatReviewFocus, type ReviewDimensionKey } from '../../../shared/review-dimensions'
import type { I18nText } from '../../i18n/use-i18n'

/** 助手引用提示里展示的摘录上限；超出部分用省略号截断。 */
export const CITATION_QUOTE_SNIPPET_LENGTH = 24

export function formatCitationQuoteSnippet(quote: string): string {
  return `${quote.slice(0, CITATION_QUOTE_SNIPPET_LENGTH)}${quote.length > CITATION_QUOTE_SNIPPET_LENGTH ? '…' : ''}`
}

export function formatCitationAddedToast(quote: string, text: I18nText): string {
  const snippet = formatCitationQuoteSnippet(quote)
  return text(`已添加到助手输入框（${snippet}）`, `Added to the assistant (${snippet})`)
}

/** 审稿重点默认全选；顺序以 shared 里的维度定义为准。 */
export function createDefaultReviewDimensions(): Record<ReviewDimensionKey, boolean> {
  return Object.fromEntries(REVIEW_DIMENSION_KEYS.map(key => [key, true])) as Record<ReviewDimensionKey, boolean>
}

export function toggleReviewDimension(
  current: Readonly<Record<ReviewDimensionKey, boolean>>,
  key: ReviewDimensionKey,
): Record<ReviewDimensionKey, boolean> {
  return { ...current, [key]: !current[key] }
}

export function selectedReviewDimensionKeys(
  reviewDims: Readonly<Record<ReviewDimensionKey, boolean>>,
): ReviewDimensionKey[] {
  return REVIEW_DIMENSION_KEYS.filter(key => reviewDims[key])
}

export interface ReviewPromptInput {
  chapterNumber: number
  chapterTitle?: string
  draftId: number
  selectedDimensions: readonly ReviewDimensionKey[]
  locale: Locale
  text: I18nText
}

/** 审稿助手提示词与弹窗维度同源；未勾选任何维度时沿用「全部维度」语义。 */
export function buildReviewPrompt(input: ReviewPromptInput): string {
  const { chapterNumber, chapterTitle, draftId, selectedDimensions, locale, text } = input
  const focus = formatReviewFocus(selectedDimensions, locale)
  return text(
    `请审查第 ${chapterNumber} 章《${chapterTitle || '未命名'}》的草稿（draft_id: ${draftId}）。先读取最新草稿、本章蓝图与已定稿的连续性事实，再逐项审查；${focus}。每条问题引用原文，最后调用 submit_chapter_review 提交审稿报告。`,
    `Review the draft of Chapter ${chapterNumber} "${chapterTitle || 'Untitled'}" (draft_id: ${draftId}). Read the latest draft, this chapter's blueprint, and finalized continuity facts first and then review it. ${focus}. Quote the draft for each issue, and finish with submit_chapter_review.`,
  )
}
