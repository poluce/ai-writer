import { useEffect, useRef, type ReactNode } from 'react'
import { ChevronDown, Loader2, Sparkles, Trash2 } from 'lucide-react'
import { Button } from '../ui/Button'
import MarkdownContent from '../ui/MarkdownContent'
import { useI18n } from '../i18n/use-i18n'
import { HoverTip, withHoverTip } from '../ui/HoverTip'

/** 长文本设置文档容器（小说配置 / 故事架构共用）。 */
export function SettingDocument({ children }: { children: ReactNode }) {
  return (
    <div
      className="px-5 py-4 rounded-xl border"
      style={{
        backgroundColor: 'var(--color-editor-bg)',
        borderColor: 'var(--color-border)',
      }}
    >
      {children}
    </div>
  )
}

function generateButtonTitle(
  generateTitle: string | undefined,
  generating: boolean,
  text: (zhCNText: string, enUSText: string) => string,
): string {
  if (generateTitle) return generateTitle
  if (generating) return text('正在生成...', 'Generating...')
  return text('AI 生成', 'Generate with AI')
}

/** 带折叠 + 可选「清除」/「AI 生成」按钮的设置区块。 */
export function SettingSection({
  title,
  collapsed,
  onToggle,
  generating = false,
  generateDisabled = false,
  generateHidden = false,
  generateTitle,
  onGenerate,
  onClear,
  clearDisabled = false,
  clearHidden = false,
  clearTitle,
  extraActions,
  children,
}: {
  title: string
  collapsed: boolean
  onToggle: () => void
  generating?: boolean
  generateDisabled?: boolean
  generateHidden?: boolean
  generateTitle?: string
  onGenerate?: () => void
  onClear?: () => void
  clearDisabled?: boolean
  clearHidden?: boolean
  clearTitle?: string
  extraActions?: ReactNode
  children: ReactNode
}) {
  const { text } = useI18n()
  return (
    <section className="mb-1">
      <div
        className="flex items-center gap-2 py-2"
        style={{ borderBottom: '1px solid var(--color-border)' }}
      >
        <HoverTip content={collapsed ? text('展开', 'Expand') : text('收起', 'Collapse')}>
        <button
          type="button"
          className="flex h-5 w-5 items-center justify-center rounded-sm shrink-0"
          style={{ color: 'var(--color-text-muted)' }}
          aria-label={collapsed ? text('展开', 'Expand') : text('收起', 'Collapse')}
          aria-expanded={!collapsed}
          onClick={onToggle}
        >
          <ChevronDown size={15} style={{ transform: collapsed ? 'rotate(-90deg)' : 'none', transition: 'transform 120ms' }} />
        </button>
        </HoverTip>
        <h3 className="m-0 font-semibold" style={{ color: 'var(--color-text)', fontSize: 14 }}>{title}</h3>
        {(Boolean(onClear && !clearHidden) || Boolean(onGenerate && !generateHidden) || Boolean(extraActions)) && (
          <div className="ml-auto flex items-center gap-2 shrink-0">
            {extraActions}
            {onClear && !clearHidden && (
              <Button
                variant="outline"
                size="sm"
                onClick={onClear}
                disabled={clearDisabled || generating}
                title={clearTitle ?? text('清除内容', 'Clear content')}
              >
                <Trash2 size={11} />
                {text('清除', 'Clear')}
              </Button>
            )}
            {onGenerate && !generateHidden && (
              <Button
                variant="outline"
                size="sm"
                onClick={onGenerate}
                disabled={generateDisabled}
                title={generateButtonTitle(generateTitle, generating, text)}
              >
                {generating ? <Loader2 size={11} className="animate-spin" /> : <Sparkles size={11} />}
                {generating ? text('生成中...', 'Generating...') : text('AI 生成', 'Generate with AI')}
              </Button>
            )}
          </div>
        )}
      </div>
      {!collapsed && children}
    </section>
  )
}

/** 可编辑长文本正文区（自动随内容伸缩高度）。 */
export function DocumentBody({
  value,
  onChange,
  placeholder,
  readOnly = false,
}: {
  value: string
  onChange: (value: string) => void
  placeholder?: string
  readOnly?: boolean
}) {
  const ref = useRef<HTMLTextAreaElement>(null)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.max(el.scrollHeight, 72)}px`
  }, [value])

  return (
    <textarea
      ref={ref}
      value={value}
      onChange={event => onChange(event.target.value)}
      placeholder={placeholder}
      rows={3}
      readOnly={readOnly}
      className="w-full resize-none bg-transparent px-1 py-2 outline-none"
      style={{
        color: 'var(--color-text)',
        minHeight: 72,
        fontSize: 13,
        lineHeight: 1.75,
      }}
    />
  )
}

/**
 * 具有官方 Markdown 渲染与原位编辑能力的正文区组件。
 * - 默认以官方 MarkdownContent 规范渲染富文本（小标题、粗体、列表项等）；
 * - 支持点击或外部控制切入编辑态（DocumentBody）；
 * - 编辑失焦或完成时自动切回官方 Markdown 渲染排版。
 */
export function MarkdownDocumentBody({
  value,
  onChange,
  placeholder,
  readOnly = false,
  isEditing = false,
  onStartEdit,
  onEndEdit,
}: {
  value: string
  onChange: (value: string) => void
  placeholder?: string
  readOnly?: boolean
  isEditing?: boolean
  onStartEdit?: () => void
  onEndEdit?: () => void
}) {
  const { text } = useI18n()

  if (isEditing && !readOnly) {
    return (
      <div
        className="pt-2"
        onKeyDown={e => {
          if (e.key === 'Escape') {
            onEndEdit?.()
          }
        }}
      >
        <DocumentBody
          value={value}
          onChange={onChange}
          placeholder={placeholder}
          readOnly={readOnly}
        />
      </div>
    )
  }

  const hasContent = Boolean(value.trim())

  const body = (
    <div
      className="group relative cursor-pointer rounded-lg px-2 py-3 transition-colors hover:bg-[var(--color-hover)]/30"
      onClick={!readOnly ? onStartEdit : undefined}
    >
      {hasContent ? (
        <div className="text-sm leading-relaxed" style={{ color: 'var(--color-text)' }}>
          <MarkdownContent content={value} />
        </div>
      ) : (
        <div className="text-xs italic py-2" style={{ color: 'var(--color-text-muted)' }}>
          {placeholder ?? text('暂无内容，点击开始编辑……', 'No content. Click to start editing…')}
        </div>
      )}
    </div>
  )
  return withHoverTip(!readOnly ? text('点击进入编辑', 'Click to edit') : undefined, body)
}
