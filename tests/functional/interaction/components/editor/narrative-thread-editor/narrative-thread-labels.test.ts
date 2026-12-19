import { describe, expect, it } from 'vitest'

import { NARRATIVE_THREAD_STATUS_LABELS } from '../../../../../../src/components/editor/narrative-thread-editor/narrative-thread-labels'
import type { NarrativeThreadStatus } from '../../../../../../src/shared/narrative-thread'

describe('narrative thread status labels', () => {
  it('keeps the existing bilingual copy for every thread status', () => {
    expect(NARRATIVE_THREAD_STATUS_LABELS).toEqual({
      planned: ['已计划', 'Planned'],
      planted: ['已埋设', 'Planted'],
      progressing: ['推进中', 'Progressing'],
      resolved: ['已解决', 'Resolved'],
      abandoned: ['已放弃', 'Abandoned'],
    })
  })

  it('provides a localized label for every status and confirmed event type', () => {
    const statuses: NarrativeThreadStatus[] = ['planned', 'planted', 'progressing', 'resolved', 'abandoned']
    for (const status of statuses) {
      const [zhCNText, enUSText] = NARRATIVE_THREAD_STATUS_LABELS[status]
      expect(zhCNText.length).toBeGreaterThan(0)
      expect(enUSText.length).toBeGreaterThan(0)
      expect(zhCNText).not.toBe(enUSText)
    }
    for (const eventType of ['planted', 'progressing', 'resolved', 'abandoned'] as const) {
      expect(NARRATIVE_THREAD_STATUS_LABELS[eventType]).toBeDefined()
    }
  })
})
