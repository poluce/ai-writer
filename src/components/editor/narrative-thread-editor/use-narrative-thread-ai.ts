import { useCallback, useRef, useState } from 'react'

import type { ModelProfile } from '../../../shared/ipc-channels'
import type { NarrativeThreadView } from '../../../shared/narrative-thread'
import { resolveWritingLanguage } from '../../../shared/writing-language'
import { dbDraftGetFullWithSession } from '../../../services/clients/draft-client'
import type {
  NarrativeThreadCandidateGenerator,
  NarrativeThreadPlanCandidate,
} from '../../../services/narrative-thread-candidate-generator'
import { useProjectStore } from '../../../stores/project-store'
import { useI18n } from '../../i18n/use-i18n'
import { captureProjectSession, isProjectSessionCurrent, isProjectSessionPath } from '../../project-session-gate'
import {
  bindEventCandidate,
  withoutCandidate,
  type AICandidateMode,
  type BoundEventCandidate,
} from './narrative-thread-candidates'
import type { NarrativeThreadBlueprint, NarrativeThreadFinalizedDraft } from './use-narrative-thread-data'

export interface UseNarrativeThreadAiOptions {
  projectKey: string
  candidateGenerator: NarrativeThreadCandidateGenerator
  fallbackModelId: string | null
  selectedModel: ModelProfile | undefined
  setAiModelId: (modelId: string | null) => void
  blueprints: NarrativeThreadBlueprint[]
  threads: NarrativeThreadView[]
  finalizedDrafts: NarrativeThreadFinalizedDraft[]
  aiBlueprintChapter: number
  setAiBlueprintChapter: (chapter: number) => void
  eventPlanId: number | null
  eventDraftId: number
  confirmPlanCandidate: (candidate: NarrativeThreadPlanCandidate, onConfirmed: () => void) => Promise<void>
  confirmEventCandidate: (candidate: BoundEventCandidate, onConfirmed: () => void) => Promise<void>
}

/**
 * In-memory AI candidate workflow. Candidates are generated with the frozen
 * model/session choices for this dialog and never persisted until the author
 * confirms one; a confirmation delegates to the shared persistence hook, then
 * removes that exact candidate and reloads. Closing the dialog aborts any
 * in-flight analysis.
 */
export function useNarrativeThreadAi({
  projectKey,
  candidateGenerator,
  fallbackModelId,
  selectedModel,
  setAiModelId,
  blueprints,
  threads,
  finalizedDrafts,
  aiBlueprintChapter,
  setAiBlueprintChapter,
  eventPlanId,
  eventDraftId,
  confirmPlanCandidate: persistPlanCandidate,
  confirmEventCandidate: persistEventCandidate,
}: UseNarrativeThreadAiOptions) {
  const { text } = useI18n()
  const [aiOpen, setAiOpen] = useState(false)
  const [aiMode, setAiMode] = useState<AICandidateMode>('plan')
  const [planCandidates, setPlanCandidates] = useState<NarrativeThreadPlanCandidate[]>([])
  const [eventCandidates, setEventCandidates] = useState<BoundEventCandidate[]>([])
  const [aiBusy, setAiBusy] = useState(false)
  const [aiError, setAiError] = useState('')
  const candidateAbortRef = useRef<AbortController | null>(null)

  const closeAI = useCallback(() => {
    candidateAbortRef.current?.abort()
    candidateAbortRef.current = null
    setAiOpen(false)
    setAiBusy(false)
    setAiError('')
    setPlanCandidates([])
    setEventCandidates([])
  }, [])

  const openAI = (mode: AICandidateMode) => {
    if (mode === 'event' && (eventPlanId === null || eventDraftId === 0)) return
    setAiMode(mode)
    // Each analysis starts from the current fallback selection without writing
    // the global default model.
    setAiModelId(fallbackModelId)
    if (mode === 'plan') setAiBlueprintChapter(blueprints[0]?.chapterNumber ?? 0)
    setPlanCandidates([])
    setEventCandidates([])
    setAiError('')
    setAiOpen(true)
  }

  const generatePlanCandidates = async () => {
    const projectSnapshot = useProjectStore.getState().currentProject
    const session = captureProjectSession(projectSnapshot)
    const blueprint = blueprints.find(item => item.chapterNumber === aiBlueprintChapter)
    const frozenModelId = selectedModel?.id
    const totalChapters = projectSnapshot?.novelConfig.totalChapters
    if (!session || !isProjectSessionPath(session, projectKey) || !blueprint || !frozenModelId || !totalChapters || aiBusy) return
    const controller = new AbortController()
    candidateAbortRef.current?.abort()
    candidateAbortRef.current = controller
    setAiBusy(true)
    setAiError('')
    setPlanCandidates([])
    try {
      const candidates = await candidateGenerator.generatePlanCandidates({
        modelId: frozenModelId,
        writingLanguage: resolveWritingLanguage(projectSnapshot.novelConfig.writingLanguage),
        totalChapters,
        blueprint,
        signal: controller.signal,
      })
      if (!isProjectSessionCurrent(session) || controller.signal.aborted) return
      setPlanCandidates(candidates)
    } catch {
      if (isProjectSessionCurrent(session) && !controller.signal.aborted) {
        setAiError(text('未生成有效的计划候选，请重试。', 'No valid plan candidates were generated. Try again.'))
      }
    } finally {
      if (candidateAbortRef.current === controller) candidateAbortRef.current = null
      if (isProjectSessionCurrent(session) && !controller.signal.aborted) setAiBusy(false)
    }
  }

  const generateEventCandidates = async () => {
    const session = captureProjectSession(useProjectStore.getState().currentProject)
    const planSnapshot = threads.find(item => item.id === eventPlanId)
    const draftSnapshot = finalizedDrafts.find(item => item.id === eventDraftId)
    const frozenModelId = selectedModel?.id
    if (!session || !isProjectSessionPath(session, projectKey) || !planSnapshot
      || !draftSnapshot || !frozenModelId || aiBusy) return
    const controller = new AbortController()
    candidateAbortRef.current?.abort()
    candidateAbortRef.current = controller
    setAiBusy(true)
    setAiError('')
    setEventCandidates([])
    try {
      const fullDraft = await dbDraftGetFullWithSession(session, draftSnapshot.id, projectKey)
      if (!fullDraft || !isProjectSessionCurrent(session) || controller.signal.aborted) return
      const candidates = await candidateGenerator.generateEventCandidates({
        modelId: frozenModelId,
        writingLanguage: resolveWritingLanguage(useProjectStore.getState().currentProject?.novelConfig.writingLanguage),
        plan: planSnapshot,
        draftId: draftSnapshot.id,
        chapterNumber: draftSnapshot.chapterNumber,
        finalizedContent: fullDraft.content,
        signal: controller.signal,
      })
      if (!isProjectSessionCurrent(session) || controller.signal.aborted) return
      setEventCandidates(candidates.map(candidate => bindEventCandidate(candidate, {
        planId: planSnapshot.id,
        draftId: draftSnapshot.id,
        chapterNumber: draftSnapshot.chapterNumber,
      })))
    } catch {
      if (isProjectSessionCurrent(session) && !controller.signal.aborted) {
        setAiError(text(
          '未生成带有效定稿证据的事件候选，请重试。',
          'No event candidate with valid finalized evidence was generated. Try again.',
        ))
      }
    } finally {
      if (candidateAbortRef.current === controller) candidateAbortRef.current = null
      if (isProjectSessionCurrent(session) && !controller.signal.aborted) setAiBusy(false)
    }
  }

  const confirmPlanCandidate = async (candidate: NarrativeThreadPlanCandidate) => {
    await persistPlanCandidate(candidate, () => {
      setPlanCandidates(previous => withoutCandidate(previous, candidate))
    })
  }

  const confirmEventCandidate = async (candidate: BoundEventCandidate) => {
    await persistEventCandidate(candidate, () => {
      setEventCandidates(previous => withoutCandidate(previous, candidate))
    })
  }

  const rejectPlanCandidate = (candidate: NarrativeThreadPlanCandidate) => {
    setPlanCandidates(previous => withoutCandidate(previous, candidate))
  }

  const rejectEventCandidate = (candidate: BoundEventCandidate) => {
    setEventCandidates(previous => withoutCandidate(previous, candidate))
  }

  const generateCandidates = () => {
    void (aiMode === 'plan' ? generatePlanCandidates() : generateEventCandidates())
  }

  return {
    aiOpen,
    aiMode,
    planCandidates,
    eventCandidates,
    aiBusy,
    aiError,
    openAI,
    closeAI,
    generateCandidates,
    confirmPlanCandidate,
    confirmEventCandidate,
    rejectPlanCandidate,
    rejectEventCandidate,
  }
}
