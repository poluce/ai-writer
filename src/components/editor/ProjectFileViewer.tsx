import { useCallback, useEffect, useRef, useState } from 'react'

import { fsWriteFileWithSession } from '../../services/clients/file-client'
import { requireIpcSuccess } from '../../services/ipc-result'
import {
  isProjectInformationProjectionPath,
  stripProjectInformationProjectionNote,
} from '../../shared/project-information-projection'
import { useEditorStore } from '../../stores/editor-store'
import { useProjectStore } from '../../stores/project-store'
import { captureProjectSession, isProjectSessionCurrent, isProjectSessionPath } from '../project-session-gate'
import { useI18n } from '../i18n/use-i18n'
import { Button } from '../ui/Button'
import MarkdownContent from '../ui/MarkdownContent'
import { toast } from '../ui/Toast'
import CodeMirrorEditor from './CodeMirrorEditor'

function isMarkdownFilePath(filePath: string): boolean {
  return /\.(md|markdown)$/i.test(filePath)
}

interface ProjectFileViewerProps {
  tabId: string
  filePath: string
  projectKey: string
  content: string
  savedContent: string
}

export default function ProjectFileViewer({
  tabId,
  filePath,
  projectKey,
  content,
  savedContent,
}: ProjectFileViewerProps) {
  const { text } = useI18n()
  const currentContentRef = useRef(content)
  const readOnly = isProjectInformationProjectionPath(projectKey, filePath)
  const markdown = isMarkdownFilePath(filePath)
  const visibleContent = readOnly ? stripProjectInformationProjectionNote(content) : content
  const [draft, setDraft] = useState(visibleContent)
  const [editing, setEditing] = useState(false)
  const [dirty, setDirty] = useState(!readOnly && content !== savedContent)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    currentContentRef.current = visibleContent
    setDraft(visibleContent)
    setDirty(!readOnly && content !== savedContent)
    if (readOnly) setEditing(false)
  }, [content, readOnly, savedContent, visibleContent])

  const handleSave = useCallback(async () => {
    if (readOnly) return
    const projectSession = captureProjectSession(useProjectStore.getState().currentProject)
    if (!projectSession || !isProjectSessionPath(projectSession, projectKey)) return
    setSaving(true)
    try {
      requireIpcSuccess(
        await fsWriteFileWithSession(projectSession, filePath, currentContentRef.current, projectSession.projectPath),
        text('保存项目文件', 'Save project file'),
      )
      if (!isProjectSessionCurrent(projectSession)) return
      useEditorStore.getState().markTabSaved(tabId, currentContentRef.current)
      setDirty(false)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : text('保存项目文件失败', 'Could not save the project file'))
    } finally {
      setSaving(false)
    }
  }, [filePath, projectKey, readOnly, tabId, text])

  return (
    <div className="h-full flex flex-col overflow-hidden">
      {!readOnly && (
        <div className="flex items-center justify-end gap-2 px-3 h-9 border-b border-[var(--color-border)]">
          {markdown && (
            <Button
              variant="outline"
              className="text-xs"
              onClick={() => setEditing(value => !value)}
            >
              {editing ? text('预览', 'Preview') : text('编辑', 'Edit')}
            </Button>
          )}
          <Button
            variant="outline"
            className="text-xs"
            disabled={!dirty || saving}
            onClick={() => void handleSave()}
          >
            {saving ? text('保存中', 'Saving') : text('保存', 'Save')}
          </Button>
        </div>
      )}
      <div className="flex-1 min-h-0 overflow-auto">
        {markdown && (readOnly || !editing) ? (
          <div className="px-4 py-3 text-sm leading-relaxed" style={{ color: 'var(--color-text)' }}>
            <MarkdownContent content={draft} />
          </div>
        ) : (
          <CodeMirrorEditor
            content={draft}
            filePath={filePath}
            mode="document"
            hideStatusBar
            editable={!readOnly}
            onChange={readOnly ? undefined : (next) => {
              currentContentRef.current = next
              setDraft(next)
              useEditorStore.getState().updateTabContent(tabId, next)
              setDirty(next !== savedContent)
            }}
            onSave={readOnly ? undefined : () => handleSave()}
          />
        )}
      </div>
    </div>
  )
}
