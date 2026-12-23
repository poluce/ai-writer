export type NarrativeThreadStatus = 'planned' | 'planted' | 'progressing' | 'resolved' | 'abandoned'
export type NarrativeThreadEventType = Exclude<NarrativeThreadStatus, 'planned'>

export const DEFAULT_NARRATIVE_THREAD_DORMANT_THRESHOLD = 3
export const MIN_NARRATIVE_THREAD_DORMANT_THRESHOLD = 1
export const MAX_NARRATIVE_THREAD_DORMANT_THRESHOLD = 50

export function resolveNarrativeThreadDormantThreshold(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return DEFAULT_NARRATIVE_THREAD_DORMANT_THRESHOLD
  }
  return Math.min(
    MAX_NARRATIVE_THREAD_DORMANT_THRESHOLD,
    Math.max(MIN_NARRATIVE_THREAD_DORMANT_THRESHOLD, Math.trunc(value)),
  )
}

export interface NarrativeThreadPlanInput {
  title: string
  type: string
  targetStartChapter: number
  targetEndChapter: number
  authorIntent: string
}

export interface NarrativeThreadEventInput {
  planId: number
  draftId: number
  type: NarrativeThreadEventType
  evidence: string
  reason: string
}

export type NarrativeThreadEvidenceStage = 'draft' | 'finalized'

export interface NarrativeThreadEvent extends NarrativeThreadEventInput {
  id: number
  chapterNumber: number
  chapterTitle: string
  evidenceStage?: NarrativeThreadEvidenceStage
  createdAt: string
}

export interface NarrativeThreadView extends NarrativeThreadPlanInput {
  id: number
  status: NarrativeThreadStatus
  dormantChapters: number
  overdue: boolean
  events: NarrativeThreadEvent[]
  createdAt: string
  updatedAt: string
}

export interface NarrativeThreadPlanRecord extends NarrativeThreadPlanInput {
  id: number
  createdAt: string
  updatedAt: string
}

export interface NarrativeThreadChapterContext {
  chapterNumber: number
  title: string
  keyEvents: string
  characters: string[]
}

/** 统计线索计划覆盖到的章数，章号限制在 1 到全书计划章数之间。 */
export function countNarrativeThreadCoveredChapters(
  threads: readonly Pick<NarrativeThreadPlanInput, 'targetStartChapter' | 'targetEndChapter'>[],
  totalChapters: number,
): number {
  if (totalChapters <= 0) return 0
  const covered = new Set<number>()
  for (const thread of threads) {
    const start = Math.max(1, Math.min(thread.targetStartChapter, thread.targetEndChapter))
    const end = Math.min(totalChapters, Math.max(thread.targetStartChapter, thread.targetEndChapter))
    for (let chapter = start; chapter <= end; chapter += 1) covered.add(chapter)
  }
  return covered.size
}
