import { useCallback, useEffect, useState } from 'react'

import type { DraftAnnotation } from '../../../shared/draft-annotation'
import type { ProjectData } from '../../../shared/ipc-channels'
import {
  dbDraftListAnnotationsWithSession,
  dbDraftReplaceAnnotationsWithSession,
} from '../../../services/clients/draft-client'
import { captureProjectSession, isProjectSessionCurrent, isProjectSessionPath } from '../../project-session-gate'
import {
  EMPTY_DRAFT_ANNOTATIONS,
  buildAnnotationScopeKey,
} from './draft-editor-model'

const ANNOTATION_PERSIST_DEBOUNCE_MS = 300

interface AnnotationState {
  key: string | null
  rows: DraftAnnotation[]
  ready: boolean
}

export interface UseDraftEditorAnnotationsInput {
  currentProject: ProjectData | null
  projectKey: string
  draftId: number | undefined
  isReadonly: boolean
}

export interface DraftEditorAnnotations {
  annotations: DraftAnnotation[]
  setAnnotations: (next: DraftAnnotation[] | ((current: DraftAnnotation[]) => DraftAnnotation[])) => void
}

/**
 * 草稿选区标注的加载与防抖持久化（300ms）。
 * 状态按「项目 + 草稿」键归属：换章时旧章标注不会短暂沿用，读回前也不允许写回新章。
 */
export function useDraftEditorAnnotations(input: UseDraftEditorAnnotationsInput): DraftEditorAnnotations {
  const { currentProject, draftId, isReadonly, projectKey } = input
  // 批注属于某一章的草稿：把「当前章 + 当前项目」当键，换目标就自然换掉旧批注，
  // 不再需要先清空再异步加载（那样会先渲染一帧上一章的批注，也会在渲染后多跑一轮）。
  const annotationKey = buildAnnotationScopeKey(projectKey, draftId)
  const [annotationState, setAnnotationState] = useState<AnnotationState>({ key: null, rows: [], ready: false })
  const annotations = annotationState.key === annotationKey ? annotationState.rows : EMPTY_DRAFT_ANNOTATIONS
  const annotationsReady = annotationState.key === annotationKey && annotationState.ready
  const setAnnotations = useCallback<DraftEditorAnnotations['setAnnotations']>((next) => {
    if (!annotationKey) return
    setAnnotationState((current) => {
      const currentRows = current.key === annotationKey ? current.rows : EMPTY_DRAFT_ANNOTATIONS
      return {
        key: annotationKey,
        rows: typeof next === 'function' ? next(currentRows) : next,
        ready: true,
      }
    })
  }, [annotationKey])

  useEffect(() => {
    if (!annotationKey || !draftId || isReadonly) return
    const session = captureProjectSession(currentProject)
    if (!session || !isProjectSessionPath(session, projectKey)) return
    let cancelled = false
    void dbDraftListAnnotationsWithSession(session, draftId, projectKey)
      .then((rows) => {
        if (!cancelled && isProjectSessionCurrent(session) && Array.isArray(rows)) {
          setAnnotationState({ key: annotationKey, rows, ready: true })
        }
      })
      .catch(() => {
        if (!cancelled) setAnnotationState({ key: annotationKey, rows: EMPTY_DRAFT_ANNOTATIONS, ready: true })
      })
    return () => { cancelled = true }
  }, [annotationKey, currentProject, draftId, isReadonly, projectKey])

  useEffect(() => {
    if (!annotationsReady || !draftId || isReadonly) return
    const session = captureProjectSession(currentProject)
    if (!session || !isProjectSessionPath(session, projectKey)) return
    const timer = setTimeout(() => {
      void dbDraftReplaceAnnotationsWithSession(session, draftId, annotations, projectKey).catch(() => {})
    }, ANNOTATION_PERSIST_DEBOUNCE_MS)
    return () => clearTimeout(timer)
  }, [annotations, annotationsReady, currentProject, draftId, isReadonly, projectKey])

  return { annotations, setAnnotations }
}
