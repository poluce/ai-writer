/**
 * ProjectTree — 项目导航树（侧边栏核心视图）
 *
 * 包含：设定（作品设定、故事架构、世界地图）、故事规划（故事大纲、章节细纲、
 * 剧情总览、伏笔与线索）、写作（草稿箱、正文章节）。
 */

import { useState, useEffect, useCallback, useRef } from 'react'
import { ChevronRight, ChevronDown, RefreshCw, CheckCircle2, FolderOpen, Copy, FolderTree, Trash2, MoreHorizontal } from 'lucide-react'
import { useProjectStore } from '../../../stores/project-store'
import { useWorkflowStore } from '../../../stores/workflow-store'
import { useDraftStore } from '../../../stores/draft-store'
import { useEditorStore } from '../../../stores/editor-store'
import { EmptyState } from '../../ui/EmptyState'
import { confirm } from '../../ui/Confirm'
import { toast } from '../../ui/Toast'
import ClearProjectDataDialog from '../../dialogs/ClearProjectDataDialog'
import { MenuItem } from '../../ui/MenuItem'
import { useOutsideClick } from '../../../hooks/useOutsideClick'
import { HoverTip } from '../../ui/HoverTip'



import { LeafItem } from './SidebarShared'
import { ARCH_FILES } from './sidebar-arch-files'
import {
  confirmCurrentProjectSession,
  openArchFile,
} from './sidebar-file-openers'
import { openBuiltinEditor } from '../../../application/editor/editor-file-openers'
import { renderIcon } from './sidebar-icons'
import { showSidebarMenu } from './sidebar-menu'
import { createProjectArchTabId } from '../../editor/arch-file-refresh-policy'
import DraftBoxGroup from './DraftBoxGroup'
import ManuscriptGroup from './ManuscriptGroup'
import ProjectFilesGroup from './ProjectFilesGroup'
import { useI18n } from '../../i18n/use-i18n'
import { summarizeNovelConfigProgress } from '../../editor/novel-config/novel-config-model'
import { LatestRequestGate } from '../../editor/latest-request-gate'
import { beginProjectTreeIdentityTransition } from './project-tree-refresh-policy'
import {
  captureProjectSession,
  isProjectSessionCurrent,
} from '../../project-session-gate'
import { onRefreshResource, onArchFileUpdated } from '../../../application/ui/events'
import { shouldRefreshBlueprints } from '../../editor/blueprint-refresh'
import { maxCoveredChapter, parseSynopsis } from '../../editor/synopsis-outline-nodes'
import { countNarrativeThreadCoveredChapters } from '../../../shared/narrative-thread'

const ARCH_FILE_EN: Record<string, { label: string; desc: string }> = {
  premise: { label: 'Premise', desc: 'Core premise and conflict' },
  characters: { label: 'Character graph', desc: 'Cast overview' },
  worldbuilding: { label: 'Setting', desc: 'World rules and systems' },
}

export default function ProjectTree() {
  const currentProject = useProjectStore(s => s.currentProject)
  const projectSessionEpoch = useProjectStore(s => s.projectSessionEpoch)
  const { text } = useI18n()

  // refreshFileTree / loadAllDrafts 在 refreshAll 内通过 getState() 调用
  // 只订阅 activeRuns
  const activeRuns = useWorkflowStore(s => s.activeRuns)
  // 精确订阅，避免 loadAllDrafts 执行后引用变化触发 useCallback/useEffect 循环
  const draftsByChapter = useDraftStore(s => s.draftsByChapter)

  // 存储各架构文件是否有实际内容（已生成）
  const [archStatus, setArchStatus] = useState<Record<string, boolean>>({})
  const [synopsisCoveredChapters, setSynopsisCoveredChapters] = useState(0)
  const [synopsisHasText, setSynopsisHasText] = useState(false)
  const [threadCount, setThreadCount] = useState(0)
  const [threadCoveredChapters, setThreadCoveredChapters] = useState(0)
  // 章节细纲数量
  const [blueprintCount, setBlueprintCount] = useState<number>(-1)
  const [refreshing, setRefreshing] = useState(false)
  const [clearDialogOpen, setClearDialogOpen] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const [sidebarSection, setSidebarSection] = useState<'project' | 'files' | null>('project')
  const projectSectionOpen = sidebarSection === 'project'
  const filesSectionOpen = sidebarSection === 'files'
  const toggleSidebarSection = (section: 'project' | 'files') => {
    setSidebarSection(current => current === section ? null : section)
  }
  const menuRef = useRef<HTMLDivElement>(null)
  useOutsideClick(menuRef, () => setMenuOpen(false), menuOpen)
  const refreshRequestGate = useRef(new LatestRequestGate())

  /** 统一刷新：文件树 + 架构状态 + 草稿列表 + 蓝图数量 */
  // 用 getState() 获取最新的 action，不作为依赖项，避免重建导致 useEffect 循环
  const refreshAll = useCallback(async () => {
    const projectState = useProjectStore.getState()
    const projectSession = captureProjectSession(projectState.currentProject)
    const projectPath = projectSession?.projectPath
    const expectedProjectSessionEpoch = projectState.projectSessionEpoch
    if (!projectPath || !projectSession) {
      refreshRequestGate.current.begin()
      return
    }
    const requestId = refreshRequestGate.current.begin()
    setRefreshing(true)
    try {
      // 通过服务层获取架构状态和蓝图数量（避免直接进行进程通信）
      const { checkArchStatus, getBlueprintCount, getSynopsisText, listNarrativeThreads } = await import('../../../services/architecture-service')
      const [, , status, count, synopsisText, threads] = await Promise.all([
        useProjectStore.getState().refreshFileTree(projectPath, expectedProjectSessionEpoch, projectSession),
        useDraftStore.getState().loadAllDrafts(projectPath, projectSession),
        checkArchStatus(projectSession),
        getBlueprintCount(projectSession),
        getSynopsisText(projectSession),
        listNarrativeThreads(projectSession),
      ])
      if (
        !refreshRequestGate.current.isLatest(requestId)
        || !isProjectSessionCurrent(projectSession)
        || useProjectStore.getState().projectSessionEpoch !== expectedProjectSessionEpoch
      ) return
      setArchStatus(status)
      setBlueprintCount(count)
      setSynopsisHasText(synopsisText.trim().length > 0)
      setSynopsisCoveredChapters(maxCoveredChapter(parseSynopsis(synopsisText).nodes))
      setThreadCount(threads.length)
      setThreadCoveredChapters(countNarrativeThreadCoveredChapters(
        threads,
        useProjectStore.getState().currentProject?.novelConfig.totalChapters ?? 0,
      ))
    } catch (error) {
      if (
        refreshRequestGate.current.isLatest(requestId)
        && isProjectSessionCurrent(projectSession)
        && useProjectStore.getState().projectSessionEpoch === expectedProjectSessionEpoch
      ) {
        toast.error(text(
          `项目资源刷新失败：${String(error)}`,
          `Could not refresh project resources: ${String(error)}`,
        ))
      }
    } finally {
      if (refreshRequestGate.current.isLatest(requestId)) setRefreshing(false)
    }
  }, [text])

  // 项目切换时刷新
  useEffect(() => {
    const transition = beginProjectTreeIdentityTransition(
      refreshRequestGate.current,
      currentProject?.path,
      projectSessionEpoch,
    )
    if (!transition.hasProject) {
      queueMicrotask(() => {
        if (
          refreshRequestGate.current.isLatest(transition.requestId)
          && !useProjectStore.getState().currentProject
        ) {
          setArchStatus({})
          setBlueprintCount(-1)
          setRefreshing(false)
          setClearDialogOpen(false)
        }
      })
      return
    }
    const projectPath = currentProject!.path
    queueMicrotask(() => {
      if (
        !refreshRequestGate.current.isLatest(transition.requestId)
        || useProjectStore.getState().currentProject?.path !== projectPath
        || useProjectStore.getState().projectSessionEpoch !== transition.projectSessionEpoch
      ) return
      void refreshAll()
    })
  }, [currentProject?.path, projectSessionEpoch, refreshAll]) // eslint-disable-line react-hooks/exhaustive-deps -- currentProject 对象引用变化不每次都需重跑

  useEffect(() => onArchFileUpdated((payload) => {
    if (!isProjectSessionCurrent(payload.projectSession)) return
    void refreshAll()
  }), [refreshAll])

  useEffect(() => onRefreshResource((payload) => {
    if (!isProjectSessionCurrent(payload.projectSession)) return
    if (!shouldRefreshBlueprints(payload.resources)) return
    void refreshAll()
  }), [refreshAll])

  // 工作流步骤状态或整体状态变化时刷新侧边栏（适配多任务）
  // 合并为单一 effect + 防抖，避免一次步骤完成同时触发多次刷新
  const workflowKey = activeRuns.map(r => `${r.id}:${r.status}|${r.steps.map(s => s.status).join(',')}`).join(';')
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => {
    if (!currentProject) return
    if (debounceRef.current) clearTimeout(debounceRef.current)
    debounceRef.current = setTimeout(() => {
      refreshAll()
    }, 80)
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current)
    }
    // 依赖 path 字符串而非 currentProject 对象引用
    //    避免 updateNovelConfig 改变对象引用后触发不必要的 refreshAll
  }, [workflowKey, currentProject?.path, refreshAll]) // eslint-disable-line react-hooks/exhaustive-deps -- currentProject 对象引用变化不触发，仅 path 变化需响应

  if (!currentProject) {
    // 空态收口：动作只在主区出现一次，侧栏只说明「这里会显示什么」。
    return (
      <div className="writer-project-tree h-full">
        <EmptyState
          icon={<span className="opacity-60" style={{ color: 'var(--color-text-muted)' }}><FolderOpen size={28} /></span>}
          message={text('未打开项目', 'No project open')}
          className="p-4 pb-[15vh]"
          opacity={1}
        >
          <span
            className="text-xs text-center mt-0.5 leading-relaxed"
            style={{ color: 'var(--color-text-muted)' }}
          >
            {text(
              '打开项目后，这里显示作品设定、故事架构、章节细纲与正文章节。',
              'Once a project is open, its settings, architecture, blueprints, and chapters appear here.',
            )}
          </span>
        </EmptyState>
      </div>
    )
  }

  const p = currentProject.path
  // 改为彻底的数据驱动：从内存的全部草稿中提取 status='finalized' 的草稿
  const manuscriptFiles = Object.values(draftsByChapter)
    .map(drafts => drafts.find(d => d.status === 'finalized'))
    .filter(Boolean)
    .sort((a, b) => a!.chapterNumber - b!.chapterNumber)
    .map(draft => ({
      path: `vela://manuscript/${draft!.id}`, // 诸如 vela://manuscript/42
      name: `chapter_${draft!.chapterNumber}.md`, // 提供格式化的伪文件名供组件适配解析
      isDir: false,
      chapterTitle: draft!.chapterTitle,
    }))

  const nc = currentProject.novelConfig
  const configProgress = summarizeNovelConfigProgress(nc)
  const configFilledCount = configProgress.filledCount
  const configTotal = configProgress.trackedFields.length
  const configDone = configTotal > 0 && configFilledCount === configTotal

  const clearDisabled = activeRuns.length > 0

  /** 删除整个项目（含目录） */
  const handleDeleteProject = async () => {
    setMenuOpen(false)
    const ok = await confirm(
      text(
        `确认删除项目「${currentProject.name}」？\n此操作会删除该项目目录下的小说正文、故事架构、角色、蓝图、知识库和所有项目数据。`,
        `Delete project “${currentProject.name}”?\nThis removes its manuscripts, architecture, characters, blueprints, knowledge base, and all project data.`,
      ),
      {
        title: text('删除项目', 'Delete project'),
        confirmText: text('删除项目', 'Delete project'),
        danger: true,
      },
    )
    if (!ok) return
    const success = await useProjectStore.getState().deleteProject(currentProject.path)
    if (success) {
      toast.success(text(`项目「${currentProject.name}」已删除`, `Project “${currentProject.name}” deleted`))
    }
  }
  const openConfigEditor = () => useEditorStore.getState().openFile({
    id: 'config',
    name: text('作品设定', 'Story settings'),
    type: 'config',
    projectKey: currentProject.path,
  })

  return (
    <div className="writer-project-tree flex h-full min-h-0 flex-col text-sm">
      <section className={`flex min-h-0 flex-col ${projectSectionOpen ? 'flex-1' : 'flex-none'}`}>
        <SidebarSectionHeader
          title={text('项目', 'Project')}
          open={projectSectionOpen}
          onToggle={() => toggleSidebarSection('project')}
          actions={(
            <span className="ml-auto flex items-center gap-0.5">
              <HoverTip content={text('刷新项目数据', 'Refresh project data')}>
              <button
                type="button"
                className="rounded p-0.5 hover:bg-[var(--color-hover)] disabled:opacity-50"
                onClick={() => { void refreshAll() }}
                aria-label={text('刷新项目数据', 'Refresh project data')}
                disabled={refreshing}
              >
                <RefreshCw size={12} />
              </button>
              </HoverTip>
              <div className="relative" ref={menuRef}>
                <HoverTip content={text('更多项目操作', 'More project actions')}>
                <button
                  type="button"
                  className="rounded p-0.5 hover:bg-[var(--color-hover)]"
                  onClick={() => setMenuOpen(v => !v)}
                  aria-label={text('更多项目操作', 'More project actions')}
                  data-ui-target="project.more-actions"
                >
                  <MoreHorizontal size={12} />
                </button>
                </HoverTip>
                {menuOpen && (
                  <div
                    role="menu"
                    aria-label={text('更多项目操作', 'More project actions')}
                    className="absolute right-0 top-full z-50 mt-1 w-44 rounded-lg py-1"
                    style={{
                      backgroundColor: 'var(--color-sidebar)',
                      border: '1px solid var(--color-border)',
                      boxShadow: 'var(--shadow-popover)',
                    }}
                  >
                    <div data-ui-target="project.clear-generated">
                    <MenuItem
                      label={text('清除项目生成内容', 'Clear generated project data')}
                      icon={<Trash2 size={13} />}
                      disabled={clearDisabled}
                      disabledHint={text('工作流运行中', 'Workflow running')}
                      onClick={() => { setMenuOpen(false); setClearDialogOpen(true) }}
                    />
                    </div>
                    <div data-ui-target="project.delete">
                    <MenuItem
                      label={text('删除项目', 'Delete project')}
                      icon={<Trash2 size={13} />}
                      danger
                      onClick={() => void handleDeleteProject()}
                    />
                    </div>
                  </div>
                )}
              </div>
            </span>
          )}
        />
        {projectSectionOpen && (
        <div className="min-h-0 flex-1 overflow-y-auto py-1">
      <ClearProjectDataDialog
        open={clearDialogOpen}
        onClose={() => setClearDialogOpen(false)}
        onCleared={refreshAll}
      />

      <SidebarGroupLabel first>{text('设定', 'Settings')}</SidebarGroupLabel>

      <LeafItem
        iconName="book-open"
        label={text('作品设定', 'Story settings')}
        desc={text('作品坐标与设定正文', 'Project coordinates and settings')}
        badge={`${configFilledCount}/${configTotal}`}
        badgeDone={configDone}
        doneLabel={text('已完成', 'Complete')}
        badgeColor={
          configFilledCount > 0
            ? 'var(--color-warning-text, #7A5414)'
            : undefined
        }
        uiTarget="project.story-settings"
        onClick={openConfigEditor}
        onContextMenu={e => showSidebarMenu([
          {
            key: 'open',
            label: text('打开作品设定', 'Open story settings'),
            icon: <FolderOpen size={13} />,
            onClick: openConfigEditor,
          },
        ], e)}
      />

      {/* 故事架构 — 点击标题行打开编辑器，子文件（前提概要、环境、角色图谱）均在组内 */}
      <WorldBuildingGroup archStatus={archStatus} onCleared={refreshAll} />

      <LeafItem
        iconName="map"
        label={text('世界地图', 'World map')}
        desc={text('AI 生成的大陆、宗门位置与势力等级', 'AI-generated continents, sect locations, and faction tiers')}
        uiTarget="project.world-map"
        onClick={() => openBuiltinEditor('world-map-editor', text('世界地图', 'World map'), 'world-map')}
      />

      <SidebarGroupLabel>{text('故事规划', 'Story planning')}</SidebarGroupLabel>

      <LeafItem
        iconName="book-open"
        label={text('故事大纲', 'Story outline')}
        desc={text('全书三幕结构、拐点节奏与伏笔闭环', 'Three-act structure, turning points, and payoff arcs')}
        badge={
          synopsisHasText
            ? text(`${synopsisCoveredChapters}/${nc.totalChapters} 章`, `${synopsisCoveredChapters}/${nc.totalChapters} chapters`)
            : text('待生成', 'Pending')
        }
        badgeColor={
          synopsisHasText
            ? 'var(--color-warning-text, #7A5414)'
            : undefined
        }
        uiTarget="project.synopsis"
        onClick={() => openBuiltinEditor('synopsis-editor', text('故事大纲', 'Story outline'), 'synopsis')}
      />

      <LeafItem
        iconName="layout-list"
        label={text('章节细纲', 'Chapter briefs')}
        desc={text('AI 生成的逐章细纲，可编辑', 'Editable AI-generated per-chapter briefs')}
        badge={blueprintCount > 0 ? text(`${blueprintCount}/${nc.totalChapters} 章`, `${blueprintCount}/${nc.totalChapters} chapters`) : text('待生成', 'Pending')}
        badgeColor={
          blueprintCount > 0
            ? 'var(--color-warning-text, #7A5414)'
            : undefined
        }
        badgeDone={nc.totalChapters > 0 && blueprintCount >= nc.totalChapters}
        doneLabel={text('已完成', 'Complete')}
        uiTarget="project.chapter-briefs"
        onClick={() => openBuiltinEditor('chapter-card-editor', text('章节细纲', 'Chapter briefs'), 'chapter-card')}
        onContextMenu={e => showSidebarMenu([
          {
            key: 'open',
            label: text('打开章节细纲', 'Open chapter briefs'),
            icon: <FolderOpen size={13} />,
            onClick: () => openBuiltinEditor('chapter-card-editor', text('章节细纲', 'Chapter briefs'), 'chapter-card'),
          },
        ], e)}
      />

      <LeafItem
        iconName="git-branch"
        label={text('剧情线索', 'Plot threads')}
        desc={text('只读剧情总览与可编辑伏笔线索，集中在同一编辑器', 'Read-only plot overview and editable foreshadowing/threads in one editor')}
        badge={
          threadCount > 0
            ? text(`${threadCoveredChapters}/${nc.totalChapters} 章`, `${threadCoveredChapters}/${nc.totalChapters} chapters`)
            : text('待生成', 'Pending')
        }
        badgeColor={
          threadCount > 0
            ? 'var(--color-warning-text, #7A5414)'
            : undefined
        }
        uiTarget="project.plot-threads"
        onClick={() => openBuiltinEditor('narrative-thread-editor', text('剧情线索', 'Plot threads'), 'narrative-thread', 'plot-tree')}
      />

      <SidebarGroupLabel>{text('写作', 'Writing')}</SidebarGroupLabel>

      {/* 草稿箱 — 独立分区，按章节分组展示草稿 */}
      <DraftBoxGroup draftsByChapter={draftsByChapter} />

      {/* 正文章节 — 仅显示已定稿 */}
      <ManuscriptGroup files={manuscriptFiles} projectPath={p} />
        </div>
        )}
      </section>

      <ProjectFilesGroup
        open={filesSectionOpen}
        onToggle={() => toggleSidebarSection('files')}
      />
    </div>
  )
}


function SidebarGroupLabel({
  children,
  first = false,
}: {
  children: React.ReactNode
  first?: boolean
}) {
  return <div className={`sidebar-group-label${first ? ' first' : ''}`}>{children}</div>
}

function SidebarSectionHeader({
  title,
  open,
  onToggle,
  actions,
}: {
  title: string
  open: boolean
  onToggle: () => void
  actions?: React.ReactNode
}) {
  return (
    <div className="sidebar-section-header">
      <button
        type="button"
        className="sidebar-section-header-toggle"
        onClick={onToggle}
        aria-expanded={open}
      >
        {open
          ? <ChevronDown size={12} />
          : <ChevronRight size={12} />}
        <span>{title}</span>
      </button>
      {actions}
    </div>
  )
}


// ===== 故事架构折叠组 =====

function WorldBuildingGroup({
  archStatus,
  onCleared,
}: {
  archStatus: Record<string, boolean>
  onCleared: () => void | Promise<void>
}) {
  const [open, setOpen] = useState(true)
  const { text } = useI18n()

  const doneCount = ARCH_FILES.filter(f => archStatus[f.key]).length
  const allDone = doneCount === ARCH_FILES.length

  return (
    <div>
      {/* 组标题行 — 点击打开故事架构编辑器，双击展开/折叠子文件 */}
      <HoverTip content={text('打开故事架构编辑器（可生成架构文档）', 'Open the story architecture editor')}>
      <div
        className="tree-item gap-1.5 cursor-pointer select-none"
        style={{ paddingLeft: 8 }}
        data-ui-target="project.architecture"
        onClick={() => openBuiltinEditor('world-building-editor', text('故事架构', 'Story architecture'), 'world-building')}
      >
        <FolderTree size={14} style={{ color: 'var(--color-text-muted)', flexShrink: 0 }} />
        <span className="text-sm font-medium truncate" style={{ color: 'var(--color-text)' }}>{text('故事架构', 'Story architecture')}</span>
        <span
          className="inline-flex items-center cursor-pointer p-0.5"
          onClick={(e) => { e.stopPropagation(); setOpen(v => !v) }}
        >
          {open
            ? <ChevronDown size={12} style={{ color: 'var(--color-text-muted)' }} />
            : <ChevronRight size={12} style={{ color: 'var(--color-text-muted)' }} />
          }
        </span>
        {allDone ? (
          <HoverTip content={text('已完成', 'Complete')}>
          <span
            className="flex-shrink-0 ml-auto"
            aria-label={text('已完成', 'Complete')}
            style={{ color: 'var(--color-success)', display: 'flex', alignItems: 'center' }}
          >
            <CheckCircle2 size={12} />
          </span>
          </HoverTip>
        ) : (
          <span
            className="text-[0.7rem] flex-shrink-0 ml-auto"
            style={{
              color: doneCount > 0
                ? 'var(--color-warning-text, #7A5414)'
                : 'var(--color-text-muted)'
            }}
          >
            {doneCount}/{ARCH_FILES.length}
          </span>
        )}
      </div>
      </HoverTip>

      {/* 子文件列表（点击直接在 Markdown 编辑器打开） */}
      {open && (
        <div>
          {ARCH_FILES.map(f => {
            const isGenerated = archStatus[f.key]
            const filePath = `vela://core/${f.key}`
            return (
              <ArchFileRow
                key={f.key}
                f={f}
                filePath={filePath}
                isGenerated={isGenerated}
                onCleared={onCleared}
              />
            )
          })}
        </div>
      )}
    </div>
  )
}

/** 单个架构文件行 */
function ArchFileRow({
  f,
  filePath,
  isGenerated,
  onCleared,
}: {
  f: { key: string; iconName: string; label: string; desc: string }
  filePath: string
  isGenerated: boolean
  onCleared: () => void | Promise<void>
}) {
  const { text } = useI18n()
  const english = ARCH_FILE_EN[f.key] ?? { label: f.label, desc: f.desc }
  const label = text(f.label, english.label)
  const isCharacterProjection = f.key === 'characters'
  const clearArchFile = async () => {
    if (isCharacterProjection) return
    const projectSession = await confirmCurrentProjectSession(
      useProjectStore.getState().currentProject,
      () => confirm(text(`确认清空「${f.label}」内容？\n此操作会删除该项故事架构文本，不影响其他架构项、蓝图或正文。`, `Clear “${english.label}”?\nThis removes only this architecture section and preserves the other sections, blueprints, and manuscript.`), {
        title: text('清空故事架构项', 'Clear architecture section'),
        confirmText: text('清空', 'Clear'),
        danger: true,
      }),
    )
    if (!projectSession) return
    const projectKey = projectSession.projectPath

    const { writeCoreContent } = await import('../../../services/vela-protocol')
    const success = await writeCoreContent(filePath, '', projectSession)
    if (!isProjectSessionCurrent(projectSession)) return
    if (!success) {
      toast.error(text(`清空「${f.label}」失败`, `Could not clear “${english.label}”`))
      return
    }

    const store = useEditorStore.getState()
    const tabId = createProjectArchTabId(projectKey, filePath)
    store.syncTabContent(tabId, '')
    store.markTabSaved(tabId, '')
    await onCleared()
    if (!isProjectSessionCurrent(projectSession)) return
    toast.success(text(`已清空「${f.label}」`, `Cleared “${english.label}”`))
  }

  const openItem = () => {
    openArchFile(filePath, label)
  }

  return (
    <HoverTip content={text(f.desc, english.desc)}>
    <div
      className="tree-item gap-1.5 cursor-pointer select-none"
      style={{ paddingLeft: 24 }}
      onClick={openItem}
      onContextMenu={e => showSidebarMenu([
        {
          key: 'open',
          label: text('打开文件', 'Open file'),
          icon: <FolderOpen size={13} />,
          onClick: openItem,
        },
        { key: 'div1', type: 'divider' as const },
        {
          key: 'copy-path',
          label: text('复制文件路径', 'Copy file path'),
          icon: <Copy size={13} />,
          onClick: () => navigator.clipboard.writeText(filePath).catch(() => { }),
        },
        ...(isCharacterProjection ? [] : [
          { key: 'div2', type: 'divider' as const },
          {
            key: 'delete',
            label: text(`清空${f.label}`, `Clear ${english.label}`),
            icon: <Trash2 size={13} />,
            danger: true,
            disabled: !isGenerated,
            onClick: clearArchFile,
          },
        ]),
      ], e)}
    >
      <span className="flex-shrink-0" style={{ color: 'var(--color-text-muted)' }}>{renderIcon(f.iconName, 13)}</span>
      <span
        className="text-sm flex-1 truncate"
        style={{ color: isGenerated ? 'var(--color-text)' : 'var(--color-text-secondary)' }}
      >
        {label}
      </span>
      {!isGenerated && (
        <span className="text-[0.7rem] flex-shrink-0" style={{ color: 'var(--color-text-muted)' }}>
          {text('待生成', 'Pending')}
        </span>
      )}
      {isGenerated && (
        <HoverTip content={text('已完成', 'Complete')}>
        <span
          className="flex-shrink-0"
          aria-label={text('已完成', 'Complete')}
          style={{ color: 'var(--color-success)', display: 'flex', alignItems: 'center' }}
        >
          <CheckCircle2 size={12} />
        </span>
        </HoverTip>
      )}
    </div>
    </HoverTip>
  )
}
