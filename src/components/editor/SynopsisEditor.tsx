import { useState, useEffect, useCallback, useRef } from 'react'
import { Map, CheckCircle2, Circle, RefreshCw, FileText, Save, RotateCcw, Bookmark, Sparkles } from 'lucide-react'
import { useProjectStore } from '../../stores/project-store'
import { useI18n } from '../i18n/use-i18n'
import { useEditorStore } from '../../stores/editor-store'
import { Button } from '../ui/Button'
import { EmptyState } from '../ui/EmptyState'
import { toast } from '../ui/Toast'
import { AutoGrowTextarea } from './AutoGrowTextarea'
import { SynopsisToc } from './SynopsisToc'

import { requireIpcSuccess } from '../../services/ipc-result'
import { handoffToArchitect } from '../../application/agent/assistant-handoff'
import { onArchFileUpdated } from '../../application/ui/events'
import {
  createProjectArchTabId,
  shouldSyncProjectArchTab,
} from './arch-file-refresh-policy'
import { LatestRequestGate } from './latest-request-gate'
import {
  captureProjectSession,
  isProjectSessionCurrent,
  isProjectSessionPath,
} from '../project-session-gate'
import type { ProjectSessionContext } from '../../shared/ipc-channels'
import { sameProjectSessionContext } from '../../shared/project-session-context'
import {
  groupSynopsisNodes,
  parseSynopsis,
  pickCurrentNodeId,
  reorderSynopsisVolumes,
  replaceSynopsisNodeBody,
  synopsisNodeBody,
  type ParsedSynopsis,
  type SynopsisNode,
} from './synopsis-outline-nodes'
import { dbCharacterRosterReadWithSession } from '../../services/clients/character-client'
import { dbProjectCoreGetWithSession, dbProjectCoreUpdateWithSession } from '../../services/clients/project-data-client'


const MIN_TOC_WIDTH = 120
const MAX_TOC_WIDTH = 500
const DEFAULT_TOC_WIDTH = 160

const SYNOPSIS_FILE_PATH = 'vela://core/synopsis'

/** 生成大纲所依赖的故事架构三块（用于「缺少权威输入」提示）。 */
type ArchInputKey = 'premise' | 'characters' | 'worldbuilding'

const ARCH_INPUT_LABELS: Record<ArchInputKey, [string, string]> = {
  premise: ['前提概要', 'premise summary'],
  characters: ['人物', 'characters'],
  worldbuilding: ['环境', 'setting'],
}

const EMPTY_OUTLINE: ParsedSynopsis = { title: '', nodes: [], markerStart: null, hasChapterLabels: false }

/**
 * 情节大纲（与故事架构、小说配置、章节蓝图并列的一级页面）。
 *
 * 左侧按结构拐点列出章节区间，右侧编辑该区间的大纲正文；保存时只把该段
 * 替换回整份大纲并写入数据库。AI 构思入口带入右侧「架构」助手。
 */
export default function SynopsisEditor({ projectKey }: { projectKey: string }) {
  const currentProject = useProjectStore(s => s.currentProject)
  const { text } = useI18n()
  const projectMatches = currentProject?.path === projectKey

  const [exists, setExists] = useState(false)
  const [wordCount, setWordCount] = useState(0)
  const [missingInputs, setMissingInputs] = useState<ArchInputKey[]>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [outlineText, setOutlineText] = useState('')
  const [parsed, setParsed] = useState<ParsedSynopsis>(EMPTY_OUTLINE)
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null)
  const [drafts, setDrafts] = useState<Record<string, string>>({})
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({})
  const [draggingVolumeIndex, setDraggingVolumeIndex] = useState<number | null>(null)
  const [dragOverVolumeIndex, setDragOverVolumeIndex] = useState<number | null>(null)

  const [tocWidth, setTocWidth] = useState(() => {
    try {
      const saved = Number(localStorage.getItem('synopsis_toc_width'))
      if (Number.isFinite(saved) && saved >= MIN_TOC_WIDTH && saved <= MAX_TOC_WIDTH) {
        return saved
      }
    } catch {
      // ignore
    }
    return DEFAULT_TOC_WIDTH
  })
  const [isResizingToc, setIsResizingToc] = useState(false)

  const handleSashPointerDown = useCallback((e: React.PointerEvent) => {
    e.preventDefault()
    setIsResizingToc(true)
    const startX = e.clientX
    const startWidth = tocWidth
    let lastWidth = startWidth

    document.body.style.cursor = 'col-resize'
    document.body.style.userSelect = 'none'

    const onPointerMove = (ev: PointerEvent) => {
      const delta = ev.clientX - startX
      const nextWidth = Math.min(Math.max(startWidth + delta, MIN_TOC_WIDTH), MAX_TOC_WIDTH)
      lastWidth = nextWidth
      setTocWidth(nextWidth)
    }

    const onPointerUp = () => {
      setIsResizingToc(false)
      document.body.style.cursor = ''
      document.body.style.userSelect = ''
      window.removeEventListener('pointermove', onPointerMove)
      window.removeEventListener('pointerup', onPointerUp)
      try {
        localStorage.setItem('synopsis_toc_width', String(lastWidth))
      } catch {
        // ignore
      }
    }

    window.addEventListener('pointermove', onPointerMove)
    window.addEventListener('pointerup', onPointerUp)
  }, [tocWidth])
  const requestGate = useRef(new LatestRequestGate())
  /** 右侧整份文档的滚动容器与各段落元素（左侧目录滚动定位用）。 */
  const scrollRef = useRef<HTMLDivElement | null>(null)
  const sectionRefs = useRef<Record<string, HTMLElement | null>>({})

  const loadStatus = useCallback(async () => {
    await Promise.resolve()
    const projectSession = captureProjectSession(currentProject)
    if (!projectMatches || !projectSession || !isProjectSessionPath(projectSession, projectKey)) {
      requestGate.current.begin()
      setExists(false)
      setWordCount(0)
      setMissingInputs([])
      setOutlineText('')
      setParsed(EMPTY_OUTLINE)
      setSelectedNodeId(null)
      setDrafts({})
      setCollapsedGroups({})
      setLoading(false)
      return
    }
    const projectPath = projectSession.projectPath
    const requestId = requestGate.current.begin()
    setLoading(true)
    const [core, roster] = await Promise.all([
      dbProjectCoreGetWithSession(projectSession, projectPath),
      dbCharacterRosterReadWithSession(projectSession, projectPath),
    ])
    const dbSynopsis = core?.synopsis || ''

    if (!requestGate.current.isLatest(requestId) || !isProjectSessionCurrent(projectSession)) return
    const generated = dbSynopsis.length > 50
    const missing: ArchInputKey[] = []
    if ((core?.premise?.length ?? 0) <= 50) missing.push('premise')
    if (roster?.status !== 'ready') missing.push('characters')
    if ((core?.worldbuilding?.length ?? 0) <= 50) missing.push('worldbuilding')

    const nextParsed = parseSynopsis(dbSynopsis)
    setExists(generated)
    setWordCount(generated ? dbSynopsis.length : 0)
    setMissingInputs(generated ? [] : missing)
    setOutlineText(dbSynopsis)
    setParsed(nextParsed)
    // 外部重新生成后，只保留仍然存在的节点的未保存草稿。
    setDrafts(current => {
      const ids = new Set(nextParsed.nodes.map(node => node.id))
      const kept = Object.entries(current).filter(([id]) => ids.has(id))
      return kept.length === Object.keys(current).length ? current : Object.fromEntries(kept)
    })
    setSelectedNodeId(current => (
      current && nextParsed.nodes.some(node => node.id === current)
        ? current
        : nextParsed.nodes[0]?.id ?? null
    ))
    setLoading(false)
  }, [currentProject, projectKey, projectMatches])

  useEffect(() => {
    const timer = setTimeout(() => { void loadStatus() }, 0)
    return () => clearTimeout(timer)
  }, [loadStatus])

  useEffect(() => {
    const matches = (payload: { projectSession: ProjectSessionContext; runId: string }) => {
      const projectSession = captureProjectSession(currentProject)
      return !!projectSession
        && isProjectSessionCurrent(projectSession)
        && sameProjectSessionContext(projectSession, payload.projectSession)
    }
    const unsubUpdated = onArchFileUpdated((payload) => {
      if (!matches(payload)) return
      void loadStatus()
    })
    return () => { unsubUpdated() }
  }, [currentProject, loadStatus])

  const handleOpenArchitect = () => {
    const projectSession = captureProjectSession(currentProject)
    if (!projectMatches || !projectSession || !isProjectSessionPath(projectSession, projectKey)) return
    if (!isProjectSessionCurrent(projectSession)) return
    handoffToArchitect({
      section: 'synopsis',
      regenerate: exists,
    })
  }

  /** 打开情节大纲的完整文本视图（arch-file 标签页）。 */
  const openFullView = async () => {
    const projectSession = captureProjectSession(currentProject)
    if (!projectMatches || !projectSession || !isProjectSessionPath(projectSession, projectKey)) return
    const store = useEditorStore.getState()
    const tabId = createProjectArchTabId(projectKey, SYNOPSIS_FILE_PATH)
    const core = await dbProjectCoreGetWithSession(projectSession, projectSession.projectPath)
    if (!isProjectSessionCurrent(projectSession)) return
    const content = core?.synopsis || ''
    const existing = store.tabs.find(tab => tab.id === tabId)
    if (existing) {
      store.setActiveTab(tabId)
      if (shouldSyncProjectArchTab(existing, projectKey)) {
        store.syncTabContent(tabId, content)
        store.markTabSaved(tabId, content)
      }
      return
    }
    store.openFile({
      id: tabId,
      name: text('故事大纲', 'Story outline'),
      type: 'arch-file',
      filePath: SYNOPSIS_FILE_PATH,
      content,
      savedContent: content,
      projectKey,
    })
  }

  /** 左侧目录点击：选中并把右侧文档滚动到该段。 */
  const scrollToNode = useCallback((nodeId: string) => {
    setSelectedNodeId(nodeId)
    const container = scrollRef.current
    const element = sectionRefs.current[nodeId]
    if (!container || !element) return
    const top = element.getBoundingClientRect().top
      - container.getBoundingClientRect().top
      + container.scrollTop
    container.scrollTo({ top: Math.max(0, top - 8) })
  }, [])

  /** 右侧滚动时反查当前所在段落，让目录高亮跟随。 */
  const handleDocumentScroll = useCallback(() => {
    const container = scrollRef.current
    const nodes = parsed.nodes
    if (!container || nodes.length === 0) return
    const containerTop = container.getBoundingClientRect().top
    const offsets: Array<{ id: string; top: number }> = []
    for (const node of nodes) {
      const element = sectionRefs.current[node.id]
      if (!element) continue
      offsets.push({ id: node.id, top: element.getBoundingClientRect().top - containerTop })
    }
    const current = pickCurrentNodeId(
      offsets,
      container.scrollTop,
      container.clientHeight,
      container.scrollHeight,
    )
    if (!current) return
    setSelectedNodeId(previous => (previous === current ? previous : current))
  }, [parsed.nodes])

  if (!projectMatches) {
    return (
      <div className="h-full flex items-center justify-center">
        <EmptyState
          icon={<Map size={36} />}
          message={text('请先打开项目', 'Open a project to continue')}
          opacity={0.4}
        />
      </div>
    )
  }

  const disabled = loading || !projectMatches
  const groups = groupSynopsisNodes(parsed.nodes)
  const selectedGroupId = groups.find(group => group.nodes.some(node => node.id === selectedNodeId))?.id ?? null
  // 默认只展开当前选中项所在的分组，其余按每 10 章折叠；手动展开/折叠优先。
  const isGroupOpen = (groupId: string) => collapsedGroups[groupId] ?? groupId === selectedGroupId
  const toggleGroup = (groupId: string) => {
    setCollapsedGroups(current => ({ ...current, [groupId]: !(current[groupId] ?? groupId === selectedGroupId) }))
  }
  const dirtyCount = Object.keys(drafts).length
  const markerText = parsed.markerStart === null ? '' : outlineText.slice(parsed.markerStart).trim()

  /** 编辑某个结构节点的正文；与原文一致时撤销该节点的草稿标记。 */
  const handleNodeBodyChange = (node: SynopsisNode, value: string) => {
    setDrafts(current => {
      if (value === synopsisNodeBody(node)) {
        if (current[node.id] === undefined) return current
        const next = { ...current }
        delete next[node.id]
        return next
      }
      return { ...current, [node.id]: value }
    })
  }

  const handleDiscardNodes = (nodeIds: readonly string[]) => {
    setDrafts(current => {
      let changed = false
      const next = { ...current }
      for (const nodeId of nodeIds) {
        if (next[nodeId] === undefined) continue
        delete next[nodeId]
        changed = true
      }
      return changed ? next : current
    })
  }

  /** 把草稿段的正文替换回整份大纲并保存；从后往前替换，前面的偏移不受影响。 */
  const saveNodes = async (nodeIds: readonly string[]) => {
    const projectSession = captureProjectSession(currentProject)
    if (!projectMatches || !projectSession || !isProjectSessionPath(projectSession, projectKey)) return
    if (!isProjectSessionCurrent(projectSession)) return
    const targets = parsed.nodes
      .filter(node => nodeIds.includes(node.id) && drafts[node.id] !== undefined)
      .sort((a, b) => b.bodyStart - a.bodyStart)
    if (targets.length === 0) return
    setSaving(true)
    try {
      let nextText = outlineText
      for (const node of targets) {
        nextText = replaceSynopsisNodeBody(nextText, node, drafts[node.id])
      }
      requireIpcSuccess(
        await dbProjectCoreUpdateWithSession(projectSession, { synopsis: nextText }, projectSession.projectPath),
        text('保存故事大纲', 'Save plot'),
      )
      if (!isProjectSessionCurrent(projectSession)) return
      setOutlineText(nextText)
      setParsed(parseSynopsis(nextText))
      setDrafts(current => {
        const next = { ...current }
        for (const node of targets) delete next[node.id]
        return next
      })
      const tabId = createProjectArchTabId(projectKey, SYNOPSIS_FILE_PATH)
      const store = useEditorStore.getState()
      if (store.tabs.some(tab => tab.id === tabId)) {
        store.syncTabContent(tabId, nextText)
        store.markTabSaved(tabId, nextText)
      }
      toast.success(text('故事大纲已保存', 'Plot saved'))
      await loadStatus()
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error)
      toast.error(text(`保存失败：${detail}`, `Could not save: ${detail}`))
    } finally {
      if (isProjectSessionCurrent(projectSession)) setSaving(false)
    }
  }

  /** 拖拽调整分卷顺序：重新排序 Markdown 文本中的分卷大块并保存 */
  const handleDropVolume = async (targetVolumeIndex: number) => {
    if (draggingVolumeIndex === null || draggingVolumeIndex === targetVolumeIndex) {
      setDraggingVolumeIndex(null)
      setDragOverVolumeIndex(null)
      return
    }
    const projectSession = captureProjectSession(currentProject)
    if (!projectMatches || !projectSession || !isProjectSessionPath(projectSession, projectKey)) return
    if (!isProjectSessionCurrent(projectSession)) return

    const current = outlineText
    const reordered = reorderSynopsisVolumes(current, draggingVolumeIndex, targetVolumeIndex)
    setDraggingVolumeIndex(null)
    setDragOverVolumeIndex(null)
    if (reordered === current) return

    setSaving(true)
    try {
      requireIpcSuccess(
        await dbProjectCoreUpdateWithSession(projectSession, { synopsis: reordered }, projectSession.projectPath),
        text('调整分卷顺序', 'Reorder volumes'),
      )
      if (!isProjectSessionCurrent(projectSession)) return
      setOutlineText(reordered)
      setParsed(parseSynopsis(reordered))
      const tabId = createProjectArchTabId(projectKey, SYNOPSIS_FILE_PATH)
      const store = useEditorStore.getState()
      if (store.tabs.some(tab => tab.id === tabId)) {
        store.syncTabContent(tabId, reordered)
        store.markTabSaved(tabId, reordered)
      }
      toast.success(text('已调整分卷顺序', 'Volume order updated'))
      await loadStatus()
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error)
      toast.error(text(`调序失败：${detail}`, `Failed to reorder: ${detail}`))
    } finally {
      if (isProjectSessionCurrent(projectSession)) setSaving(false)
    }
  }

  return (
    <div className="h-full flex flex-col overflow-hidden">
      {/* 顶部工具栏：生成入口与视图切换 */}
      <div
        className="flex items-center justify-between gap-2 px-3 h-10 flex-shrink-0 border-b"
        style={{ borderColor: 'var(--color-border)', backgroundColor: 'var(--color-sidebar)' }}
      >
        <div className="flex items-center gap-1.5 min-w-0">
          <Map size={14} style={{ color: 'var(--color-text-muted)' }} />
          <span className="text-sm font-medium" style={{ color: 'var(--color-text)' }}>
            {text('故事大纲', 'Story outline')}
          </span>
          {parsed.nodes.length > 0 && (
            <span className="text-xs" style={{ color: 'var(--color-text-muted)' }}>
              {text(`${parsed.nodes.length} 段`, `${parsed.nodes.length} sections`)}
            </span>
          )}
          {dirtyCount > 0 && (
            <span className="inline-flex items-center gap-1 text-[0.7rem]" style={{ color: 'var(--color-accent)' }}>
              <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: 'currentColor' }} />
              {text(`未保存 ${dirtyCount} 段`, `${dirtyCount} unsaved`)}
            </span>
          )}
        </div>
        <div className="flex items-center gap-1.5">
          {dirtyCount > 0 && (
            <Button
              variant="outline"
              size="sm"
              className="gap-1.5"
              disabled={saving}
              onClick={() => void saveNodes(Object.keys(drafts))}
              title={text('保存全部未保存的段落', 'Save every unsaved section')}
            >
              <Save size={12} />
              {saving ? text('保存中...', 'Saving...') : text('保存全部', 'Save all')}
            </Button>
          )}
          <Button
            variant="ai"
            size="sm"
            onClick={handleOpenArchitect}
            disabled={disabled}
            title={text('交给架构助手共同构思或修改故事大纲', 'Collaborate with the Architect assistant on your plot outline')}
          >
            <Sparkles size={12} />
            {exists ? text('AI 完善大纲', 'Refine with AI') : text('AI 构思大纲', 'Plan with AI')}
          </Button>
          <Button
            variant="ghost"
            size="icon"
            onClick={() => void loadStatus()}
            title={text('刷新状态', 'Refresh status')}
          >
            <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="gap-1.5"
            onClick={() => void openFullView()}
            title={text('打开完整文本视图，可手动编辑整份大纲', 'Open the full text view to edit the whole outline')}
          >
            <FileText size={12} />
            {text('完整视图', 'Full view')}
          </Button>
        </div>
      </div>

      {/* 状态条：进度徽标、字数与依赖提醒 */}
      <div
        className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2 flex-shrink-0 border-b text-xs"
        style={{ borderColor: 'var(--color-border)', backgroundColor: 'var(--color-panel)' }}
      >
        <span className="flex items-center gap-1.5">
          {exists
            ? <CheckCircle2 size={13} style={{ color: 'var(--color-success)' }} />
            : <Circle size={13} style={{ color: 'var(--color-text-muted)' }} />}
          {exists ? (
            <span className="px-1.5 py-0.5 rounded font-medium bg-green-500/10 text-[var(--color-success-text)]">
              {text('已生成', 'Generated')}
            </span>
          ) : (
            <span
              className="px-1.5 py-0.5 rounded"
              style={{ backgroundColor: 'rgba(var(--color-accent-rgb,99 102 241),0.1)', color: 'var(--color-accent)' }}
            >
              {text('待编写', 'Empty')}
            </span>
          )}
          {wordCount > 0 && (
            <span style={{ color: 'var(--color-text-muted)' }}>
              {wordCount.toLocaleString()} {text('字符', 'characters')}
            </span>
          )}
        </span>

        {missingInputs.length > 0 && (
          <span className="leading-relaxed" style={{ color: 'var(--color-warning-text)' }}>
            {text(
              `建议先在「故事架构」完成：${missingInputs.map(key => text(...ARCH_INPUT_LABELS[key])).join('、')}，否则故事大纲缺少权威输入。`,
              `Finish these in Story architecture first: ${missingInputs.map(key => text(...ARCH_INPUT_LABELS[key])).join(', ')}.`,
            )}
          </span>
        )}
      </div>

      {/* 主区域：左侧章节区间列表 + 右侧大纲正文 */}
      <div className="flex-1 flex overflow-hidden">
        <SynopsisToc
          parsed={parsed}
          groups={groups}
          tocWidth={tocWidth}
          minWidth={MIN_TOC_WIDTH}
          maxWidth={MAX_TOC_WIDTH}
          isGroupOpen={isGroupOpen}
          drafts={drafts}
          selectedGroupId={selectedGroupId}
          selectedNodeId={selectedNodeId}
          draggingVolumeIndex={draggingVolumeIndex}
          dragOverVolumeIndex={dragOverVolumeIndex}
          onSetDragOverVolumeIndex={setDragOverVolumeIndex}
          onSetDraggingVolumeIndex={setDraggingVolumeIndex}
          onDropVolume={handleDropVolume}
          onToggleGroup={toggleGroup}
          onScrollToNode={scrollToNode}
        />

        {/* 目录宽度拖拽分割条 */}
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label={text('调整目录宽度', 'Resize table of contents')}
          className={`relative flex-shrink-0 w-1 cursor-col-resize select-none transition-colors ${
            isResizingToc ? 'bg-[var(--color-accent)]' : 'hover:bg-[var(--color-accent)] hover:opacity-75'
          }`}
          style={{
            backgroundColor: isResizingToc ? 'var(--color-accent)' : undefined,
          }}
          onPointerDown={handleSashPointerDown}
        >
          <div className="absolute inset-y-0 -left-1.5 -right-1.5 z-20" />
        </div>

        {/* 右侧：整份大纲拼接成一篇文档，左侧目录负责滚动定位 */}
        <div
          ref={scrollRef}
          onScroll={handleDocumentScroll}
          data-testid="synopsis-document"
          className="flex-1 overflow-y-auto relative"
        >
          {parsed.nodes.length === 0 ? (
            <div className="h-full flex items-center justify-center">
              <EmptyState
                icon={<Map size={36} />}
                message={text(
                  '尚未编写故事大纲，点击右上角「AI 构思大纲」或打开完整视图开始。',
                  'No plot yet. Use “Plan with AI” or open Full view to start.',
                )}
                opacity={0.4}
              />
            </div>
          ) : (
            <div className="w-full px-6 py-5">
              <h1 className="text-base font-bold mb-4" style={{ color: 'var(--color-text)' }}>
                {parsed.title || text('故事大纲', 'Story outline')}
              </h1>

              <div className="space-y-1">
                {parsed.nodes.map((node, nodeIdx) => {
                  const body = drafts[node.id] ?? synopsisNodeBody(node)
                  const dirty = drafts[node.id] !== undefined
                  const active = node.id === selectedNodeId
                  const isNewVolume = Boolean(node.volume && (nodeIdx === 0 || parsed.nodes[nodeIdx - 1]?.volume !== node.volume))
                  return (
                    <div key={node.id}>
                      {isNewVolume && (
                        <div
                          className="flex items-center gap-2 pt-6 pb-2 mb-2 border-b"
                          style={{ borderColor: 'var(--color-border)' }}
                        >
                          <Bookmark size={14} style={{ color: 'var(--color-accent)' }} />
                          <span className="text-sm font-bold" style={{ color: 'var(--color-text)' }}>
                            {node.volume}
                          </span>
                        </div>
                      )}
                      <section
                        ref={element => { sectionRefs.current[node.id] = element }}
                        data-node-id={node.id}
                        className="rounded-md px-3 py-2 transition-colors"
                        style={{ backgroundColor: active ? 'var(--color-hover)' : 'transparent' }}
                      >
                        <div className="flex items-center gap-2 mb-1">
                          <h2 className="text-sm font-bold truncate" style={{ color: 'var(--color-text)' }}>
                            {node.label}
                            {node.title ? `：${node.title}` : ''}
                          </h2>
                          {node.volume && (
                            <span
                              className="text-[0.7rem] px-1 py-0.5 rounded flex-shrink-0"
                              style={{ backgroundColor: 'var(--color-active)', color: 'var(--color-text-muted)' }}
                            >
                              {node.volume.split(/[:：]/)[0]}
                            </span>
                          )}
                          {dirty && (
                            <span
                              aria-hidden="true"
                              className="h-1.5 w-1.5 rounded-full flex-shrink-0"
                              style={{ backgroundColor: 'var(--color-accent)' }}
                            />
                          )}
                          <span className="flex-1" />
                          {dirty && (
                            <>
                              <Button
                                variant="ghost"
                                size="sm"
                                className="gap-1"
                                disabled={saving}
                                onClick={() => handleDiscardNodes([node.id])}
                                aria-label={text(`放弃「${node.label}」的修改`, `Discard changes to ${node.label}`)}
                                title={text(`放弃「${node.label}」的修改`, `Discard changes to ${node.label}`)}
                              >
                                <RotateCcw size={11} />
                              </Button>
                              <Button
                                variant="outline"
                                size="sm"
                                className="gap-1"
                                disabled={saving}
                                onClick={() => void saveNodes([node.id])}
                                aria-label={text(`保存「${node.label}」`, `Save ${node.label}`)}
                                title={text(`保存「${node.label}」`, `Save ${node.label}`)}
                              >
                                <Save size={11} />
                                {text('保存', 'Save')}
                              </Button>
                            </>
                          )}
                        </div>
                        <AutoGrowTextarea
                          value={body}
                          onChange={value => handleNodeBodyChange(node, value)}
                          ariaLabel={text(`${node.label}的大纲正文`, `Outline body of ${node.label}`)}
                          placeholder={text('写下这个章节区间的结构拐点…', 'Describe the turning points for this chapter range…')}
                          listenWindowResize
                          style={{ color: 'var(--color-text-secondary)' }}
                          onFocus={event => { event.currentTarget.style.backgroundColor = 'var(--color-panel)' }}
                          onBlur={event => { event.currentTarget.style.backgroundColor = 'transparent' }}
                        />
                      </section>
                    </div>
                  )
                })}
              </div>

              {markerText && (
                <p
                  className="mt-5 pt-3 text-[0.7rem] leading-relaxed border-t"
                  style={{ borderColor: 'var(--color-border)', color: 'var(--color-text-muted)' }}
                >
                  {markerText}
                </p>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
