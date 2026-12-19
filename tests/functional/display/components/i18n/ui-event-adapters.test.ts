import { afterEach, describe, expect, it } from 'vitest'

import type { EventPayloadMap } from '../../../../../src/shared/event-bus'
import { globalEventBus } from '../../../../../src/shared/event-bus'
import type { ProjectSessionContext } from '../../../../../src/shared/ipc-channels'
import {
  emitChapterDeletionUpdated,
  emitRefreshResource,
  onArchFileUpdated,
  onChapterDeletionUpdated,
  onFinalizeComplete,
  onRefreshResource,
  onWorkflowComplete,
} from '../../../../../src/application/ui/events'

const projectSession: ProjectSessionContext = {
  projectId: 'project-1',
  projectPath: 'C:\\novels\\project-1',
}

const refreshPayload: EventPayloadMap['REFRESH_RESOURCE'] = {
  resources: ['drafts', 'fileTree'],
  projectPath: projectSession.projectPath,
  projectSession,
}
const archPayload: EventPayloadMap['ARCH_FILE_UPDATED'] = {
  fileName: 'story-outline',
  projectPath: projectSession.projectPath,
  projectSession,
  runId: 'run-1',
}
const finalizePayload: EventPayloadMap['FINALIZE_COMPLETE'] = {
  tabId: 'tab-1',
  chapterNumber: 1,
  chapterTitle: '初遇',
  projectPath: projectSession.projectPath,
  projectSession,
  draftId: 1,
  finalizationId: 'finalization-1',
  contentHash: 'hash-1',
  contentRevision: 1,
  snapshotContent: '正文',
  publicationStatus: 'published',
}
const workflowPayload: EventPayloadMap['WORKFLOW_COMPLETE'] = {
  type: 'chapter_finalize',
  projectPath: projectSession.projectPath,
  projectSession,
  runId: 'workflow-run-1',
}
const deletionPayload: EventPayloadMap['CHAPTER_DELETION_UPDATED'] = {
  projectPath: projectSession.projectPath,
  projectSession,
}

const unsubscribers: Array<() => void> = []

afterEach(() => {
  while (unsubscribers.length > 0) unsubscribers.pop()?.()
})

describe('application interface event adapters', () => {
  it('forwards resource refresh emissions to globalEventBus listeners', () => {
    const seen: EventPayloadMap['REFRESH_RESOURCE'][] = []
    const off = globalEventBus.on('REFRESH_RESOURCE', payload => seen.push(payload))
    unsubscribers.push(off)

    emitRefreshResource(refreshPayload)
    expect(seen).toEqual([refreshPayload])

    off()
    unsubscribers.pop()
    emitRefreshResource({ ...refreshPayload, resources: ['reviews'] })
    expect(seen).toHaveLength(1)
  })

  it('delivers globalEventBus resource refresh events to onRefreshResource subscribers', () => {
    const seen: EventPayloadMap['REFRESH_RESOURCE'][] = []
    const off = onRefreshResource(payload => seen.push(payload))
    unsubscribers.push(off)

    globalEventBus.emit('REFRESH_RESOURCE', refreshPayload)
    expect(seen).toEqual([refreshPayload])

    off()
    unsubscribers.pop()
    globalEventBus.emit('REFRESH_RESOURCE', refreshPayload)
    expect(seen).toHaveLength(1)
  })

  it('forwards architecture updates only to active onArchFileUpdated subscribers', () => {
    const seen: EventPayloadMap['ARCH_FILE_UPDATED'][] = []
    const off = onArchFileUpdated(payload => seen.push(payload))
    unsubscribers.push(off)

    globalEventBus.emit('ARCH_FILE_UPDATED', archPayload)
    expect(seen).toEqual([archPayload])

    off()
    unsubscribers.pop()
    globalEventBus.emit('ARCH_FILE_UPDATED', archPayload)
    expect(seen).toHaveLength(1)
  })

  it('forwards finalize and workflow completion events to their subscribers', () => {
    const finalized: EventPayloadMap['FINALIZE_COMPLETE'][] = []
    const workflows: EventPayloadMap['WORKFLOW_COMPLETE'][] = []
    const offFinalize = onFinalizeComplete(payload => finalized.push(payload))
    const offWorkflow = onWorkflowComplete(payload => workflows.push(payload))
    unsubscribers.push(offFinalize, offWorkflow)

    globalEventBus.emit('FINALIZE_COMPLETE', finalizePayload)
    globalEventBus.emit('WORKFLOW_COMPLETE', workflowPayload)
    expect(finalized).toEqual([finalizePayload])
    expect(workflows).toEqual([workflowPayload])

    offFinalize()
    unsubscribers.pop()
    offWorkflow()
    unsubscribers.pop()
    globalEventBus.emit('FINALIZE_COMPLETE', finalizePayload)
    globalEventBus.emit('WORKFLOW_COMPLETE', workflowPayload)
    expect(finalized).toHaveLength(1)
    expect(workflows).toHaveLength(1)
  })

  it('publishes and observes chapter deletion receipts through the adapter', () => {
    const busSeen: EventPayloadMap['CHAPTER_DELETION_UPDATED'][] = []
    const adapterSeen: EventPayloadMap['CHAPTER_DELETION_UPDATED'][] = []
    const offBus = globalEventBus.on('CHAPTER_DELETION_UPDATED', payload => busSeen.push(payload))
    const offAdapter = onChapterDeletionUpdated(payload => adapterSeen.push(payload))
    unsubscribers.push(offBus, offAdapter)

    emitChapterDeletionUpdated(deletionPayload)
    expect(busSeen).toEqual([deletionPayload])
    expect(adapterSeen).toEqual([deletionPayload])

    offBus()
    unsubscribers.pop()
    offAdapter()
    unsubscribers.pop()
    emitChapterDeletionUpdated(deletionPayload)
    expect(busSeen).toHaveLength(1)
    expect(adapterSeen).toHaveLength(1)
  })
})
