import type { NarrativeThreadStatus } from '../../../shared/narrative-thread'

/**
 * Bilingual copy for thread statuses and confirmed event (beat) types.
 * Event types are a subset of thread statuses, so one map serves both.
 */
export const NARRATIVE_THREAD_STATUS_LABELS: Record<NarrativeThreadStatus, [zhCNText: string, enUSText: string]> = {
  planned: ['已计划', 'Planned'],
  planted: ['已埋设', 'Planted'],
  progressing: ['推进中', 'Progressing'],
  resolved: ['已解决', 'Resolved'],
  abandoned: ['已放弃', 'Abandoned'],
}
