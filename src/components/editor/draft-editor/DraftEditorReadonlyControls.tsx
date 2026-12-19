import { Wrench } from 'lucide-react'

import type { DraftStatus } from '../../../shared/draft-status'
import { useI18n } from '../../i18n/use-i18n'
import { Button } from '../../ui/Button'
import type { DraftEditorMeta } from './draft-editor-model'

export interface DraftEditorReadonlyControlsProps {
  status: DraftStatus
  charCount: number
  finalizationPending: boolean
  isChapterBusy: boolean
  hasProcessFailure: boolean
  meta: DraftEditorMeta | null
  onRetryManuscript: () => void
  onContinueFinalize: () => void
}

/** 工具栏右区（已定稿/归档只读）：字数、只读提示、实体稿重试与继续未完成的定稿。 */
export function DraftEditorReadonlyControls({
  status,
  charCount,
  finalizationPending,
  isChapterBusy,
  hasProcessFailure,
  meta,
  onRetryManuscript,
  onContinueFinalize,
}: DraftEditorReadonlyControlsProps) {
  const { text, locale } = useI18n()

  return (
    <div className="flex items-center gap-2 flex-shrink-0">
      {charCount > 0 && (
        <span className="text-xs tabular-nums" style={{ color: 'var(--color-text-muted)' }}>
          {text(`${charCount.toLocaleString(locale)} 字`, `${charCount.toLocaleString(locale)} words`)}
        </span>
      )}
      <span className="text-xs" style={{ color: 'var(--color-text-muted)' }}>
        {status === 'finalized'
          ? text('已定稿（只读）', 'Finalized (read-only)')
          : text('已归档（只读）', 'Archived (read-only)')}
      </span>
      {finalizationPending && (
        <Button
          variant="outline"
          size="sm"
          onClick={onRetryManuscript}
          title={text('定稿已提交、实体稿待发布；只重试已提交的发布记录', 'Finalization is submitted and the manuscript is pending publication. Retry only the submitted publication.')}
        >
          <Wrench size={11} />
          {text('重试实体稿', 'Retry manuscript')}
        </Button>
      )}
      {/* 已定稿 → 有失败项时从同一个定稿入口继续 */}
      {status === 'finalized' && meta && hasProcessFailure && (
        <Button
          variant="outline"
          size="sm"
          onClick={onContinueFinalize}
          disabled={isChapterBusy}
          title={text('继续执行定稿中失败的后处理步骤（角色卡、知识库等）', 'Continue the failed post-processing steps of finalization, such as character cards and knowledge indexing')}
        >
          <Wrench size={11} />
          {text('继续定稿', 'Continue finalization')}
        </Button>
      )}
    </div>
  )
}
