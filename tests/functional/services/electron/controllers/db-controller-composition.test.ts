import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

type IpcHandler = (event: unknown, ...args: unknown[]) => Promise<unknown>

const mocks = vi.hoisted(() => ({
  handlers: new Map<string, IpcHandler>(),
  registrations: [] as string[],
}))

vi.mock('electron', () => ({
  ipcMain: {
    handle: vi.fn((channel: string, handler: IpcHandler) => {
      mocks.registrations.push(channel)
      mocks.handlers.set(channel, handler)
    }),
  },
}))

import {
  closeActiveProjectDatabase,
  getActiveProjectPath,
  isProjectDatabaseOpen,
  openProjectDatabase,
} from '../../../../../electron/database-lifecycle'
import { registerDatabaseController } from '../../../../../electron/controllers/db-controller'
import { MUTATING_DATABASE_CHANNELS } from '../../../../../electron/controllers/db/shared'
import { projectAccess } from '../../../../../electron/services/project-access'

/** 重构前 db-controller.ts 注册的全部通道快照（与 src/shared/ipc/data.ts 的 DatabaseChannels 一一对应）。 */
const EXPECTED_DATABASE_CHANNELS = [
  'db:close',
  'db:project-core-get',
  'db:project-core-update',
  'db:project-core-synopsis-commit',
  'db:project-clear-generated-data',
  'db:blueprint-get-all',
  'db:blueprint-get',
  'db:blueprint-upsert',
  'db:blueprint-upsert-many',
  'db:blueprint-commit-range',
  'db:blueprint-character-sync-list-pending',
  'db:blueprint-character-sync-get',
  'db:blueprint-character-sync-complete',
  'db:blueprint-update-notes',
  'db:blueprint-delete',
  'db:blueprint-clear-all',
  'db:character-get-all',
  'db:character-roster-read',
  'db:character-roster-commit',
  'db:draft-create',
  'db:draft-list',
  'db:draft-list-all',
  'db:draft-get-meta',
  'db:draft-get-full',
  'db:draft-get-latest',
  'db:draft-get-finalized',
  'db:draft-get-max-finalized-chapter',
  'db:draft-authority-sequence',
  'db:draft-export-snapshot',
  'db:draft-export-authority-current',
  'db:continuity-save-finalized',
  'db:continuity-save-character-state-candidates',
  'db:continuity-list-before',
  'db:continuity-read-source',
  'db:consistency-exemption-list',
  'db:consistency-exemption-save',
  'db:consistency-exemption-revoke',
  'db:narrative-thread-list',
  'db:narrative-thread-list-relevant',
  'db:narrative-thread-plan-create',
  'db:narrative-thread-plan-update',
  'db:narrative-thread-plan-delete',
  'db:narrative-thread-event-confirm',
  'db:plot-tree-read',
  'db:plot-tree-save',
  'db:plot-tree-clear',
  'db:draft-next-version',
  'db:draft-update-status',
  'db:draft-list-annotations',
  'db:draft-replace-annotations',
  'db:draft-update-content',
  'db:draft-delete',
  'db:recovery-candidate-record',
  'db:recovery-candidate-list',
  'db:recovery-candidate-update',
  'db:recovery-candidate-resolve',
  'db:finalization-link-knowledge-document',
  'db:revision-replace-pending',
  'db:revision-list',
  'db:revision-get-pending',
  'db:revision-get-full',
  'db:revision-merge',
  'db:review-create',
  'db:review-list',
  'db:review-get-latest',
  'db:review-get-full',
  'db:review-next-index',
  'db:review-delete',
  'db:post-process-create-run',
  'db:post-process-get-latest-run',
  'db:post-process-get-steps',
  'db:post-process-mark-step-ok',
  'db:post-process-mark-step-failed',
  'db:post-process-is-all-passed',
  'db:get-llm-stats',
  'db:get-llm-history',
  'db:llm-calls-clear',
  'db:save-summary-snapshot',
]

/**
 * 这三个 handler 不在统一 mutation guard 集合里（与原实现一致），但它们自带
 * try/catch 并把执行期错误转成 { success: false, error }；会话门禁仍由共享包装
 * 在 handler 之外执行并抛出，只有进入 handler 后的项目路径校验会被自行结构化。
 */
const INNER_STRUCTURED_FAILURE_CHANNELS = new Set([
  'db:continuity-save-finalized',
  'db:continuity-save-character-state-candidates',
  'db:revision-merge',
])

/** 重构前 MUTATING_DATABASE_CHANNELS 的完整快照（37 项）。 */
const EXPECTED_MUTATING_CHANNELS = [
  'db:close',
  'db:project-core-update',
  'db:project-core-synopsis-commit',
  'db:project-clear-generated-data',
  'db:blueprint-upsert',
  'db:blueprint-upsert-many',
  'db:blueprint-commit-range',
  'db:blueprint-character-sync-complete',
  'db:blueprint-update-notes',
  'db:blueprint-delete',
  'db:blueprint-clear-all',
  'db:character-roster-commit',
  'db:draft-create',
  'db:draft-update-status',
  'db:draft-update-content',
  'db:draft-replace-annotations',
  'db:draft-delete',
  'db:recovery-candidate-record',
  'db:recovery-candidate-update',
  'db:recovery-candidate-resolve',
  'db:finalization-link-knowledge-document',
  'db:revision-replace-pending',
  'db:review-create',
  'db:review-delete',
  'db:consistency-exemption-save',
  'db:consistency-exemption-revoke',
  'db:post-process-create-run',
  'db:post-process-mark-step-ok',
  'db:post-process-mark-step-failed',
  'db:save-summary-snapshot',
  'db:llm-calls-clear',
  'db:narrative-thread-plan-create',
  'db:narrative-thread-plan-update',
  'db:narrative-thread-plan-delete',
  'db:narrative-thread-event-confirm',
  'db:plot-tree-save',
  'db:plot-tree-clear',
]

const roots: string[] = []

function makeProjectRoot(label: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `vela-db-router-${label}-`))
  roots.push(dir)
  return fs.realpathSync.native(dir)
}

function rawHandler(channel: string): IpcHandler {
  const handler = mocks.handlers.get(channel)
  if (!handler) throw new Error(`Missing IPC handler: ${channel}`)
  return handler
}

function sessionContext(projectId: string, projectPath: string) {
  return { projectId, projectPath }
}

function sorted(values: Iterable<string>): string[] {
  return [...values].sort()
}

async function expectGuardRejection(
  channel: string,
  invoke: () => Promise<unknown>,
  message: string,
  options: { handlerStructuredFailure?: boolean } = {},
): Promise<void> {
  if (
    MUTATING_DATABASE_CHANNELS.has(channel)
    || (options.handlerStructuredFailure && INNER_STRUCTURED_FAILURE_CHANNELS.has(channel))
  ) {
    await expect(invoke(), channel).resolves.toMatchObject({
      success: false,
      error: expect.stringContaining(message),
    })
  } else {
    await expect(invoke(), channel).rejects.toThrow(message)
  }
}

beforeAll(() => {
  registerDatabaseController()
})

beforeEach(() => {
  projectAccess.invalidateCurrentSession()
})

afterEach(() => {
  try {
    closeActiveProjectDatabase()
  } catch {
    // 清理时数据库可能已在用例内被关闭。
  }
  projectAccess.invalidateCurrentSession()
  for (const root of roots.splice(0)) {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

describe('database controller composition', () => {
  it('registers the complete db:* channel surface exactly once through domain sub-registrars', () => {
    const registered = [...mocks.handlers.keys()]

    expect(EXPECTED_DATABASE_CHANNELS).toHaveLength(78)
    expect(mocks.registrations).toHaveLength(EXPECTED_DATABASE_CHANNELS.length)
    expect(sorted(registered)).toEqual(sorted(EXPECTED_DATABASE_CHANNELS))
    expect(new Set(mocks.registrations).size).toBe(EXPECTED_DATABASE_CHANNELS.length)
    for (const handler of mocks.handlers.values()) {
      expect(typeof handler).toBe('function')
    }
    for (const channel of registered) {
      expect(channel.startsWith('db:')).toBe(true)
    }
  })

  it('keeps the unified mutation guard set identical to the pre-split snapshot', () => {
    expect(MUTATING_DATABASE_CHANNELS.size).toBe(37)
    expect(sorted(MUTATING_DATABASE_CHANNELS)).toEqual(sorted(EXPECTED_MUTATING_CHANNELS))
    for (const channel of MUTATING_DATABASE_CHANNELS) {
      expect(mocks.handlers.has(channel)).toBe(true)
    }
  })
})

describe('database controller guard coverage across all registered channels', () => {
  it('rejects every channel when the project session context is missing', async () => {
    const root = makeProjectRoot('missing-session')
    openProjectDatabase(root)

    for (const channel of EXPECTED_DATABASE_CHANNELS) {
      await expectGuardRejection(
        channel,
        () => rawHandler(channel)({}, root),
        '缺少项目会话上下文，已拒绝操作',
      )
    }
  })

  it('rejects every channel when the caller presents an old/stale project session id', async () => {
    const root = makeProjectRoot('old-session')
    openProjectDatabase(root)
    projectAccess.beginSession({ kind: 'manifest', projectId: 'session-old', rootPath: root })

    const staleContext = sessionContext('session-new', root)
    for (const channel of EXPECTED_DATABASE_CHANNELS) {
      await expectGuardRejection(
        channel,
        () => rawHandler(channel)({}, root, staleContext),
        '项目会话已失效，已拒绝操作',
      )
    }
  })

  it('rejects every channel when the trusted session root no longer matches the active database root', async () => {
    const sessionRoot = makeProjectRoot('session-root')
    const databaseRoot = makeProjectRoot('database-root')
    openProjectDatabase(databaseRoot)
    projectAccess.beginSession({ kind: 'manifest', projectId: 'session-a', rootPath: sessionRoot })

    const context = sessionContext('session-a', sessionRoot)
    for (const channel of EXPECTED_DATABASE_CHANNELS) {
      await expectGuardRejection(
        channel,
        () => rawHandler(channel)({}, sessionRoot, context),
        '项目会话与当前数据库不匹配，已拒绝操作',
      )
    }
  })

  it('routes every channel into its domain handler and rejects a stale expected project path before data access', async () => {
    const rootA = makeProjectRoot('stale-A')
    const rootB = makeProjectRoot('current-B')
    openProjectDatabase(rootB)
    projectAccess.beginSession({ kind: 'manifest', projectId: 'session-b', rootPath: rootB })

    const context = sessionContext('session-b', rootB)
    // 每个 handler 的业务参数个数不同，但 expectedProjectPath 总是最后一个业务参数；
    // 在会话校验通过后，各子模块的项目路径断言应先于任何业务参数处理或仓库访问。
    const staleBusinessArgs = Array.from({ length: 8 }, () => rootA)
    for (const channel of EXPECTED_DATABASE_CHANNELS) {
      await expectGuardRejection(
        channel,
        () => rawHandler(channel)({}, ...staleBusinessArgs, context),
        '项目上下文已切换，已拒绝跨项目读写',
        { handlerStructuredFailure: true },
      )
    }
  })
})

describe('database controller positive routing smoke (real repositories on an empty project database)', () => {
  it('dispatches reads from every domain sub-registrar against the active project database', async () => {
    const root = makeProjectRoot('positive')
    openProjectDatabase(root)
    projectAccess.beginSession({ kind: 'manifest', projectId: 'session-positive', rootPath: root })
    const context = sessionContext('session-positive', root)
    const invoke = (channel: string, ...args: unknown[]) => rawHandler(channel)({}, ...args, root, context)

    await expect(invoke('db:project-core-get')).resolves.toBeNull()
    await expect(invoke('db:blueprint-get-all')).resolves.toEqual([])
    await expect(invoke('db:character-get-all')).resolves.toEqual([])
    await expect(invoke('db:draft-list', 1)).resolves.toEqual([])
    await expect(invoke('db:continuity-list-before', 2)).resolves.toEqual([])
    await expect(invoke('db:consistency-exemption-list')).resolves.toEqual([])
    await expect(invoke('db:narrative-thread-list')).resolves.toEqual([])
    await expect(invoke('db:review-list', 1)).resolves.toEqual([])
    await expect(invoke('db:revision-list', 1)).resolves.toEqual([])
    await expect(invoke('db:post-process-get-latest-run', 'chapter_finalize', '1')).resolves.toBeNull()
    await expect(invoke('db:recovery-candidate-list')).resolves.toEqual([])
    await expect(invoke('db:get-llm-history', 5)).resolves.toEqual([])
    await expect(invoke('db:get-llm-stats')).resolves.toMatchObject({ totalCalls: 0 })
    await expect(invoke('db:save-summary-snapshot', 1, '陆舟：平安')).resolves.toEqual({ success: true })
  })

  it('closes the active database through the lifecycle adapter and invalidates the project session', async () => {
    const root = makeProjectRoot('close')
    openProjectDatabase(root)
    projectAccess.beginSession({ kind: 'manifest', projectId: 'session-close', rootPath: root })
    const context = sessionContext('session-close', root)

    await expect(rawHandler('db:close')({}, root, context)).resolves.toEqual({ success: true })

    expect(isProjectDatabaseOpen()).toBe(false)
    expect(getActiveProjectPath()).toBeNull()
    expect(projectAccess.captureCurrentSession()).toBeNull()
  })
})
