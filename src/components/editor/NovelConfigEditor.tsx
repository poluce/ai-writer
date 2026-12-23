import { useProjectStore } from '../../stores/project-store'
import { handoffNovelConfigToMainAssistant } from '../../application/agent/assistant-handoff'
import {
  captureProjectSession,
  isProjectSessionCurrent,
  isProjectSessionPath,
} from '../project-session-gate'
import { confirm } from '../ui/Confirm'
import { toast } from '../ui/Toast'
import { useI18n } from '../i18n/use-i18n'
import { NovelConfigCoordinatesPanel } from './novel-config/NovelConfigCoordinatesPanel'
import { NovelConfigDocument } from './novel-config/NovelConfigDocument'
import { NovelConfigHeader } from './novel-config/NovelConfigHeader'
import { NovelConfigNavigation } from './novel-config/NovelConfigNavigation'
import { NovelConfigScopeHead } from './novel-config/NovelConfigScopeHead'
import { type ProseFieldKey } from './novel-config/novel-config-content'
import { resolveFillGapsAction } from './novel-config/novel-config-handoff'
import {
  buildCoordinateSummary,
  resolveDormantThreshold,
  resolveGoldenFingerEnabled,
  summarizeNovelConfigProgress,
} from './novel-config/novel-config-model'
import { useNovelConfigAutoSave } from './novel-config/use-novel-config-autosave'
import { useNovelConfigDraft } from './novel-config/use-novel-config-draft'
import { useNovelConfigProject } from './novel-config/use-novel-config-project'
import { useNovelConfigViewState } from './novel-config/use-novel-config-view-state'

/** 小说配置编辑器 — 一份可读、可生成的作品设定文档 */
export default function NovelConfigEditor({ projectKey }: { projectKey: string }) {
  const currentProject = useProjectStore(s => s.currentProject)
  const projectSession = captureProjectSession(currentProject)
  const sessionKey = projectSession && isProjectSessionPath(projectSession, projectKey)
    ? `${projectSession.projectId}:${projectSession.projectPath}`
    : `inactive:${projectKey}`

  return <NovelConfigEditorSession key={sessionKey} projectKey={projectKey} />
}

/**
 * 设定文档协调器：只负责会话/项目装配、跨 hook 的动作编排和布局组合。
 * 数据加载、草稿更新、自动保存与视图状态分别在 `novel-config/` 下的专用
 * hook；字段生成按钮只负责把上下文发送给主助手；正文、目录、坐标表单与头部是独立展示组件。
 */
function NovelConfigEditorSession({ projectKey }: { projectKey: string }) {
  const { text, locale } = useI18n()
  const { currentProject, config, projectMatches } = useNovelConfigProject(projectKey)
  const goldenFingerEnabled = resolveGoldenFingerEnabled(config)
  const {
    editingField,
    setEditingField,
    coordinatesOpen,
    setCoordinatesOpen,
    activeSection,
    scopeSection,
    documentRef,
    scrollToSection,
    handleDocumentScroll,
    startEditing,
  } = useNovelConfigViewState(goldenFingerEnabled)
  const { autoSaveState, scheduleAutoSave } = useNovelConfigAutoSave(projectKey)
  const { update } = useNovelConfigDraft(projectKey, currentProject, config, scheduleAutoSave)

  const progress = summarizeNovelConfigProgress(config)
  const coordinateGroups = buildCoordinateSummary(config, locale, text)
  const dormantThreshold = resolveDormantThreshold(config)

  /** 设定生成按钮只负责携带字段与现有设定上下文，发送给主助手执行。 */
  const handleFieldAskAssistant = (fieldKey: ProseFieldKey) => {
    const projectSession = captureProjectSession(currentProject)
    if (
      !projectMatches
      || !projectSession
      || !isProjectSessionPath(projectSession, projectKey)
      || !isProjectSessionCurrent(projectSession)
    ) return
    handoffNovelConfigToMainAssistant({
      field: fieldKey,
      regenerate: Boolean(config?.[fieldKey]?.trim()),
    })
  }

  const handleGenerateNext = () => {
    if (!config) return
    const action = resolveFillGapsAction(config)
    if (action.kind === 'handoff') {
      handleFieldAskAssistant(action.field)
      return
    }
    toast.info(text('设定已经填写完整，可以开始写第一章了。', 'All settings are filled. You can start writing chapter one.'))
  }

  const handleFieldClear = async (fieldKey: ProseFieldKey, fieldLabel: string) => {
    const projectSession = captureProjectSession(currentProject)
    if (!projectSession || !isProjectSessionPath(projectSession, projectKey)) return
    const currentVal = config?.[fieldKey]
    if (typeof currentVal !== 'string' || !currentVal.trim()) return

    const ok = await confirm(
      text(`确认清除「${fieldLabel}」内容？`, `Are you sure you want to clear "${fieldLabel}"?`),
      {
        title: text('清除确认', 'Confirm Clear'),
        confirmText: text('清除', 'Clear'),
        danger: true,
        overlay: false,
      },
    )
    if (!ok) return
    if (!isProjectSessionCurrent(projectSession)) return

    update(fieldKey, '')
    toast.success(text(`已清除「${fieldLabel}」`, `Cleared "${fieldLabel}"`))
  }

  if (!config) {
    return (
      <div className="h-full flex items-center justify-center" style={{ color: 'var(--color-text-muted)' }}>
        <span className="text-sm opacity-50">
          {projectMatches
            ? text('加载配置中...', 'Loading configuration...')
            : text('此标签属于另一个项目，请切回原项目后继续。', 'This tab belongs to another project. Switch back to continue.')}
        </span>
      </div>
    )
  }

  return (
    <div className="novel-settings-page">
      <div className="novel-settings-sheet">
        <NovelConfigHeader
          coordinateGroups={coordinateGroups}
          progress={progress}
          autoSaveState={autoSaveState}
          coordinatesOpen={coordinatesOpen}
          onToggleCoordinates={() => setCoordinatesOpen(open => !open)}
          onGenerateNext={handleGenerateNext}
        >
          {coordinatesOpen && (
            <NovelConfigCoordinatesPanel
              config={config}
              text={text}
              update={update}
              goldenFingerEnabled={goldenFingerEnabled}
              dormantThreshold={dormantThreshold}
              onClose={() => setCoordinatesOpen(false)}
            />
          )}
        </NovelConfigHeader>

        <div className="novel-settings-body">
          <NovelConfigNavigation
            config={config}
            goldenFingerEnabled={goldenFingerEnabled}
            activeSection={activeSection}
            onNavigate={scrollToSection}
          />

          <div className="novel-settings-document-pane">
            <NovelConfigScopeHead
              config={config}
              scopeSection={scopeSection}
              goldenFingerEnabled={goldenFingerEnabled}
              editingField={editingField}
              text={text}
              locale={locale}
              startEditing={startEditing}
              setEditingField={setEditingField}
              onAskAssistant={handleFieldAskAssistant}
              onClear={(field, fieldLabel) => void handleFieldClear(field, fieldLabel)}
            />
            <div
              className="novel-settings-document"
              ref={documentRef}
              onScroll={handleDocumentScroll}
            >
              <NovelConfigDocument
                config={config}
                text={text}
                locale={locale}
                goldenFingerEnabled={goldenFingerEnabled}
                editingField={editingField}
                startEditing={startEditing}
                setEditingField={setEditingField}
                update={update}
                onAskAssistant={handleFieldAskAssistant}
                scopeSection={scopeSection}
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
