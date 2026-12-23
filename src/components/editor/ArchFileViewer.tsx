import { useState, useCallback, useRef, useEffect } from 'react'
import { Save, RefreshCw, Sparkles, AlertTriangle, FileText } from 'lucide-react'
import { renderIcon } from '../panels/sidebar/sidebar-icons'

import { registerEditorExitSaveHandler, useEditorStore } from '../../stores/editor-store'
import { Button } from '../ui/Button'
import { HoverTip } from '../ui/HoverTip'
import { SettingDocument } from './SettingSections'
import {
  parseDynamicArchSections,
  serializeDynamicArchSections,
  type ActiveSectionItem,
} from './arch-structured-sections'

import { requireIpcSuccess } from '../../services/ipc-result'
import { parseCoreField } from '../../services/vela-protocol'
import {
  ARCH_META,
  ARCHITECTURE_STEP_KEYS,
  detectArchStepKey,
} from './arch-file/arch-file-meta'
import { ArchFileStructuredDocument } from './arch-file/ArchFileStructuredDocument'
import { appErrorMessage } from '../../i18n/app-errors'
import { toast } from '../ui/Toast'
import CodeMirrorEditor from './CodeMirrorEditor'
import { useProjectStore } from '../../stores/project-store'
import { useI18n, getI18nState } from '../i18n/use-i18n'
import { handoffToArchitect } from '../../application/agent/assistant-handoff'
import { onArchFileUpdated } from '../../application/ui/events'
import {
  ARCH_REFRESH_BLOCKED_MESSAGE,
  ARCH_PROJECT_MISMATCH_MESSAGE,
  ArchReloadGate,
  archEditStoreAction,
  decideArchExternalRefresh,
  didArchSaveSettle,
  hasUnsavedArchEdit,
  isArchProjectCurrent,
  reassertBlockedArchEdit,
  writeArchEditState} from './arch-file-refresh-policy'
import { useCharacterRosterSnapshot } from './use-character-roster-snapshot'
import { CharacterRosterSummary } from './CharacterRosterSummary'
import { openBuiltinEditor } from '../../application/editor/editor-file-openers'
import { useLayoutStore } from '../../stores/layout-store'
import {
  captureProjectSession,
  isProjectSessionCurrent,
  isProjectSessionPath} from '../project-session-gate'
import { fsReadFileWithSession, fsWriteFileWithSession } from '../../services/clients/file-client'
import { dbProjectCoreGetWithSession, dbProjectCoreUpdateWithSession } from '../../services/clients/project-data-client'


interface Props {
  tabId: string
  filePath: string
  projectKey: string
  content: string
  savedContent: string
}

/**
 * 架构文件编辑器（Markdown 文件 WYSIWYG 编辑）
 * - 使用 CodeMirrorEditor（document 模式）+ hideStatusBar，底部栏信息整合到本组件工具栏
 * - 脏状态通过比较内容字符串判断，不依赖 onChange 时机
 */
export default function ArchFileViewer(props: Props) {
  const currentProject = useProjectStore(s => s.currentProject)
  const projectSession = captureProjectSession(currentProject)
  const sessionKey = projectSession && isProjectSessionPath(projectSession, props.projectKey)
    ? `${projectSession.projectId}:${projectSession.projectPath}`
    : `inactive:${props.projectKey}`

  // 换书后重挂载，隔离旧项目的编辑器临时状态。
  return <ArchFileViewerSession key={sessionKey} {...props} />
}

function ArchFileViewerSession({
  tabId,
  filePath,
  projectKey,
  content: initialContent,
  savedContent: initialSavedContent}: Props) {
  const stepKey = detectArchStepKey(filePath)
  const isCharacterProjection = stepKey === 'characters'
  const isStructuredStep = stepKey === 'premise' || stepKey === 'worldbuilding'
  const architectureStepKey = stepKey && (ARCHITECTURE_STEP_KEYS as readonly string[]).includes(stepKey)
    ? stepKey as (typeof ARCHITECTURE_STEP_KEYS)[number]
    : null
  const meta = stepKey ? ARCH_META[stepKey] : null
  const currentProject = useProjectStore(s => s.currentProject)
  const { text } = useI18n()
  const currentProjectKey = currentProject?.path
  const projectMatches = isArchProjectCurrent(projectKey, currentProjectKey)

  // 磁盘上的内容（已保存的基准）
  const savedContentRef = useRef(initialSavedContent)
  // 编辑器当前内容（用 ref 而非 state，避免每次键入都重渲染导致光标跳末尾）
  const currentContentRef = useRef(initialContent)
  // 仅镜像空内容标记供渲染使用；正文仍留在 ref 中，避免每次键入都改写 CodeMirror 的 content。
  const [isContentBlank, setIsContentBlank] = useState(() => initialContent.trim() === '')
  // 传给 CodeMirrorEditor 的初始内容（只有『外部重载』时才更新，不随用户键入变化）
  const [editorContent, setEditorContent] = useState(initialContent)

  // 前提概要与环境是结构化文档，只提供按小节渲染和编辑的文档视图。
  const defaultStepTitle = meta ? text(meta.label, meta.labelEn) : text('正文', 'Document')
  const [documentTitle, setDocumentTitle] = useState<string | undefined>(() =>
    isStructuredStep ? parseDynamicArchSections(defaultStepTitle, initialContent).documentTitle : undefined,
  )
  const [sections, setSections] = useState<ActiveSectionItem[]>(() =>
    isStructuredStep ? parseDynamicArchSections(defaultStepTitle, initialContent).sections : [],
  )
  const [collapsedSections, setCollapsedSections] = useState<Record<string, boolean>>({})
  const [editingSectionIds, setEditingSectionIds] = useState<Record<string, boolean>>({})
  const [addingSection, setAddingSection] = useState(false)

  const [saving, setSaving] = useState(false)
  const [loading, setLoading] = useState(false)
  const [refreshBlockedMessage, setRefreshBlockedMessage] = useState<string | null>(null)
  const reloadGateRef = useRef(new ArchReloadGate())

  const {
    snapshot: rosterSnapshot,
    refresh: loadCharacterRosterStatus} = useCharacterRosterSnapshot({ projectKey, enabled: isCharacterProjection })

  // 中文字数（由 CodeMirrorEditor 回调更新）
  const [charCount, setCharCount] = useState(0)

  // 脚状态（独立 state，不跟着 content 走）
  const [isDirty, setIsDirty] = useState(initialContent !== initialSavedContent)
  const visibleBlockedMessage = projectMatches
    ? refreshBlockedMessage
    : ARCH_PROJECT_MISMATCH_MESSAGE

  // 外部内容更新时的热重载（拦截 store.syncTabContent 带来的 props.content 更新）
  // 这是“props 切换到外部新内容”的事件式同步：决定是否应用时要同时读写 reloadGate 与编辑器状态，
  // 不能拆成渲染期派生；仅在内容真正变化时才落地，不会形成渲染回环。
  /* eslint-disable react-hooks/set-state-in-effect */
  useEffect(() => {
    if (!projectMatches) return
    const decision = decideArchExternalRefresh({
      savedContent: savedContentRef.current,
      currentContent: currentContentRef.current}, initialContent)
    if (decision.kind === 'blocked') {
      reassertBlockedArchEdit(
        useEditorStore.getState(),
        tabId,
        currentContentRef.current,
      )
      setRefreshBlockedMessage(ARCH_REFRESH_BLOCKED_MESSAGE)
      return
    }
    if (decision.kind === 'apply') {
      reloadGateRef.current.recordContentChange()
      setLoading(false)
      savedContentRef.current = initialContent
      currentContentRef.current = initialContent
      setEditorContent(initialContent)
      setIsContentBlank(initialContent.trim() === '')
      if (isStructuredStep) {
        const parsed = parseDynamicArchSections(defaultStepTitle, initialContent)
        setDocumentTitle(parsed.documentTitle)
        setSections(parsed.sections)
      }
      setIsDirty(false)
      setRefreshBlockedMessage(null)
    }
  }, [defaultStepTitle, initialContent, isStructuredStep, projectMatches, tabId])
  /* eslint-enable react-hooks/set-state-in-effect */


  // 内容变化回调：更新 ref，不触发重渲染，避免 content prop 回传导致光标跳末尾
  const handleChange = useCallback((md: string) => {
    if (isCharacterProjection) return
    reloadGateRef.current.recordContentChange()
    setLoading(false)
    currentContentRef.current = md
    setIsContentBlank(md.trim() === '')
    const storeAction = archEditStoreAction({
      savedContent: savedContentRef.current,
      currentContent: md})
    const dirty = storeAction === 'update-dirty'
    setIsDirty(dirty)
    // 同步 editor-store 的 tab.dirty，供标题栏警示灯、Tab 圆点、关闭确认使用
    writeArchEditState(useEditorStore.getState(), tabId, md, storeAction)
  }, [isCharacterProjection, tabId])

  const handleSectionChange = useCallback((id: string, newText: string) => {
    setSections(prev => {
      const next = prev.map(s => s.id === id ? { ...s, content: newText } : s)
      const serialized = serializeDynamicArchSections(next, documentTitle)
      setEditorContent(serialized)
      handleChange(serialized)
      return next
    })
  }, [documentTitle, handleChange])

  const handleClearSection = useCallback((id: string) => {
    handleSectionChange(id, '')
  }, [handleSectionChange])

  const handleAddSection = useCallback((title: string, content: string) => {
    const existing = sections.length === 1
      && !sections[0].hasExplicitHeader
      && !sections[0].content.trim()
      ? []
      : sections
    const next: ActiveSectionItem[] = [
      ...existing,
      {
        id: `sec_${crypto.randomUUID()}`,
        title,
        content,
        hasExplicitHeader: true,
        level: 2,
      },
    ]
    const serialized = serializeDynamicArchSections(next, documentTitle)
    setSections(next)
    setEditorContent(serialized)
    handleChange(serialized)
    setAddingSection(false)
  }, [documentTitle, handleChange, sections])

  /** 保存（统一走 vela://core/ DB 路径） */
  const handleSave = useCallback(async (md: string, propagateFailure = false) => {
    if (isCharacterProjection) return
    const projectSession = captureProjectSession(useProjectStore.getState().currentProject)
    if (!projectSession || !isProjectSessionPath(projectSession, projectKey)) {
      return
    }
    reloadGateRef.current.invalidate()
    setLoading(false)
    setSaving(true)
    try {
      if (filePath.startsWith('vela://core/')) {
        const dbField = parseCoreField(filePath)
        if (!dbField) return
        requireIpcSuccess(await dbProjectCoreUpdateWithSession(projectSession, { [dbField]: md }, projectSession.projectPath), '保存架构文件')
      } else {
        // DB 化后架构文件不应有物理路径；如果意外触发，尝试 FS 写入兜底
        console.warn('[ArchFileViewer] 非预期的物理路径保存:', filePath)
        requireIpcSuccess(
          await fsWriteFileWithSession(projectSession, filePath, md, projectSession.projectPath),
          '保存架构文件',
        )
      }
      if (isProjectSessionCurrent(projectSession)) {
        reloadGateRef.current.invalidate()
        setLoading(false)
        savedContentRef.current = md
        if (didArchSaveSettle(md, currentContentRef.current)) {
          setIsDirty(false)
          setRefreshBlockedMessage(null)
          useEditorStore.getState().markTabSaved(tabId, md)
        } else {
          setIsDirty(true)
          useEditorStore.getState().updateTabContent(tabId, currentContentRef.current)
        }
      }
    } catch (error) {
      if (isProjectSessionCurrent(projectSession)) {
        toast.error(appErrorMessage(getI18nState().locale, error))
      }
      // Exit-save must reject so the caller cannot close an unsaved document.
      if (propagateFailure) throw error
    } finally {
      if (isProjectSessionCurrent(projectSession)) setSaving(false)
    }
  }, [filePath, isCharacterProjection, projectKey, tabId])

  useEffect(() => {
    if (isCharacterProjection) return
    // EditorArea unmounts the inactive tab. The store removes this handler only
    // when the tab itself closes, so an inactive dirty document can still save
    // during application exit.
    registerEditorExitSaveHandler({
      tabId,
      type: 'arch-file',
      projectKey,
      save: () => handleSave(currentContentRef.current, true)})
  }, [handleSave, isCharacterProjection, projectKey, tabId])

  /** 从 DB 重新加载（AI 生成后刷新用） */
  const handleReload = useCallback(async () => {
    const projectSession = captureProjectSession(useProjectStore.getState().currentProject)
    if (!projectSession || !isProjectSessionPath(projectSession, projectKey)) {
      return
    }
    if (hasUnsavedArchEdit({
      savedContent: savedContentRef.current,
      currentContent: currentContentRef.current})) {
      reassertBlockedArchEdit(
        useEditorStore.getState(),
        tabId,
        currentContentRef.current,
      )
      setRefreshBlockedMessage(ARCH_REFRESH_BLOCKED_MESSAGE)
      return
    }

    const reloadToken = reloadGateRef.current.begin()
    setLoading(true)
    try {
      let newContent = ''
      if (filePath.startsWith('vela://core/')) {
        const core = await dbProjectCoreGetWithSession(projectSession, projectSession.projectPath)
        const dbField = parseCoreField(filePath)
        newContent = dbField && core
          ? String(core[dbField as keyof typeof core] ?? '')
          : ''
      } else {
        // 数据库存储后，架构文件不应再有物理路径。
        console.warn('[ArchFileViewer] 非预期的物理路径刷新:', filePath)
        const res = await fsReadFileWithSession(projectSession, filePath, projectSession.projectPath)
        if (res.success) newContent = res.content
      }
      const currentTab = useEditorStore.getState().tabs.find(tab => tab.id === tabId)
      if (
        !reloadGateRef.current.isCurrent(reloadToken)
        || !isProjectSessionCurrent(projectSession)
        || currentTab?.projectKey !== projectKey
      ) {
        return
      }
      const decision = decideArchExternalRefresh({
        savedContent: savedContentRef.current,
        currentContent: currentContentRef.current}, newContent)
      if (decision.kind === 'blocked') {
        reassertBlockedArchEdit(
          useEditorStore.getState(),
          tabId,
          currentContentRef.current,
        )
        setRefreshBlockedMessage(ARCH_REFRESH_BLOCKED_MESSAGE)
        return
      }
      if (decision.kind === 'apply') {
        savedContentRef.current = decision.content
        currentContentRef.current = decision.content
        setEditorContent(decision.content)
        setIsContentBlank(decision.content.trim() === '')
        if (isStructuredStep) {
          const parsed = parseDynamicArchSections(defaultStepTitle, decision.content)
          setDocumentTitle(parsed.documentTitle)
          setSections(parsed.sections)
        }
        setIsDirty(false)
        setRefreshBlockedMessage(null)
        useEditorStore.getState().syncTabContent(tabId, decision.content)
        useEditorStore.getState().markTabSaved(tabId, decision.content)
      }
    } catch (error) {
      if (
        reloadGateRef.current.isCurrent(reloadToken)
        && isProjectSessionCurrent(projectSession)
      ) {
        console.warn('[ArchFileViewer] 架构文档刷新失败:', error)
      }
    } finally {
      if (reloadGateRef.current.isCurrent(reloadToken) && isProjectSessionCurrent(projectSession)) {
        setLoading(false)
      }
    }
  }, [defaultStepTitle, filePath, isStructuredStep, projectKey, tabId])

  useEffect(() => {
    const reloadGate = reloadGateRef.current
    return () => {
      reloadGate.invalidate()
    }
  }, [])

  // 监听架构更新事件，自动刷新当前页面
  useEffect(() => {
    const unsubArchUpdated = onArchFileUpdated((payload) => {
      const projectSession = captureProjectSession(useProjectStore.getState().currentProject)
      if (!projectSession || !isProjectSessionCurrent(projectSession)) return
      if (payload.projectPath !== projectKey) return
      void handleReload()
      void loadCharacterRosterStatus()
    })
    return () => {
      unsubArchUpdated()
    }
  }, [handleReload, loadCharacterRosterStatus, projectKey])

  const generated = initialContent.length > 50 && !initialContent.includes('待生成')

  const handleOpenArchitect = () => {
    const projectSession = captureProjectSession(currentProject)
    if (!architectureStepKey || !projectMatches || !projectSession || !isProjectSessionPath(projectSession, projectKey)) {
      return
    }
    if (!isProjectSessionCurrent(projectSession)) return
    handoffToArchitect({
      section: architectureStepKey,
      regenerate: generated,
    })
  }

  const discardCharacterProjectionDraft = useCallback(() => {
    if (!isCharacterProjection) return
    // 旧版未保存 Markdown 草稿仍停留在只读编辑器中，作者可先复制。只有
    // 明确点击后才放弃该草稿并接受当前确定性投影。
    const projection = rosterSnapshot?.renderedMarkdown ?? initialSavedContent
    savedContentRef.current = projection
    currentContentRef.current = projection
    setEditorContent(projection)
    setIsContentBlank(projection.trim() === '')
    setIsDirty(false)
    writeArchEditState(useEditorStore.getState(), tabId, projection, 'sync-saved')
  }, [initialSavedContent, isCharacterProjection, rosterSnapshot?.renderedMarkdown, tabId])

  const activeCharCount = isStructuredStep
    ? sections.reduce((acc, s) => acc + s.content.replace(/\s/g, '').length, 0)
    : charCount
  const displayedCharCount = isCharacterProjection
    ? (rosterSnapshot?.status === 'ready' ? rosterSnapshot.entries.length : 0)
    : charCount

  if (isStructuredStep) {
    return (
      <ArchFileStructuredDocument
        meta={meta}
        text={text}
        activeCharCount={activeCharCount}
        saving={saving}
        isDirty={isDirty}
        loading={loading}
        projectMatches={projectMatches}
        architectureStepKey={architectureStepKey}
        generated={generated}
        visibleBlockedMessage={visibleBlockedMessage}
        isContentBlank={isContentBlank}
        sections={sections}
        collapsedSections={collapsedSections}
        editingSectionIds={editingSectionIds}
        addingSection={addingSection}
        onReload={() => {
          void handleReload()
          if (isCharacterProjection) void loadCharacterRosterStatus()
        }}
        onOpenArchitect={handleOpenArchitect}
        onSave={() => { void handleSave(currentContentRef.current) }}
        onToggleSection={(id) => setCollapsedSections(c => ({ ...c, [id]: !c[id] }))}
        onClearSection={handleClearSection}
        onToggleEditing={(id) => setEditingSectionIds(c => ({ ...c, [id]: !c[id] }))}
        onSectionChange={handleSectionChange}
        onStartEdit={(id) => setEditingSectionIds(c => ({ ...c, [id]: true }))}
        onEndEdit={(id) => setEditingSectionIds(c => ({ ...c, [id]: false }))}
        onStartAddSection={() => setAddingSection(true)}
        onAddSection={handleAddSection}
        onCancelAddSection={() => setAddingSection(false)}
      />
    )
  }

  return (
    <div className="h-full flex flex-col overflow-hidden">
      {/* 工具栏（背景与编辑区一致，内嵌在内容区中而非独立标题栏） */}
      <div
        className="flex items-center justify-between gap-2 px-3 h-9 flex-shrink-0"
        style={{
          borderBottom: '1px solid var(--color-border)',
          backgroundColor: 'var(--color-editor-bg)'}}
      >
        {/* 左侧：Emoji + 标题 + 描述 */}
        <div className="flex items-center gap-1.5 min-w-0">
          <span className="flex-shrink-0" style={{ color: 'var(--color-text-muted)', opacity: 0.6 }}>{meta ? renderIcon(meta.iconName, 14) : <FileText size={14} />}</span>
          <span className="text-xs font-medium flex-shrink-0" style={{ color: 'var(--color-text-secondary)' }}>
            {meta ? text(meta.label, meta.labelEn) : text('架构文档', 'Architecture document')}
          </span>
          {meta && (
            <span className="text-xs truncate hidden sm:inline" style={{ color: 'var(--color-text-muted)' }}>
              — {text(meta.desc, meta.descEn)}
            </span>
          )}
        </div>

        {/* 右侧：字数 + 状态 + 操作按钮 */}
        <div className="flex items-center gap-2 flex-shrink-0">
          {/* 字数 */}
          {displayedCharCount > 0 && (
            <span className="text-xs tabular-nums" style={{ color: 'var(--color-text-muted)' }}>
              {isCharacterProjection
                ? text(`${displayedCharCount} 人`, `${displayedCharCount} cast`)
                : `${displayedCharCount.toLocaleString()} ${text('字', 'characters')}`}
            </span>
          )}

          {/* 保存状态 */}
          {saving && (
            <span className="text-xs" style={{ color: 'var(--color-accent)' }}>{text('保存中...', 'Saving...')}</span>
          )}
          {isDirty && !saving && (
            <HoverTip content={text('有未保存的修改', 'Unsaved changes')}>
            <span className="w-1.5 h-1.5 rounded-full flex-shrink-0" style={{ backgroundColor: 'var(--color-warning)' }} aria-label={text('有未保存的修改', 'Unsaved changes')} />
            </HoverTip>
          )}

          {/* 刷新按钮 */}
          <Button
            variant="ghost"
            size="icon"
            onClick={() => {
              void handleReload()
              if (isCharacterProjection) void loadCharacterRosterStatus()
            }}
            title={text('从磁盘重新加载（AI 生成完成后可点击刷新）', 'Reload from disk (refresh after AI generation completes)')}
            disabled={loading || !projectMatches}
          >
            <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
          </Button>

          {/* 保存按钮（有修改时才显示） */}
          {!isCharacterProjection && isDirty && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => handleSave(currentContentRef.current)}
              disabled={saving || !projectMatches}
              title={text('保存（Cmd+S）', 'Save (Cmd+S)')}
            >
              <Save size={12} />
              {text('保存', 'Save')}
            </Button>
          )}

          {/* 助手带入按钮：架构三块切入右侧架构助手；情节大纲跳到独立的「情节」页面 */}
          {stepKey && meta && architectureStepKey && (
            <Button
              variant="ai"
              size="sm"
              onClick={handleOpenArchitect}
              disabled={!projectMatches}
              title={generated
                ? text(`交给架构助手完善「${meta.label}」`, `Refine “${meta.labelEn}” with architect`)
                : text(`交给架构助手构思「${meta.label}」`, `Plan “${meta.labelEn}” with architect`)}
            >
              <Sparkles size={12} />
              {generated ? text('AI 完善', 'AI refine') : text('AI 构思', 'AI plan')}
            </Button>
          )}
          {stepKey === 'synopsis' && (
            <Button
              variant="ai"
              size="sm"
              onClick={() => openBuiltinEditor(
                'synopsis-editor',
                text('情节', 'Plot'),
                'synopsis',
              )}
              disabled={!projectMatches}
              title={text('在「情节」页面构思或编辑', 'Plan or edit it on the Plot page')}
            >
              <Sparkles size={12} />
              {text('编辑情节', 'Open plot')}
            </Button>
          )}
        </div>
      </div>

      {isCharacterProjection && isDirty && (
        <div
          className="flex items-center justify-end px-3 py-2"
          style={{
            backgroundColor: 'var(--color-editor-bg)',
            borderBottom: '1px solid var(--color-border)'}}
        >
          <Button
            variant="outline"
            size="sm"
            onClick={discardCharacterProjectionDraft}
            title={text('旧草稿可先复制；点击后明确放弃并加载当前人物', 'Copy the legacy draft first; this explicitly discards it and loads the current character projection.')}
          >
            {text('放弃旧草稿并加载投影', 'Discard draft and load projection')}
          </Button>
        </div>
      )}

      {visibleBlockedMessage && (
        <div
          role="status"
          className="flex items-center gap-2 px-3 py-2 text-xs"
          style={{
            color: 'var(--color-warning-text)',
            backgroundColor: 'var(--color-editor-bg)',
            borderBottom: '1px solid var(--color-border)'}}
        >
          <AlertTriangle size={13} className="flex-shrink-0" />
          <span>{visibleBlockedMessage}</span>
        </div>
      )}

      {isCharacterProjection ? (
        <div className="flex-1 overflow-y-auto">
          <div className="w-full px-8 py-6">
            <SettingDocument>
              <CharacterRosterSummary
                snapshot={rosterSnapshot}
                fallbackMarkdown={editorContent}
                onOpenCast={() => useLayoutStore.getState().setSidebarView('characters')}
              />
            </SettingDocument>
          </div>
        </div>
      ) : (
        /* CodeMirrorEditor document 模式，隐藏底部栏（信息已整合到上方工具栏） */
        <div className="flex-1 overflow-hidden">
          <CodeMirrorEditor
            mode="document"
            content={editorContent}
            filePath={filePath}
            editable
            onChange={handleChange}
            onSave={handleSave}
            onCharCountChange={setCharCount}
            hideStatusBar
            placeholder={text(
              '尚未填写内容，点击右上角「AI 构思」或直接在此编辑...',
              'No content yet. Click “AI plan” in the top-right or start editing here...',
            )}
          />
        </div>
      )}
    </div>
  )
}
