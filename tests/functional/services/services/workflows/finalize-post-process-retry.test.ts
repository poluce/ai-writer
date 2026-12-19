import { afterEach, describe, expect, it, vi } from 'vitest'
import { createHash } from 'node:crypto'

import type { StepCallbacks, WorkflowContext } from '../../../../../src/stores/workflow-store'
import { useLocaleStore } from '../../../../../src/stores/locale-store'
import { useProjectStore } from '../../../../../src/stores/project-store'
import { createFinalizeWorkflow } from '../../../../../src/application/workflows/chapter-workflow'

const postProcess = vi.hoisted(() => ({
  params: [] as Array<Record<string, unknown>>,
  execute: vi.fn(async (params: unknown) => { void params }),
}))

vi.mock('../../../../../src/application/workflows/commands/finalize-chapter.command.ts', () => ({
  RunFinalizePostProcessCommand: class {
    constructor(params: Record<string, unknown>) {
      postProcess.params.push(params)
    }

    execute(params: unknown) {
      return postProcess.execute(params)
    }
  },
}))

const PROJECT_PATH = 'C:\\novels\\finalize-post-process'
const PROJECT_SESSION = Object.freeze({
  projectId: 'finalize-post-process',
  projectPath: PROJECT_PATH,
})
const originalLocale = useLocaleStore.getState().locale

function createRetryWorkflow(
  stepKey?: string,
  session: { projectId: string; projectPath: string } = PROJECT_SESSION,
) {
  return createFinalizeWorkflow({
    projectPath: PROJECT_PATH,
    chapterNumber: 3,
    chapterTitle: 'Test Title',
    retryPostProcess: { stepKey },
  }, session)
}

function finalizedSource(content: string) {
  return {
    status: 'valid' as const,
    snapshot: {
      source: {
        draftId: 17,
        finalizationId: 'finalization-17',
        chapterNumber: 3,
        contentHash: createHash('sha256').update(content, 'utf8').digest('hex'),
      },
      chapterTitle: '定稿标题',
      content,
      projectionGeneration: 0,
    },
  }
}

function context(): WorkflowContext {
  return {
    runId: 'finalize-post-process-run',
    projectPath: PROJECT_PATH,
    projectSession: PROJECT_SESSION,
    writingLanguage: 'zh-CN',
    uiLocale: 'zh-CN',
    data: {},
    cancelled: false,
  }
}

function callbacks(): StepCallbacks {
  return { log: vi.fn(), setProgress: vi.fn(), appendText: vi.fn() }
}

afterEach(() => {
  postProcess.params.length = 0
  postProcess.execute.mockClear()
  vi.unstubAllGlobals()
  useLocaleStore.setState({ locale: originalLocale })
  useProjectStore.setState({ currentProject: null })
})

describe('finalization post-processing retry', () => {
  it('scopes finalization and its unfinished post-processing to the target chapter', () => {
    const finalize = createFinalizeWorkflow({
      projectPath: PROJECT_PATH,
      chapterNumber: 3,
      chapterTitle: '第三章',
      draftPath: 'vela://draft/17',
      draftContent: '已定稿正文',
    }, PROJECT_SESSION)
    const retry = createRetryWorkflow()

    expect(finalize).toMatchObject({
      resourceKeys: [
        'chapter:3',
        'character-roster',
        'continuity',
        'chapter-summary',
      ],
      readResourceKeys: ['novel-config', 'architecture', 'blueprints'],
    })
    expect(retry).toMatchObject({
      resourceKeys: [
        'chapter:3',
        'character-roster',
        'continuity',
        'chapter-summary',
      ],
      readResourceKeys: ['novel-config', 'architecture', 'blueprints'],
    })
    expect(retry.runId).toBe(finalize.runId)
  })

  it.each([
    ['all failed steps', undefined],
    ['one failed step', 'character_cards'],
  ] as const)('retries %s without rerunning successful steps', async (_label, stepKey) => {
    useProjectStore.setState({
      currentProject: {
        id: PROJECT_SESSION.projectId,
        name: 'Finalize chapter',
        path: PROJECT_PATH,
      } as never,
    })
    const invoke = vi.fn(async (channel: string) => {
      switch (channel) {
        case 'db:draft-get-finalized':
          return { id: 17 }
        case 'db:draft-get-full':
          return { content: '已定稿正文' }
        case 'db:continuity-read-source':
          return finalizedSource('已定稿正文')
        case 'db:blueprint-get':
          return { title: '定稿标题', characters: ['林舟'] }
        default:
          throw new Error(`unexpected IPC: ${channel}`)
      }
    })
    vi.stubGlobal('window', { velaAPI: { invoke } })

    const workflow = createRetryWorkflow(stepKey)
    const step = workflow.steps[0]!
    await step.executor({
      ...step,
      id: 'finalize-post-process-step',
      status: 'running',
      logs: [],
    }, context(), callbacks())

    expect(postProcess.params).toEqual([expect.objectContaining({
      chapterNumber: 3,
      draftId: 17,
      onlyFailed: true,
      stepKey,
    })])
    expect(postProcess.execute).toHaveBeenCalledOnce()
  })

  it('freezes English continuation copy, fallback metadata, and completion text at creation', async () => {
    useLocaleStore.setState({ locale: 'en-US' })
    useProjectStore.setState({
      currentProject: {
        id: PROJECT_SESSION.projectId,
        name: 'Finalize chapter',
        path: PROJECT_PATH,
      } as never,
    })
    const invoke = vi.fn(async (channel: string) => {
      switch (channel) {
        case 'db:draft-get-finalized':
          return { id: 17 }
        case 'db:draft-get-full':
          return { content: 'Finalized manuscript' }
        case 'db:continuity-read-source':
          return finalizedSource('Finalized manuscript')
        case 'db:blueprint-get':
          return null
        default:
          throw new Error(`unexpected IPC: ${channel}`)
      }
    })
    vi.stubGlobal('window', { velaAPI: { invoke } })

    const workflow = createRetryWorkflow()
    expect(() => createRetryWorkflow(undefined, {
      ...PROJECT_SESSION,
      projectPath: 'C:\\novels\\another-project',
    })).toThrow('Workflow project session does not match the target path')
    useLocaleStore.setState({ locale: 'zh-CN' })

    expect(workflow).toMatchObject({
      uiLocale: 'en-US',
      title: 'Finalize — Chapter 3 Test Title',
      steps: [{
        name: 'Finish post-processing',
        description: 'Finish the remaining chapter notes, continuity facts, and character state work from the finalized manuscript',
      }],
      onComplete: { mode: 'open', message: 'Chapter 3 finalization completed' },
    })
    const step = workflow.steps[0]!
    await step.executor({
      ...step,
      id: 'finalize-post-process-step-en',
      status: 'running',
      logs: [],
    }, { ...context(), uiLocale: workflow.uiLocale! }, callbacks())

    expect(postProcess.params).toEqual([expect.objectContaining({
      chapterTitle: 'Chapter 3',
      sourceLabel: 'Chapter 3 finalized manuscript',
    })])
  })

  it.each([
    ['project switch', 'project', 'The project changed, so the finalization could not continue.'],
    ['missing finalized record', 'draft', 'The finalized record for Chapter 3 could not be found.'],
    ['missing finalized content', 'content', 'Could not read finalized manuscript content: ID=17'],
  ] as const)('uses frozen English for the %s error', async (_label, failure, expected) => {
    useLocaleStore.setState({ locale: 'en-US' })
    if (failure !== 'project') {
      useProjectStore.setState({
        currentProject: {
          id: PROJECT_SESSION.projectId,
          name: 'Finalize chapter',
          path: PROJECT_PATH,
        } as never,
      })
    }
    const invoke = vi.fn(async (channel: string) => {
      if (channel === 'db:draft-get-finalized') return failure === 'draft' ? null : { id: 17 }
      if (channel === 'db:draft-get-full') return null
      throw new Error(`unexpected IPC: ${channel}`)
    })
    vi.stubGlobal('window', { velaAPI: { invoke } })
    const workflow = createRetryWorkflow()
    useLocaleStore.setState({ locale: 'zh-CN' })
    const step = workflow.steps[0]!

    await expect(step.executor({
      ...step,
      id: 'finalize-post-process-error-step',
      status: 'running',
      logs: [],
    }, { ...context(), uiLocale: workflow.uiLocale! }, callbacks())).rejects.toThrow(expected)
  })
})
