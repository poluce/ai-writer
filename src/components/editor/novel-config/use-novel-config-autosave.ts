import { useCallback, useEffect, useRef, useState } from 'react'
import { registerEditorExitSaveHandler } from '../../../stores/editor-store'
import { useProjectStore } from '../../../stores/project-store'
import { useWorkflowStore } from '../../../stores/workflow-store'
import { useI18n } from '../../i18n/use-i18n'
import {
  captureProjectSession,
  isProjectSessionCurrent,
  isProjectSessionPath,
} from '../../project-session-gate'
import { AUTO_SAVE_DELAY_MS } from './novel-config-content'

export type AutoSaveState = 'idle' | 'saved' | 'pending' | 'saving' | 'error'

export interface NovelConfigAutoSave {
  autoSaveState: AutoSaveState
  scheduleAutoSave: () => void
  markSaved: () => void
}

/**
 * 自动保存生命周期：
 * - 700ms 防抖（待保存 → 保存中 → 已自动保存/保存失败）
 * - 保存进行中再次触发会合并为一次排队保存
 * - 注册编辑器退出保存处理器，退出前立刻落盘
 * - 卸载时若仍有待保存计时器，同样立刻落盘（不再更新已卸载组件的状态）
 */
export function useNovelConfigAutoSave(projectKey: string): NovelConfigAutoSave {
  const saveProject = useProjectStore(s => s.saveProject)
  const { text } = useI18n()
  const [autoSaveState, setAutoSaveState] = useState<AutoSaveState>('idle')

  const autoSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const saveInFlightRef = useRef(false)
  const saveQueuedRef = useRef(false)
  const mountedRef = useRef(true)
  const exitSaveRef = useRef<() => Promise<void>>(async () => undefined)

  const persistConfig = useCallback(async () => {
    if (saveInFlightRef.current) {
      saveQueuedRef.current = true
      return
    }

    saveInFlightRef.current = true
    if (mountedRef.current) setAutoSaveState('saving')
    try {
      do {
        saveQueuedRef.current = false
        const project = useProjectStore.getState().currentProject
        const projectSession = captureProjectSession(project)
        if (!project || project.path !== projectKey || !projectSession || !isProjectSessionPath(projectSession, projectKey)) {
          return
        }
        const saved = await saveProject(projectSession)
        if (!isProjectSessionCurrent(projectSession)) return
        if (!saved) throw new Error(text('项目配置未能写入磁盘', 'The project configuration could not be written to disk.'))
      } while (saveQueuedRef.current)
      if (mountedRef.current) setAutoSaveState('saved')
    } catch (error) {
      console.error('[NovelConfigEditor] 自动保存失败:', error)
      useWorkflowStore.getState().addLog('error', text(`保存失败：${error}`, `Save failed: ${error}`))
      if (mountedRef.current) setAutoSaveState('error')
    } finally {
      saveInFlightRef.current = false
    }
  }, [projectKey, saveProject, text])

  const persistRef = useRef(persistConfig)
  useEffect(() => {
    persistRef.current = persistConfig
  }, [persistConfig])

  const scheduleAutoSave = useCallback(() => {
    if (!mountedRef.current) return
    setAutoSaveState('pending')
    if (autoSaveTimerRef.current) clearTimeout(autoSaveTimerRef.current)
    autoSaveTimerRef.current = setTimeout(() => {
      autoSaveTimerRef.current = null
      void persistRef.current()
    }, AUTO_SAVE_DELAY_MS)
  }, [])

  useEffect(() => {
    registerEditorExitSaveHandler({
      type: 'config',
      projectKey,
      save: () => exitSaveRef.current(),
    })
  }, [projectKey])

  useEffect(() => {
    exitSaveRef.current = async () => {
      if (autoSaveTimerRef.current) {
        clearTimeout(autoSaveTimerRef.current)
        autoSaveTimerRef.current = null
      }
      await persistRef.current()
    }
  })

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      if (autoSaveTimerRef.current) {
        clearTimeout(autoSaveTimerRef.current)
        autoSaveTimerRef.current = null
        void persistRef.current()
      }
    }
  }, [])

  const markSaved = useCallback(() => {
    if (mountedRef.current) setAutoSaveState('saved')
  }, [])

  return { autoSaveState, scheduleAutoSave, markSaved }
}
