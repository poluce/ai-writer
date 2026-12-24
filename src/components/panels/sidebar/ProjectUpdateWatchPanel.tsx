import { useEffect, useMemo, useRef, useState } from 'react'
import { Folder, FileText, X } from 'lucide-react'

import type { FileNode } from '../../../shared/ipc-channels'
import {
  DEFAULT_PROJECT_UPDATE_WATCH_SETTINGS,
  isExcludedWatchPath,
  normalizeProjectUpdateWatchSettings,
  projectRelativeWatchPath,
  type ProjectUpdateWatchSettings,
} from '../../../shared/project-update-watch'
import {
  projectUpdateWatchGetWithSession,
  projectUpdateWatchSaveWithSession,
} from '../../../services/clients/project-client'
import { useProjectStore } from '../../../stores/project-store'
import { captureProjectSession, isProjectSessionCurrent } from '../../project-session-gate'
import { useI18n } from '../../i18n/use-i18n'
import { HoverTip } from '../../ui/HoverTip'
import { Switch } from '../../ui/Switch'

type SaveState = 'idle' | 'saving' | 'saved' | 'error'

interface WatchTreeItem {
  name: string
  relativePath: string
  isDir: boolean
  depth: number
}

const RESOURCE_TOGGLES: Array<{
  key: keyof Omit<ProjectUpdateWatchSettings, 'files'>
  zh: string
  en: string
  tipZh: string
  tipEn: string
}> = [
  {
    key: 'projectInformation',
    zh: '项目信息',
    en: 'Project facts',
    tipZh: '作品设定或故事架构变更时通知助手',
    tipEn: 'Notify assistants when story settings or architecture change',
  },
  {
    key: 'architecture',
    zh: '故事架构',
    en: 'Story architecture',
    tipZh: '前提、世界观或梗概变更时通知助手',
    tipEn: 'Notify when premise, worldbuilding, or synopsis change',
  },
  {
    key: 'blueprint',
    zh: '章节细纲',
    en: 'Chapter briefs',
    tipZh: '章节细纲变更时通知助手',
    tipEn: 'Notify when chapter briefs change',
  },
  {
    key: 'characters',
    zh: '角色名册',
    en: 'Characters',
    tipZh: '角色名册变更时通知助手',
    tipEn: 'Notify when the character roster changes',
  },
  {
    key: 'narrativeThreads',
    zh: '叙事线',
    en: 'Narrative threads',
    tipZh: '叙事线变更时通知助手',
    tipEn: 'Notify when narrative threads change',
  },
  {
    key: 'interfaceState',
    zh: '界面状态',
    en: 'Interface state',
    tipZh: '把当前标签、布局和未保存状态附到每条用户消息；关闭后模型收不到这份快照',
    tipEn: 'Attach current tabs, layout, and unsaved state to each user message. Off means the model does not receive that snapshot.',
  },
]

function flattenWatchTree(
  nodes: FileNode[],
  projectRoot: string,
  depth = 0,
): WatchTreeItem[] {
  const items: WatchTreeItem[] = []
  for (const node of nodes) {
    const relativePath = projectRelativeWatchPath(projectRoot, node.path)
    if (!relativePath || isExcludedWatchPath(relativePath)) continue
    items.push({
      name: node.name,
      relativePath: relativePath.replace(/\\/g, '/'),
      isDir: node.isDir,
      depth,
    })
    if (node.isDir && node.children?.length) {
      items.push(...flattenWatchTree(node.children, projectRoot, depth + 1))
    }
  }
  return items
}

export default function ProjectUpdateWatchPanel({
  onClose,
}: {
  onClose: () => void
}) {
  const { text } = useI18n()
  const currentProject = useProjectStore(s => s.currentProject)
  const fileTree = useProjectStore(s => s.fileTree)
  const [settings, setSettings] = useState<ProjectUpdateWatchSettings>(DEFAULT_PROJECT_UPDATE_WATCH_SETTINGS)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [saveState, setSaveState] = useState<SaveState>('idle')
  const [saveError, setSaveError] = useState<string | null>(null)
  const saveSequence = useRef(0)

  const projectRoot = currentProject?.path ?? ''
  const watchTree = useMemo(
    () => flattenWatchTree(fileTree, projectRoot),
    [fileTree, projectRoot],
  )
  const watched = useMemo(
    () => new Set(settings.files.map(item => item.replace(/\\/g, '/'))),
    [settings.files],
  )

  useEffect(() => {
    const projectSession = captureProjectSession(currentProject)
    if (!projectSession) return
    let cancelled = false
    const timer = window.setTimeout(() => {
      setLoadError(null)
      void projectUpdateWatchGetWithSession(projectSession)
        .then((result) => {
          if (cancelled || !isProjectSessionCurrent(projectSession)) return
          if (!result.success) {
            setSettings(DEFAULT_PROJECT_UPDATE_WATCH_SETTINGS)
            setLoadError(result.error ?? text('无法读取监听设置', 'Could not load watch settings'))
            return
          }
          setSettings(normalizeProjectUpdateWatchSettings(result.settings))
        })
        .catch((error: unknown) => {
          if (cancelled || !isProjectSessionCurrent(projectSession)) return
          setSettings(DEFAULT_PROJECT_UPDATE_WATCH_SETTINGS)
          setLoadError(error instanceof Error ? error.message : text('无法读取监听设置', 'Could not load watch settings'))
        })
    }, 0)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [currentProject, text])

  async function persist(next: ProjectUpdateWatchSettings): Promise<void> {
    const projectSession = captureProjectSession(currentProject)
    if (!projectSession) return
    const requestId = ++saveSequence.current
    setSettings(next)
    setSaveState('saving')
    setSaveError(null)
    try {
      const result = await projectUpdateWatchSaveWithSession(projectSession, next)
      if (requestId !== saveSequence.current || !isProjectSessionCurrent(projectSession)) return
      if (!result.success) {
        setSaveState('error')
        setSaveError(result.error ?? text('保存失败', 'Save failed'))
        return
      }
      setSaveState('saved')
    } catch (error) {
      if (requestId !== saveSequence.current || !isProjectSessionCurrent(projectSession)) return
      setSaveState('error')
      setSaveError(error instanceof Error ? error.message : text('保存失败', 'Save failed'))
    }
  }

  function toggleResource(key: keyof Omit<ProjectUpdateWatchSettings, 'files'>): void {
    void persist({ ...settings, [key]: !settings[key] })
  }

  function addPath(relativePath: string): void {
    if (watched.has(relativePath) || isExcludedWatchPath(relativePath)) return
    void persist({ ...settings, files: [...settings.files, relativePath] })
  }

  function removePath(relativePath: string): void {
    const target = relativePath.replace(/\\/g, '/')
    void persist({
      ...settings,
      files: settings.files.filter(item => item.replace(/\\/g, '/') !== target),
    })
  }

  return (
    <div
      className="absolute left-2 right-2 top-[44px] z-20 flex max-h-[min(70vh,520px)] flex-col overflow-hidden rounded-lg shadow-lg"
      style={{
        backgroundColor: 'var(--color-panel)',
        border: '1px solid var(--color-border)',
      }}
      role="dialog"
      aria-label={text('更新监听', 'Update watch')}
    >
      <div className="flex items-center gap-2 px-3 py-2" style={{ borderBottom: '1px solid var(--color-border)' }}>
        <span className="text-xs font-medium" style={{ color: 'var(--color-text)' }}>
          {text('更新监听', 'Update watch')}
        </span>
        <span
          className="ml-auto text-[0.65rem]"
          style={{
            color: saveState === 'error'
              ? 'var(--color-danger-text, var(--color-error-text, var(--color-text-muted)))'
              : saveState === 'saved'
                ? 'var(--color-success-text)'
                : 'var(--color-text-muted)',
          }}
        >
          {saveState === 'saving' && text('保存中', 'Saving')}
          {saveState === 'saved' && text('已保存', 'Saved')}
          {saveState === 'error' && (saveError ?? text('保存失败', 'Save failed'))}
          {saveState === 'idle' && text('更改后立即保存', 'Saved as you change')}
        </span>
        <HoverTip content={text('关闭', 'Close')}>
        <button
          type="button"
          onClick={onClose}
          aria-label={text('关闭', 'Close')}
          className="flex h-6 w-6 items-center justify-center rounded hover:bg-[var(--color-hover)]"
          style={{ color: 'var(--color-text-muted)' }}
        >
          <X size={13} />
        </button>
        </HoverTip>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-3 py-2">
        {loadError && (
          <p className="mb-2 text-[0.68rem]" style={{ color: 'var(--color-danger-text, var(--color-error-text, var(--color-text-muted)))' }}>
            {loadError}
          </p>
        )}

        <div className="mb-3 flex flex-col gap-1.5">
          {RESOURCE_TOGGLES.map((item) => {
            const tip = text(item.tipZh, item.tipEn)
            return (
              <HoverTip key={item.key} content={tip}>
                <label className="flex items-center justify-between gap-2">
                  <span className="min-w-0 text-xs" style={{ color: 'var(--color-text)' }}>
                    {text(item.zh, item.en)}
                  </span>
                  <Switch
                    checked={settings[item.key]}
                    onCheckedChange={() => toggleResource(item.key)}
                    aria-label={text(item.zh, item.en)}
                  />
                </label>
              </HoverTip>
            )
          })}
        </div>

        <div className="mb-1 text-[0.68rem] font-medium" style={{ color: 'var(--color-text-muted)' }}>
          {text('监听文件', 'Watched files')}
        </div>
        {settings.files.length === 0 ? (
          <p className="mb-2 text-[0.68rem]" style={{ color: 'var(--color-text-muted)' }}>
            {text('尚未添加文件或文件夹', 'No files or folders added')}
          </p>
        ) : (
          <ul className="mb-2 flex flex-col gap-1">
            {settings.files.map(relativePath => {
              const displayPath = relativePath.replace(/\\/g, '/')
              return (
              <li key={displayPath} className="flex items-center gap-1.5">
                <span className="min-w-0 flex-1 truncate text-xs" style={{ color: 'var(--color-text)' }}>
                  {displayPath}
                </span>
                <HoverTip content={text('移除', 'Remove')}>
                <button
                  type="button"
                  onClick={() => removePath(relativePath)}
                  aria-label={text(`移除 ${displayPath}`, `Remove ${displayPath}`)}
                  className="flex h-5 w-5 items-center justify-center rounded hover:bg-[var(--color-hover)]"
                  style={{ color: 'var(--color-text-muted)' }}
                >
                  <X size={11} />
                </button>
                </HoverTip>
              </li>
              )
            })}
          </ul>
        )}

        <div className="mb-1 text-[0.68rem] font-medium" style={{ color: 'var(--color-text-muted)' }}>
          {text('从项目文件添加', 'Add from project files')}
        </div>
        {watchTree.length === 0 ? (
          <p className="text-[0.68rem]" style={{ color: 'var(--color-text-muted)' }}>
            {text('没有可添加的文件', 'No files available to add')}
          </p>
        ) : (
          <div className="flex flex-col">
            {watchTree.map(item => {
              const alreadyWatched = watched.has(item.relativePath)
              return (
                <button
                  key={item.relativePath}
                  type="button"
                  disabled={alreadyWatched}
                  onClick={() => addPath(item.relativePath)}
                  className="flex items-center gap-1.5 rounded px-1 py-0.5 text-left hover:bg-[var(--color-hover)] disabled:opacity-40"
                  style={{ paddingLeft: 4 + item.depth * 12 }}
                >
                  {item.isDir
                    ? <Folder size={12} style={{ color: 'var(--color-text-muted)' }} />
                    : <FileText size={12} style={{ color: 'var(--color-text-muted)' }} />}
                  <span className="min-w-0 truncate text-xs" style={{ color: 'var(--color-text)' }}>
                    {item.name}
                  </span>
                </button>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}
