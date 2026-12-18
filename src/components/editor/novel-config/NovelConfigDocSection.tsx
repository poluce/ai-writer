import { useEffect, useRef } from 'react'
import { Loader2, PenLine, RefreshCw, Trash2 } from 'lucide-react'
import type { I18nText } from '../../i18n/use-i18n'
import { Button } from '../../ui/Button'
import { formatFieldSize, hasFieldContent } from './novel-config-model'

export interface NovelConfigDocSectionProps {
  id?: string
  title: string
  value: string | undefined
  editing: boolean
  generating: boolean
  placeholder: string
  emptyTitle: string
  emptyCopy: string
  emptyGenerateLabel?: string
  context?: string
  onEdit: () => void
  onDone: () => void
  onChange: (value: string) => void
  onGenerate?: () => void
  onClear?: () => void
  text: I18nText
  locale: string
  sub?: boolean
}

/** 单段正文的文档视图：展示、就地编辑、生成/重新生成与清除操作。 */
export function NovelConfigDocSection({
  id,
  title,
  value,
  editing,
  generating,
  placeholder,
  emptyTitle,
  emptyCopy,
  emptyGenerateLabel,
  context,
  onEdit,
  onDone,
  onChange,
  onGenerate,
  onClear,
  text,
  locale,
  sub = false,
}: NovelConfigDocSectionProps) {
  const content = value ?? ''
  const hasContent = hasFieldContent(content)
  const meta = hasContent ? formatFieldSize(content, locale) : text('未填写', 'Not filled')

  return (
    <section
      id={id}
      className={sub ? 'novel-settings-subfield' : 'novel-settings-section'}
    >
      <div className="novel-settings-section-head">
        {sub
          ? <h3 className="novel-settings-subtitle">{title}</h3>
          : <h2 className="novel-settings-section-title">{title}</h2>}
        <span className="novel-settings-meta">{meta}</span>
        <div className="novel-settings-section-actions">
          {(hasContent || editing) && onGenerate && (
            <button
              type="button"
              className="novel-settings-action"
              onClick={onGenerate}
              disabled={generating}
            >
              {generating
                ? <Loader2 size={12} className="animate-spin" />
                : <RefreshCw size={12} />}
              {generating
                ? text('生成中…', 'Generating…')
                : hasContent
                  ? text('重新生成', 'Regenerate')
                  : (emptyGenerateLabel ?? text('生成', 'Generate'))}
            </button>
          )}
          <button type="button" className="novel-settings-action" onClick={editing ? onDone : onEdit}>
            <PenLine size={12} />
            {editing ? text('完成', 'Done') : text('编辑', 'Edit')}
          </button>
        </div>
      </div>

      {generating && !hasContent ? (
        <p className="novel-settings-empty-copy" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <Loader2 size={13} className="animate-spin" />
          {text('正在生成…', 'Generating…')}
        </p>
      ) : editing ? (
        <>
          <AutoGrowTextarea
            value={content}
            onChange={onChange}
            placeholder={placeholder}
            label={title}
          />
          {hasContent && onClear && (
            <div style={{ marginTop: 6 }}>
              <button
                type="button"
                className="novel-settings-action"
                style={{ color: 'var(--color-text-muted)' }}
                onClick={onClear}
              >
                <Trash2 size={12} />
                {text('清除内容', 'Clear content')}
              </button>
            </div>
          )}
        </>
      ) : hasContent ? (
        <div className="novel-settings-prose" role="textbox" tabIndex={0} onClick={onEdit} onKeyDown={(event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault()
            onEdit()
          }
        }}>
          {content}
        </div>
      ) : (
        <div className="novel-settings-empty">
          <p className="novel-settings-empty-title">{emptyTitle}</p>
          <p className="novel-settings-empty-copy">{emptyCopy}</p>
          <div className="novel-settings-empty-actions">
            {onGenerate && emptyGenerateLabel && (
              <Button size="sm" onClick={onGenerate}>{emptyGenerateLabel}</Button>
            )}
            <Button variant="ghost" size="sm" onClick={onEdit}>
              {text('手动填写', 'Write manually')}
            </Button>
          </div>
          {onGenerate && context && (
            <p className="novel-settings-context">
              {text('将参考：', 'Reads: ')}<b>{context}</b>
            </p>
          )}
        </div>
      )}
    </section>
  )
}

function AutoGrowTextarea({
  value,
  onChange,
  placeholder,
  label,
}: {
  value: string
  onChange: (value: string) => void
  placeholder: string
  label: string
}) {
  const ref = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    const element = ref.current
    if (!element) return
    element.style.height = 'auto'
    element.style.height = `${Math.max(element.scrollHeight, 96)}px`
  }, [value])

  useEffect(() => {
    ref.current?.focus()
  }, [])

  return (
    <textarea
      ref={ref}
      aria-label={label}
      className="novel-settings-textarea"
      value={value}
      placeholder={placeholder}
      rows={3}
      onChange={event => onChange(event.target.value)}
    />
  )
}
