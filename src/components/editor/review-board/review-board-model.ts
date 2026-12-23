import type { EditableReviewItem } from '../review-report-shared'
import type { ReviewSeverity } from '../review-annotations'

export const REVIEW_SEVERITY_ORDER: ReviewSeverity[] = ['error', 'warning', 'unknown', 'pass']

export const REVIEW_ANNOTATION_ACCENT: Record<ReviewSeverity, string> = {
  error: 'var(--color-error)',
  warning: 'var(--color-warning)',
  unknown: 'var(--color-info)',
  pass: 'var(--color-success)',
}

export const REVIEW_OVERVIEW = 'overview'

export function worstReviewSeverity(items: EditableReviewItem[]): ReviewSeverity {
  return REVIEW_SEVERITY_ORDER.find(severity => items.some(item => item.severity === severity)) ?? 'unknown'
}

export function reviewSortValue(item: EditableReviewItem): number {
  return REVIEW_SEVERITY_ORDER.indexOf(item.severity)
}
