import { useState } from 'react'
import { Plus, X } from 'lucide-react'

import { Button } from '../ui/Button'
import { Input } from '../ui/Input'

/** 故事架构卡片文档末尾的手动新增小节表单。 */
export function ArchSectionComposer({
  text,
  onAdd,
  onCancel,
}: {
  text: (zhCNText: string, enUSText: string) => string
  onAdd: (title: string, content: string) => void
  onCancel: () => void
}) {
  const [title, setTitle] = useState('')
  const [content, setContent] = useState('')
  const trimmedTitle = title.trim()

  return (
    <div
      className="mt-3 rounded-lg border p-3"
      style={{ backgroundColor: 'var(--color-editor-bg)', borderColor: 'var(--color-border)' }}
    >
      <div className="text-xs font-medium" style={{ color: 'var(--color-text)' }}>
        {text('新增小节', 'Add section')}
      </div>
      <label className="mt-2 block">
        <span className="text-xs" style={{ color: 'var(--color-text-secondary)' }}>
          {text('小节标题', 'Section title')}
        </span>
        <Input
          autoFocus
          aria-label={text('小节标题', 'Section title')}
          className="mt-1"
          value={title}
          onChange={event => setTitle(event.target.value)}
          placeholder={text('输入小节标题', 'Enter a section title')}
        />
      </label>
      <label className="mt-2 block">
        <span className="text-xs" style={{ color: 'var(--color-text-secondary)' }}>
          {text('正文（支持 Markdown）', 'Content (Markdown supported)')}
        </span>
        <textarea
          aria-label={text('小节正文', 'Section content')}
          className="mt-1 w-full resize-y rounded-md border border-[var(--color-border)] bg-[var(--color-panel)] px-3 py-2 text-xs text-[var(--color-text)] transition-all duration-200 focus:border-[var(--color-accent)] focus:outline-none focus:ring-2 focus:ring-[var(--color-accent)]"
          style={{ minHeight: 96, lineHeight: 1.75 }}
          rows={4}
          value={content}
          onChange={event => setContent(event.target.value)}
          placeholder={text('输入正文，可使用标题、列表、粗体等 Markdown 写法', 'Write the content using Markdown headings, lists, bold text, and more')}
        />
      </label>
      <div className="mt-2 flex items-center justify-end gap-2">
        <Button type="button" variant="ghost" size="sm" onClick={onCancel}>
          <X size={12} />
          {text('取消', 'Cancel')}
        </Button>
        <Button
          type="button"
          size="sm"
          disabled={!trimmedTitle}
          onClick={() => {
            if (trimmedTitle) onAdd(trimmedTitle, content.trim())
          }}
        >
          <Plus size={12} />
          {text('添加小节', 'Add section')}
        </Button>
      </div>
    </div>
  )
}
