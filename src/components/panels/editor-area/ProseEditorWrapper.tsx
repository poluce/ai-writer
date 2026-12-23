import { Save } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'

import CodeMirrorEditor from '../../editor/CodeMirrorEditor'
import { useI18n } from '../../i18n/use-i18n'
import { registerEditorExitSaveHandler, useEditorStore, type EditorTab } from '../../../stores/editor-store'
import { HoverTip } from '../../ui/HoverTip'

/**
 * 正文章节编辑器包装层（含字数信息栏）。
 *
 * 用于恢复候选与被直接编辑的物理章节：显示文件名、字数、dirty 指示灯与保存按钮，
 * 并把内容变化写回 editor-store；退出保存处理器保持注册直到 store 关闭/清理该 Tab。
 */
export function ProseEditorWrapper({
  tab,
  onSave,
  unsavedOnly = false,
}: {
  tab: EditorTab
  onSave?: (text: string) => Promise<void>
  unsavedOnly?: boolean
}) {
  const [wordCount, setWordCount] = useState(0)
  const [saving, setSaving] = useState(false)
  const fileName = tab.name
  // 追踪当前编辑器内容，供保存按钮使用（不触发重渲染）
  const currentContentRef = useRef(tab.content ?? '')
  const { text } = useI18n()

  const handleSave = useCallback(async (text: string) => {
    if (!onSave) return
    setSaving(true)
    try {
      await onSave(text)
    } finally {
      setSaving(false)
    }
  }, [onSave])

  useEffect(() => {
    if (!onSave) return
    registerEditorExitSaveHandler({
      tabId: tab.id,
      type: tab.type,
      projectKey: tab.projectKey,
      save: () => handleSave(currentContentRef.current),
    })
  }, [handleSave, onSave, tab.id, tab.projectKey, tab.type])

  return (
    <div className="h-full flex flex-col overflow-hidden">
      {/* 顶部信息栏（背景与编辑区一致） */}
      <div
        className="flex items-center justify-between px-3 h-9 flex-shrink-0"
        style={{
          borderBottom: '1px solid var(--color-border)',
          backgroundColor: 'var(--color-editor-bg)',
        }}
      >
        {/* 左侧：文件名 */}
        <div className="min-w-0">
          <span className="block text-xs truncate" style={{ color: 'var(--color-text-muted)' }}>
            {fileName}
          </span>
          {unsavedOnly && (
            <span className="block text-[10px]" style={{ color: 'var(--color-warning)' }}>
              {text('项目恢复候选；不会自动写入正式草稿', 'Project recovery candidate; it is not written to the formal draft automatically')}
            </span>
          )}
        </div>

        {/* 右侧：字数 + dirty 指示灯 + 保存按钮 */}
        <div className="flex items-center gap-1.5 flex-shrink-0">
          {wordCount > 0 && (
            <span className="text-xs tabular-nums" style={{ color: 'var(--color-text-muted)' }}>
              {text(`${wordCount.toLocaleString()} 字`, `${wordCount.toLocaleString()} words`)}
            </span>
          )}
          {/* 未保存圆点指示灯 */}
          {tab.dirty && (
            <HoverTip content={text('有未保存的修改', 'Unsaved changes')}>
            <span
              className="w-1.5 h-1.5 rounded-full"
              style={{ backgroundColor: 'var(--color-warning)' }}
            />
            </HoverTip>
          )}
          {/* 保存按钮（有改动时显示） */}
          {tab.dirty && onSave && (
            <HoverTip content={text('保存（⌘S）', 'Save (⌘S)')}>
            <button
              className="icon-btn"
              style={{ width: 24, height: 22 }}
              onClick={() => handleSave(currentContentRef.current)}
              disabled={saving}
              aria-label={text('保存（⌘S）', 'Save (⌘S)')}
            >
              <Save size={13} strokeWidth={1.5} />
            </button>
            </HoverTip>
          )}
        </div>
      </div>

      {/* 编辑器主体 */}
      <div className="flex-1 overflow-hidden">
        <CodeMirrorEditor
          key={tab.id}
          mode="prose"
          content={tab.content ?? ''}
          filePath={tab.filePath}
          hideStatusBar
          onCharCountChange={setWordCount}
          onChange={(text) => {
            // 同步 ref，供保存按钮使用
            currentContentRef.current = text
            // 标记 tab.dirty
            useEditorStore.getState().updateTabContent(tab.id, text)
          }}
          onSave={onSave ? (text) => handleSave(text) : undefined}
        />
      </div>
    </div>
  )
}
