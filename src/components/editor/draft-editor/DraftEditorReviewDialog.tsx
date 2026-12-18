import { useState } from 'react'

import type { DraftMeta } from '../../../application/workflows/chapter-workflow'
import { REVIEW_DIMENSIONS, type ReviewDimensionKey } from '../../../shared/review-dimensions'
import { useI18n } from '../../i18n/use-i18n'
import { DraftActionConfirmDialog, type ReviewDimension } from '../DraftActionConfirmDialog'
import {
  createDefaultReviewDimensions,
  selectedReviewDimensionKeys,
  toggleReviewDimension,
} from './draft-editor-selection'

export interface DraftEditorReviewDialogProps {
  open: boolean
  meta: DraftMeta | null
  onClose: () => void
  onConfirm: (selectedDimensions: ReviewDimensionKey[]) => void
}

/**
 * AI 审稿确认弹窗：持有重点维度多选状态，确认时只把规范顺序的已选维度交给审稿请求。
 */
export function DraftEditorReviewDialog({
  open,
  meta,
  onClose,
  onConfirm,
}: DraftEditorReviewDialogProps) {
  const { text } = useI18n()
  const [reviewDims, setReviewDims] = useState<Record<ReviewDimensionKey, boolean>>(createDefaultReviewDimensions)
  // 审稿维度多选：维度定义收归 shared 层，与项目助手委派审稿共用同一组 key 与名称。
  const reviewDimensions: ReviewDimension[] = REVIEW_DIMENSIONS.map(d => ({
    key: d.key,
    label: text(d.label.zhCN, d.label.enUS),
  }))

  return (
    <DraftActionConfirmDialog
      open={open}
      meta={meta}
      reviewDims={reviewDims}
      reviewDimensions={reviewDimensions}
      onClose={onClose}
      onToggleReviewDim={(key) => setReviewDims(prev => toggleReviewDimension(prev, key))}
      onConfirm={() => onConfirm(selectedReviewDimensionKeys(reviewDims))}
    />
  )
}
