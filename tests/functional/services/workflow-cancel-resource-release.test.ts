import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { useLocaleStore } from '../../../src/stores/locale-store'
import { useProjectStore } from '../../../src/stores/project-store'
import {
  useWorkflowStore,
  type WorkflowDefinition,
} from '../../../src/stores/workflow-store'

const projectPath = 'C:\\novels\\functional-services-cancel'
const projectSession = Object.freeze({
  projectId: 'functional-services-cancel',
  projectPath,
})

function definition(
  title: string,
  resourceKeys: string[],
  execute: WorkflowDefinition['steps'][number]['executor'],
): WorkflowDefinition {
  return {
    type: 'chapter_finalize',
    title,
    projectPath,
    projectSession,
    resourceKeys,
    uiLocale: 'en-US',
    steps: [{ name: title, description: title, executor: execute }],
  }
}

beforeEach(() => {
  useLocaleStore.setState({ locale: 'en-US', initialized: true })
  useProjectStore.setState({
    currentProject: {
      id: projectSession.projectId,
      name: 'Functional services cancel',
      path: projectPath,
      novelConfig: {},
    } as never,
  })
  useWorkflowStore.setState({
    activeRuns: [],
    history: [],
    globalLogs: [],
    waitingRuns: {},
    currentRun: null,
    waitingForConfirm: false,
    waitingAfterStepIndex: -1,
  })
})

afterEach(() => {
  useProjectStore.setState({ currentProject: null })
  useWorkflowStore.setState({
    activeRuns: [],
    history: [],
    globalLogs: [],
    waitingRuns: {},
    currentRun: null,
    waitingForConfirm: false,
    waitingAfterStepIndex: -1,
  })
})

describe('workflow cancellation and resource claim release', () => {
  it('holds the resource claim while cancellation is pending and releases it only after the in-flight step exits', async () => {
    let releaseStep!: () => void
    const blockedStep = new Promise<void>((resolve) => { releaseStep = resolve })
    const firstExecutor = vi.fn(async () => { await blockedStep })
    const firstCompletion = useWorkflowStore.getState().startWorkflow(
      definition('First finalization', ['chapter:1'], firstExecutor),
    )
    await vi.waitFor(() => expect(firstExecutor).toHaveBeenCalledOnce())
    const firstRun = useWorkflowStore.getState().activeRuns[0]
    expect(firstRun).toMatchObject({ status: 'running', resourceKeys: ['chapter:1'] })

    useWorkflowStore.getState().cancelWorkflow(firstRun!.id)
    expect(useWorkflowStore.getState().activeRuns).toMatchObject([
      { id: firstRun!.id, status: 'cancelling' },
    ])

    const rejectedExecutor = vi.fn(async () => undefined)
    const successorWhileCancelling = definition('Same chapter retry', ['chapter:1'], rejectedExecutor)
    expect(useWorkflowStore.getState().getResourceConflict(successorWhileCancelling))
      .toMatchObject({ id: firstRun!.id })
    await useWorkflowStore.getState().startWorkflow(successorWhileCancelling)
    expect(rejectedExecutor).not.toHaveBeenCalled()
    expect(useWorkflowStore.getState().history[0]).toMatchObject({
      title: 'Same chapter retry',
      status: 'failed',
    })

    releaseStep()
    await firstCompletion
    expect(useWorkflowStore.getState().activeRuns).toEqual([])
    expect(useWorkflowStore.getState().history.find(run => run.id === firstRun!.id))
      .toMatchObject({ status: 'failed', error: 'Workflow was cancelled.' })

    const retryExecutor = vi.fn(async () => undefined)
    const retry = definition('Same chapter retry', ['chapter:1'], retryExecutor)
    expect(useWorkflowStore.getState().getResourceConflict(retry)).toBeNull()
    await useWorkflowStore.getState().startWorkflow(retry)
    expect(retryExecutor).toHaveBeenCalledOnce()
    expect(useWorkflowStore.getState().history[0]).toMatchObject({
      title: 'Same chapter retry',
      status: 'completed',
    })
  })

  it('cancels only the targeted run while a concurrent run for another chapter completes normally', async () => {
    let releaseFirst!: () => void
    let releaseSecond!: () => void
    const firstBlocked = new Promise<void>((resolve) => { releaseFirst = resolve })
    const secondBlocked = new Promise<void>((resolve) => { releaseSecond = resolve })
    const firstExecutor = vi.fn(async () => { await firstBlocked })
    const secondExecutor = vi.fn(async () => { await secondBlocked })
    const firstCompletion = useWorkflowStore.getState().startWorkflow(
      definition('Cancel chapter 1', ['chapter:1'], firstExecutor),
    )
    const secondCompletion = useWorkflowStore.getState().startWorkflow(
      definition('Keep chapter 2', ['chapter:2'], secondExecutor),
    )
    await vi.waitFor(() => {
      expect(firstExecutor).toHaveBeenCalledOnce()
      expect(secondExecutor).toHaveBeenCalledOnce()
    })
    const firstRun = useWorkflowStore.getState().activeRuns.find(run => run.title === 'Cancel chapter 1')
    const secondRun = useWorkflowStore.getState().activeRuns.find(run => run.title === 'Keep chapter 2')
    expect(firstRun).toBeDefined()
    expect(secondRun).toBeDefined()
    expect(useWorkflowStore.getState().activeRuns).toHaveLength(2)

    useWorkflowStore.getState().cancelWorkflow(firstRun!.id)
    expect(useWorkflowStore.getState().activeRuns.map(run => [run.id, run.status]))
      .toEqual(expect.arrayContaining([
        [firstRun!.id, 'cancelling'],
        [secondRun!.id, 'running'],
      ]))

    releaseSecond()
    await secondCompletion
    expect(useWorkflowStore.getState().activeRuns).toMatchObject([
      { id: firstRun!.id, status: 'cancelling' },
    ])
    expect(useWorkflowStore.getState().history.find(run => run.id === secondRun!.id))
      .toMatchObject({ title: 'Keep chapter 2', status: 'completed' })

    releaseFirst()
    await firstCompletion
    expect(useWorkflowStore.getState().activeRuns).toEqual([])
    expect(useWorkflowStore.getState().history.find(run => run.id === firstRun!.id))
      .toMatchObject({ title: 'Cancel chapter 1', status: 'failed', error: 'Workflow was cancelled.' })
  })
})
