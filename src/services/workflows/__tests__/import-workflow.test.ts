import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const ipcMocks = vi.hoisted(() => ({ invoke: vi.fn() }))
vi.mock('../../ipc-client', () => ({
  ipc: { invokeWithProjectSession: ipcMocks.invoke },
}))

import { createAuthorManuscriptImportWorkflow, loadAuthorImportChapterNumbers } from '../import-workflow'
import type { ImportRunSnapshot } from '../../../shared/import-run'
import type { WorkflowContext } from '../../../stores/workflow-store'
import { useProjectStore } from '../../../stores/project-store'

const session = { projectId: 'test-project', projectPath: 'C:\\test-project' }
const executionOwner = 'test-import-executor'

function run(overrides: Partial<ImportRunSnapshot> = {}): ImportRunSnapshot {
  return {
    id: 'import-run-1', purpose: 'author-manuscript', rootRunId: 'import-run-1',
    effectNamespace: 'import:author-manuscript:import-run-1',
    sourceDisplay: [{ displayName: 'manuscript.txt', mediaType: 'text/plain', size: 20 }],
    locale: 'zh-CN', stage: 'author-commit', status: 'running', completedBatches: {},
    lastError: '', resumable: true, cancelRequested: false, totalChapters: 1,
    totalContentSize: 20, manifestChapterCount: 1, manifestContentSize: 20,
    manifestWordCount: 20, completedChapters: 0,
    authorityFingerprint: 'c'.repeat(64),
    manifestFingerprint: 'd'.repeat(64),
    createdAt: '2026-01-01', updatedAt: '2026-01-01',
    ...overrides,
  }
}

function context(): WorkflowContext {
  return {
    runId: 'import-run-1', projectPath: session.projectPath, projectSession: session,
    writingLanguage: 'zh-CN', uiLocale: 'zh-CN', data: {}, cancelled: false,
  }
}

beforeEach(() => {
  vi.clearAllMocks()
  useProjectStore.setState({
    currentProject: {
      id: 'test-project', name: '测试项目', path: session.projectPath,
      novelConfig: {} as never, characterStates: '', createdAt: '', updatedAt: '',
    },
  })
})

afterEach(() => useProjectStore.setState({ currentProject: null }))

describe('createAuthorManuscriptImportWorkflow', () => {
  it('loads sparse frozen chapter numbers from a resumed author run manifest', async () => {
    const snapshot = run({ stage: 'author-publish', totalChapters: 2, manifestChapterCount: 2 })
    ipcMocks.invoke.mockImplementation(async (_session, _channel, _runId, after) => (
      after === 0
        ? [
            { number: 2, title: 'Second', contentFingerprint: 'a'.repeat(64), contentSize: 1, content: 'a' },
            { number: 7, title: 'Seventh', contentFingerprint: 'b'.repeat(64), contentSize: 1, content: 'b' },
          ]
        : []
    ))

    await expect(loadAuthorImportChapterNumbers(snapshot, session, session.projectPath))
      .resolves.toEqual([2, 7])
    expect(ipcMocks.invoke).toHaveBeenCalledWith(
      session,
      'db:import-run-list-chapters',
      snapshot.id,
      0,
      100,
      session.projectPath,
    )
    expect(ipcMocks.invoke).toHaveBeenCalledWith(
      session,
      'db:import-run-list-chapters',
      snapshot.id,
      7,
      100,
      session.projectPath,
    )
  })

  it('rejects an author manifest with durable rows beyond the declared chapter count', async () => {
    const snapshot = run({ stage: 'author-publish', totalChapters: 2, manifestChapterCount: 2 })
    ipcMocks.invoke.mockImplementation(async (_session, _channel, _runId, after) => {
      if (after === 0) return [
        { number: 2, title: 'Second', contentFingerprint: 'a'.repeat(64), contentSize: 1, content: 'a' },
        { number: 7, title: 'Seventh', contentFingerprint: 'b'.repeat(64), contentSize: 1, content: 'b' },
      ]
      if (after === 7) return [
        { number: 9, title: 'Ninth', contentFingerprint: 'd'.repeat(64), contentSize: 1, content: 'd' },
      ]
      return []
    })

    await expect(loadAuthorImportChapterNumbers(snapshot, session, session.projectPath))
      .rejects.toThrow('持久化章节清单不完整')
  })

  it('rejects a switched project session before creating any task', () => {
    expect(() => createAuthorManuscriptImportWorkflow({
      projectPath: session.projectPath,
      projectSession: { ...session, projectId: 'switched-project' },
      run: run(),
      executionOwner,
      authorChapterNumbers: [1],
    })).toThrow('当前项目已切换')
  })

  it('creates an author-only finalization plan', () => {
    const workflow = createAuthorManuscriptImportWorkflow({
      projectPath: session.projectPath,
      projectSession: session,
      run: run({ stage: 'author-commit' }),
      executionOwner,
      authorChapterNumbers: [1],
    })

    expect(workflow.title).toBe('导入作者原稿（1 章）')
    expect(workflow.steps.map(step => step.name)).toEqual([
      '提交权威定稿快照', '发布实体正文', '更新连续性事实', '刷新项目状态',
    ])
    expect(workflow.steps.map(step => step.name).join('\n')).not.toMatch(/知识库|文风|蓝图/)
  })

  it('uses the run-start locale even when current UI state differs', () => {
    const workflow = createAuthorManuscriptImportWorkflow({
      projectPath: session.projectPath,
      projectSession: session,
      run: run({ locale: 'en-US' }),
      executionOwner,
      authorChapterNumbers: [1],
    })
    expect(workflow.title).toBe('Import author manuscript (1 chapter)')
    expect(workflow.steps[0].name).toBe('Commit authoritative finalized snapshots')
  })

  it('persists author cancellation through the durable request and boundary hooks', async () => {
    const snapshot = run({ stage: 'author-publish' })
    const renewed = { owner: executionOwner, epoch: 1, expiresAt: Number.MAX_SAFE_INTEGER }
    ipcMocks.invoke.mockImplementation(async (_session, channel: string) => {
      if (channel === 'db:import-run-request-cancel') return { success: true, run: { ...snapshot, cancelRequested: true } }
      if (channel === 'db:import-run-get') return { ...snapshot, cancelRequested: true }
      if (channel === 'db:import-run-renew-execution') return { success: true, execution: renewed }
      if (channel === 'db:import-run-cancel-at-boundary') {
        return { success: true, run: { ...snapshot, status: 'cancelled', cancelRequested: true } }
      }
      throw new Error(`Unexpected channel ${channel}`)
    })
    const workflow = createAuthorManuscriptImportWorkflow({
      projectPath: session.projectPath,
      projectSession: session,
      run: snapshot,
      executionOwner,
      authorChapterNumbers: [1],
    })
    const workflowContext = context()
    workflowContext.data.importRunExecution = {
      owner: executionOwner,
      epoch: 1,
      expiresAt: Number.MAX_SAFE_INTEGER - 1,
    }

    expect(workflow.onCancelRequested).toBeTypeOf('function')
    expect(workflow.onCancelledAtBoundary).toBeTypeOf('function')
    await workflow.onCancelRequested!(workflowContext)
    await workflow.onCancelledAtBoundary!(workflowContext)

    expect(ipcMocks.invoke.mock.calls.map(call => call[1])).toEqual([
      'db:import-run-request-cancel',
      'db:import-run-get',
      'db:import-run-renew-execution',
      'db:import-run-cancel-at-boundary',
    ])
    expect(workflowContext.data.importRunExecution).toEqual(renewed)
  })

  it('keeps import workflow sources free of pseudo icon text', () => {
    const source = readFileSync(resolve(process.cwd(), 'src/services/workflows/import-workflow.ts'), 'utf8')
    expect(source).not.toMatch(/[\u2600-\u27BF]/u)
    expect(source).not.toMatch(/\uFE0F/u)
    expect(source).not.toMatch(/[\p{Extended_Pictographic}]/u)
  })
})
