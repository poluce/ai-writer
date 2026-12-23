import { BadgeCheck, FileStack, FileText, Pencil, Save, Search, Sparkles, Wrench } from 'lucide-react'

import type { EditorTab } from '../../../shared/contracts/editor-tab'
import type { DraftStatus } from '../../../shared/draft-status'
import { useI18n } from '../../i18n/use-i18n'
import { Button } from '../../ui/Button'
import { HoverTip } from '../../ui/HoverTip'
import { draftStatusColor, formatDraftStatusLabel } from './draft-editor-model'

export interface DraftEditorActionsProps {
  status: DraftStatus
  charCount: number
  isDirty: boolean
  saving: boolean
  finalizationPending: boolean
  finalizationConflict: EditorTab['finalizationConflict']
  pendingRevisionCount: number
  aiDiffCount: number
  reviewCount: number
  annotationCount: number
  isChapterBusy: boolean
  onSave: () => void
  onRetryManuscript: () => void
  onOpenPendingRevision: () => void
  onScrollToDiff: () => void
  onOpenLatestReview: () => void
  onToggleAnnotations: () => void
  onOpenReview: () => void
  onFinalize: () => void
}

/** 工具栏右区（可编辑状态）：字数、保存、状态、待合并/审稿/标注与 AI 审稿、定稿入口。 */
export function DraftEditorActions({
  status,
  charCount,
  isDirty,
  saving,
  finalizationPending,
  finalizationConflict,
  pendingRevisionCount,
  aiDiffCount,
  reviewCount,
  annotationCount,
  isChapterBusy,
  onSave,
  onRetryManuscript,
  onOpenPendingRevision,
  onScrollToDiff,
  onOpenLatestReview,
  onToggleAnnotations,
  onOpenReview,
  onFinalize,
}: DraftEditorActionsProps) {
  const { text, locale } = useI18n()

  return (
    <div className="flex items-center gap-1.5 flex-shrink-0">
      {/* 字数 */}
      {charCount > 0 && (
        <span className="text-xs tabular-nums mr-1" style={{ color: 'var(--color-text-muted)' }}>
          {text(`${charCount.toLocaleString(locale)} 字`, `${charCount.toLocaleString(locale)} words`)}
        </span>
      )}

      {/* 未保存指示灯 */}
      {isDirty && (
        <HoverTip content={text('有未保存的修改', 'There are unsaved changes')}>
        <span
          className="w-1.5 h-1.5 rounded-full flex-shrink-0 mr-0.5"
          style={{ backgroundColor: 'var(--color-warning)' }}
        />
        </HoverTip>
      )}

      {/* 保存按钮 */}
      {isDirty && (
        <Button
          variant="outline"
          size="sm"
          onClick={onSave}
          disabled={saving}
          title={text('保存（⌘S）', 'Save (Ctrl+S)')}
        >
          <Save size={12} />
          {saving ? text('保存中...', 'Saving...') : text('保存', 'Save')}
        </Button>
      )}

      {/* 状态标签 */}
      <span
        className="text-[0.7rem] px-1.5 py-0.5 rounded flex-shrink-0"
        style={{
          backgroundColor: 'var(--color-hover)',
          color: draftStatusColor(status)}}
      >
        {formatDraftStatusLabel(status, text)}
      </span>

      {finalizationConflict && (
        <HoverTip content={text(
            '定稿完成事件没有覆盖这次编辑；请先处理本地后续修改与已定稿版本的差异。',
            'Finalization did not overwrite this edit. Resolve the difference between your later local changes and the finalized version first.',
          )}>
        <span
          className="text-[0.7rem] px-1.5 py-0.5 rounded flex-shrink-0"
          style={{ color: 'var(--color-warning-text)', backgroundColor: 'var(--color-hover)' }}
        >
          {text('已保留后续编辑', 'Later edits kept')}
        </span>
        </HoverTip>
      )}

      {finalizationPending && (
        <Button
          variant="outline"
          size="sm"
          onClick={onRetryManuscript}
          title={text('定稿已提交、实体稿待发布；只重试已提交的发布记录', 'Finalization is submitted and the manuscript is pending publication. Retry only the submitted publication.')}
        >
          <Wrench size={12} />
          {text('重试实体稿', 'Retry manuscript')}
        </Button>
      )}

      {/* Pending revisions */}
      {pendingRevisionCount > 0 && (
        <Button
          variant="outline"
          size="sm"
          onClick={onOpenPendingRevision}
          title={text('有待合并的修稿，点击打开三栏合并视图', 'Open the three-way merge view for pending revisions')}
        >
          <FileStack size={12} />
          {text(`待合并(${pendingRevisionCount})`, `Pending (${pendingRevisionCount})`)}
        </Button>
      )}

      {/* AI 草稿局部修改差异待合并 */}
      {aiDiffCount > 0 && (
        <Button
          variant="outline"
          size="sm"
          className="border-[var(--color-accent)] text-[var(--color-accent)] bg-[var(--color-accent)]/10 hover:bg-[var(--color-accent)]/20 animate-pulse font-medium"
          onClick={onScrollToDiff}
          title={text('AI 提议了正文修改，点击在正文中定位差异位置', 'AI proposed draft changes. Click to jump to the diff location.')}
        >
          <Sparkles size={12} />
          {text(`AI 修改待确认 (${aiDiffCount})`, `AI Diff (${aiDiffCount})`)}
        </Button>
      )}

      {/* Review report */}
      {reviewCount > 0 && (
        <Button
          variant="outline"
          size="sm"
          onClick={onOpenLatestReview}
          title={text('查看最新审稿报告', 'View the latest review report')}
        >
          <FileText size={12} />
          {text(`审稿报告(${reviewCount})`, `Review report (${reviewCount})`)}
        </Button>
      )}

      {annotationCount > 0 && (
        <Button
          variant="outline"
          size="sm"
          onClick={onToggleAnnotations}
          title={text('查看并删除本章的选区标注', 'View and delete passage notes for this chapter.')}
        >
          <Pencil size={12} />
          {text(`标注(${annotationCount})`, `Notes (${annotationCount})`)}
        </Button>
      )}

      {/* AI 审稿 */}
      <Button
        variant="ai"
        size="sm"
        onClick={onOpenReview}
        disabled={isChapterBusy}
        title={text('AI 审稿 — 交给审稿助手做只读审查，产出可勾选的审稿报告', 'AI review — hand off to the review assistant for a read-only audit and a confirmable report')}
      >
        <Search size={12} />
        {text('AI 审稿', 'AI review')}
      </Button>

      {/* 定稿 */}
      <Button
        variant="success"
        size="sm"
        onClick={onFinalize}
        disabled={isChapterBusy || !!finalizationConflict || finalizationPending}
        title={text('定稿 — 确认终稿并写入正文章节', 'Finalize — confirm the final draft and write it to the manuscript')}
      >
        <BadgeCheck size={12} />
        {text('定稿', 'Finalize')}
      </Button>
    </div>
  )
}
