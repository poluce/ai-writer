import { LocateFixed, Pencil, Plus, Quote, X } from 'lucide-react'

import type { ChapterGoalReview } from '../../../shared/chapter-goal-review'
import { cn } from '../../../lib/utils'
import { Button } from '../../ui/Button'
import { Input } from '../../ui/Input'
import { NativeSelect } from '../../ui/NativeSelect'
import { Textarea } from '../../ui/Textarea'
import { SEVERITY_META, severityCopy } from '../review-severity'
import { SeverityIcon } from '../ReviewSeverityBadge'
import {
  chapterGoalStatusLabel,
  normalizeSeverity,
  type EditableReviewItem,
} from '../review-report-shared'
import type { ReviewAnnotation } from '../review-annotations'
import type { ReviewBoardProps } from '../ReviewBoard'
import { REVIEW_ANNOTATION_ACCENT } from './review-board-model'
import { HoverTip } from '../../ui/HoverTip'

function DecisionToggle({
  item,
  text,
  onUpdateItem,
  onRemoveAuthorItem,
}: {
  item: EditableReviewItem
  text: ReviewBoardProps['text']
  onUpdateItem: ReviewBoardProps['onUpdateItem']
  onRemoveAuthorItem: ReviewBoardProps['onRemoveAuthorItem']
}) {
  const apply = item.decision === 'apply'
  const includeLabel = item.goalId || item.severity === 'unknown'
    ? text('明确纳入修稿', 'Explicitly include in revision')
    : text('恢复', 'Restore')

  return (
    <div className="flex items-center justify-between gap-2">
      <span className={cn('text-[0.7rem]', SEVERITY_META[item.severity].colorClass)}>
        {apply
          ? text('已纳入本次修稿', 'Included in this revision')
          : text('已忽略，不会传给模型', 'Ignored; not sent to the model')}
      </span>
      <div className="flex items-center gap-1">
        <Button
          variant="outline"
          size="sm"
          onClick={() => onUpdateItem(item.id, { decision: apply ? 'ignore' : 'apply' })}
        >
          {apply ? <X size={12} /> : <Plus size={12} />}
          {apply ? text('忽略', 'Ignore') : includeLabel}
        </Button>
        {item.origin === 'author' && (
          <Button
            variant="ghost"
            size="sm"
            title={text('移除人工问题', 'Remove author issue')}
            onClick={() => onRemoveAuthorItem(item.id)}
          >
            <X size={12} />
            {text('移除', 'Remove')}
          </Button>
        )}
      </div>
    </div>
  )
}

function GoalBlock({
  goal,
  text,
}: {
  goal: ChapterGoalReview['items'][number]
  text: ReviewBoardProps['text']
}) {
  return (
    <div
      className="space-y-1 text-[0.7rem]"
      aria-label={text('本章目标与证据', 'Chapter goal and evidence')}
      style={{ color: 'var(--color-text-secondary)' }}
    >
      <p className="font-medium" style={{ color: 'var(--color-text)' }}>
        {text('本章目标：', 'Chapter goal: ')}
        {goal.text}
        {' — '}
        {chapterGoalStatusLabel(goal.status, text)}
      </p>
      {goal.evidence.map((evidence, index) => (
        <blockquote
          key={index}
          style={{
            borderLeft: '2px solid var(--color-border)',
            paddingLeft: 8,
            color: 'var(--color-text-muted)',
          }}
        >
          <Quote size={10} className="mr-1 inline opacity-60" />
          {evidence.quote}
        </blockquote>
      ))}
      {goal.evidence.length === 0 && (
        <p style={{ color: 'var(--color-text-muted)' }}>
          {text('暂无可定位正文证据', 'No locatable chapter evidence')}
        </p>
      )}
    </div>
  )
}

export function ReviewBoardCard({
  item,
  goal,
  annotation,
  selected,
  editingChecklist,
  expanded,
  onToggleExpanded,
  text,
  onSelectItem,
  onUpdateItem,
  onRemoveAuthorItem,
}: {
  item: EditableReviewItem
  goal?: ChapterGoalReview['items'][number]
  annotation?: ReviewAnnotation
  selected: boolean
  editingChecklist: boolean
  expanded: boolean
  onToggleExpanded: () => void
  text: ReviewBoardProps['text']
  onSelectItem: ReviewBoardProps['onSelectItem']
  onUpdateItem: ReviewBoardProps['onUpdateItem']
  onRemoveAuthorItem: ReviewBoardProps['onRemoveAuthorItem']
}) {
  const meta = SEVERITY_META[item.severity]
  const copy = severityCopy(item.severity, text)
  const isPass = item.severity === 'pass'
  const isEmptyAuthorIssue = item.origin === 'author' && !item.description.trim()
  const editable = editingChecklist && !isPass

  const handleCardClick = (event: React.MouseEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement
    if (target.closest('button, input, textarea, select, label, a')) return
    onSelectItem(item.id)
  }

  return (
    <div
      data-review-item={item.id}
      aria-current={selected ? 'true' : undefined}
      className={`rounded-md border text-xs leading-relaxed transition-colors${selected ? ' cursor-default' : ' cursor-pointer'}`}
      style={{
        borderColor: selected ? 'var(--color-accent)' : 'var(--color-border)',
        boxShadow: selected
          ? '0 0 0 1px var(--color-accent), var(--shadow-sm)'
          : 'var(--shadow-sm)',
        backgroundColor: 'var(--color-raised)',
        padding: '9px 11px 10px',
        marginBottom: 8,
      }}
      onClick={handleCardClick}
    >
      <div className="flex items-center gap-1.5">
        <SeverityIcon severity={item.severity} />
        <span className="truncate text-xs font-semibold" style={{ color: 'var(--color-text)' }}>
          {item.category}
        </span>
        <span className={`flex-shrink-0 rounded-full border px-1.5 text-[0.65rem] ${meta.bgClass} ${meta.colorClass} ${meta.borderClass}`}>
          {copy.label}
        </span>
        <div className="ml-auto flex flex-shrink-0 items-center gap-0.5">
          {annotation && (
            <HoverTip content={text(`正文批注 #${annotation.number}`, `Annotation #${annotation.number}`)}>
            <span
              style={{ fontFamily: 'var(--font-mono)', fontSize: 9.5, color: 'var(--color-text-muted)', marginRight: 2 }}
            >
              #{annotation.number}
            </span>
            </HoverTip>
          )}
          {annotation && (
            <HoverTip content={text('定位原文', 'Locate in draft')}>
            <button
              type="button"
              className="icon-btn"
              aria-label={text('定位原文', 'Locate in draft')}
              onClick={event => {
                event.stopPropagation()
                onSelectItem(item.id)
              }}
              style={{ width: 18, height: 18, border: 'none', background: 'transparent', cursor: 'pointer', color: 'var(--color-text-muted)' }}
            >
              <LocateFixed size={11} />
            </button>
            </HoverTip>
          )}
          {editable && (
            <HoverTip content={expanded ? text('收起编辑', 'Collapse editor') : text('编辑这一条', 'Edit finding')}>
            <button
              type="button"
              className="icon-btn"
              aria-label={expanded ? text('收起编辑', 'Collapse editor') : text('编辑这一条', 'Edit finding')}
              onClick={event => {
                event.stopPropagation()
                onToggleExpanded()
              }}
              style={{
                width: 18,
                height: 18,
                border: 'none',
                background: 'transparent',
                cursor: 'pointer',
                color: expanded ? 'var(--color-accent)' : 'var(--color-text-muted)',
              }}
            >
              <Pencil size={11} />
            </button>
            </HoverTip>
          )}
        </div>
      </div>

      {goal && (
        <div style={{ marginTop: 6 }}>
          <GoalBlock goal={goal} text={text} />
        </div>
      )}

      <div style={{ marginTop: 6 }}>
        <span style={{ color: 'var(--color-text-secondary)' }}>{item.description}</span>
        {!editable && (
          <span className={`ml-2 text-[0.65rem] opacity-70 ${meta.colorClass}`}>
            [{copy.actionLabel}]
          </span>
        )}
      </div>

      {item.quote && (
        <div
          className="text-[0.7rem] italic"
          style={{
            marginTop: 6,
            borderLeft: `2px solid ${REVIEW_ANNOTATION_ACCENT[item.severity]}`,
            paddingLeft: 8,
            color: 'var(--color-text-muted)',
          }}
        >
          <Quote size={10} className="mr-1 inline opacity-60" />
          {item.quote}
        </div>
      )}

      {item.sourceChapter && (
        <p className="text-[0.7rem]" style={{ color: 'var(--color-text-muted)', marginTop: 4 }}>
          {text(`来源：第${item.sourceChapter}章`, `Source: Chapter ${item.sourceChapter}`)}
        </p>
      )}

      {editable && (
        <div className="space-y-2" style={{ display: expanded ? 'block' : 'none', marginTop: 8 }}>
          <div className="grid gap-2" style={{ gridTemplateColumns: 'minmax(0, 1fr) 112px' }}>
            <Input
              aria-label={text('问题分类', 'Issue category')}
              value={item.category}
              onChange={event => onUpdateItem(item.id, { category: event.target.value })}
            />
            <NativeSelect
              aria-label={text('严重程度', 'Severity')}
              value={item.severity}
              onChange={event => {
                const severity = normalizeSeverity(event.target.value)
                onUpdateItem(item.id, {
                  severity,
                  ...(severity === 'unknown' ? { decision: 'ignore' } : {}),
                })
              }}
            >
              <option value="error">{text('严重问题', 'Critical issue')}</option>
              <option value="warning">{text('改进建议', 'Improvement')}</option>
              <option value="unknown">{text('待核实', 'Needs verification')}</option>
            </NativeSelect>
          </div>
          <Textarea
            className="min-h-[52px]"
            aria-label={text('审稿问题', 'Review issue')}
            aria-invalid={isEmptyAuthorIssue || undefined}
            aria-describedby={isEmptyAuthorIssue ? `author-issue-hint-${item.id}` : undefined}
            value={item.description}
            placeholder={item.origin === 'author'
              ? text('请填写需要纳入本次修稿的具体问题', 'Describe the specific issue to include in this revision')
              : undefined}
            onChange={event => onUpdateItem(item.id, { description: event.target.value })}
          />
          {isEmptyAuthorIssue && (
            <p id={`author-issue-hint-${item.id}`} className="text-[0.7rem]" style={{ color: 'var(--color-warning-text)' }}>
              {text('请填写具体问题，或移除这一项。', 'Describe the issue, or remove this item.')}
            </p>
          )}
          <Input
            aria-label={text('相关原文（可选）', 'Related text (optional)')}
            value={item.quote ?? ''}
            placeholder={text('相关原文（可选）', 'Related text (optional)')}
            onChange={event => onUpdateItem(item.id, { quote: event.target.value })}
          />
        </div>
      )}

      {editable && (
        <div style={{ marginTop: 8 }}>
          <DecisionToggle
            item={item}
            text={text}
            onUpdateItem={onUpdateItem}
            onRemoveAuthorItem={onRemoveAuthorItem}
          />
        </div>
      )}
    </div>
  )
}
