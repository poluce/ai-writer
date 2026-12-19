import { createHash } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

type IpcHandler = (event: unknown, ...args: unknown[]) => Promise<unknown> | unknown

const harness = vi.hoisted(() => ({
  handlers: new Map<string, IpcHandler>(),
}))

// 只替换 Electron 宿主边界；controller、会话守卫、service、repository、
// SQLite 与实体稿发布都使用真实实现。
vi.mock('electron', () => ({
  ipcMain: {
    handle: vi.fn((channel: string, handler: IpcHandler) => {
      harness.handlers.set(channel, handler)
    }),
  },
}))

import { registerFinalizationController } from '../../../electron/controllers/finalization-controller'
import { closeProjectDatabase, initProjectDatabase } from '../../../electron/database'
import { DraftRepository } from '../../../electron/repositories/draft-repository'
import { FinalizationRepository } from '../../../electron/repositories/finalization-repository'
import { projectAccess } from '../../../electron/services/project-access'
import type { FinalizationSnapshot } from '../../../src/services/finalization-snapshot'
import {
  commitFinalizationSnapshot,
  retryFinalizationPublication,
} from '../../../src/services/clients/finalization-client'
import type { ProjectSessionContext } from '../../../src/shared/ipc-channels'
import {
  setActiveProjectSessionContext,
  setActiveProjectSnapshot,
} from '../../../src/shared/project-session-context'

const temporaryParents: string[] = []

interface PreloadCall {
  channel: string
  args: unknown[]
}

/**
 * 模拟 preload 暴露的 window.velaAPI：只把调用转交给真实注册的 IPC handler。
 * 这里没有 mock 任何业务层，SQLite 与磁盘文件都是真实写入。
 */
function installPreloadBridge(calls: PreloadCall[]): void {
  const invoke = async (channel: string, ...args: unknown[]): Promise<unknown> => {
    calls.push({ channel, args })
    const handler = harness.handlers.get(channel)
    if (!handler) throw new Error(`Missing IPC handler: ${channel}`)
    return await handler({}, ...args)
  }
  vi.stubGlobal('window', {
    velaAPI: {
      invoke,
      on: () => () => {},
      once: () => {},
      send: () => {},
      setZoomLevel: () => {},
      setZoomFactor: () => {},
      getZoomLevel: () => 0,
    },
  })
}

let projectRoot: string
let projectId: string
let session: ProjectSessionContext
let draftId: number
let ipcCalls: PreloadCall[]

function createProjectFixture(parent: string, name: string): { rootPath: string; projectId: string } {
  const trusted = projectAccess.createProject(parent, name)
  const lease = projectAccess.beginSession(trusted)
  initProjectDatabase(lease.rootPath)
  return { rootPath: lease.rootPath, projectId: lease.projectId }
}

function snapshotFor(
  overrides: Partial<FinalizationSnapshot> & { draftId: number; chapterNumber: number },
): FinalizationSnapshot {
  return {
    tabId: `tab-${overrides.draftId}`,
    projectPath: projectRoot,
    projectSession: session,
    chapterTitle: '夜雨',
    content: '默认正文',
    contentRevision: 1,
    ...overrides,
  }
}

beforeAll(() => {
  registerFinalizationController()
})

beforeEach(() => {
  const parent = fs.mkdtempSync(path.join(os.tmpdir(), 'vela-flow-finalization-'))
  temporaryParents.push(parent)
  const fixture = createProjectFixture(parent, 'novel')
  projectRoot = fixture.rootPath
  projectId = fixture.projectId
  session = Object.freeze({ projectId, projectPath: projectRoot })
  draftId = DraftRepository.create({
    chapterNumber: 1,
    source: 'write',
    content: '草稿里的原始正文',
    wordCount: 8,
  })
  setActiveProjectSessionContext(session)
  ipcCalls = []
  installPreloadBridge(ipcCalls)
})

afterEach(() => {
  closeProjectDatabase()
  projectAccess.invalidateCurrentSession()
  setActiveProjectSessionContext(null)
  setActiveProjectSnapshot(null)
  vi.unstubAllGlobals()
  for (const parent of temporaryParents.splice(0)) {
    fs.rmSync(parent, { recursive: true, force: true })
  }
})

describe('跨层流程：定稿提交、实体稿发布与不可替换快照', () => {
  it('渲染层定稿客户端经 IPC 到 controller/service/repository，最终在 SQLite 与磁盘同时可读回', async () => {
    const chapterTitle = '夜雨'
    const content = '正文第一段。\n\n正文第二段。'
    const snapshot = snapshotFor({
      draftId,
      chapterNumber: 1,
      chapterTitle,
      content,
      contentRevision: 4,
    })
    const expectedHash = createHash('sha256').update(content, 'utf8').digest('hex')

    const result = await commitFinalizationSnapshot(snapshot)

    expect(result).toMatchObject({
      success: true,
      committed: true,
      draftId,
      contentRevision: 4,
      contentHash: expectedHash,
      publicationStatus: 'published',
    })
    expect(typeof result.finalizationId).toBe('string')
    expect(result.finalizationId).not.toBe('')
    expect(ipcCalls.map(call => call.channel)).toEqual(['finalization:commit'])

    // SQLite 权威事实：定稿快照、修订号、哈希与发布 outbox 在同一事务提交。
    const record = FinalizationRepository.get(result.finalizationId!)
    expect(record).not.toBeNull()
    expect(record).toMatchObject({
      finalizationId: result.finalizationId,
      draftId,
      chapterNumber: 1,
      chapterTitle,
      contentSnapshot: content,
      contentHash: expectedHash,
      contentRevision: 4,
      publicationStatus: 'published',
      lastError: '',
    })
    expect(record!.publishedAt).toEqual(expect.any(String))
    expect(path.dirname(record!.targetFileName)).toBe('.')
    expect(FinalizationRepository.listAuthoritativeForExport()).toEqual([
      expect.objectContaining({
        draftId,
        chapterNumber: 1,
        finalizationId: result.finalizationId,
        content,
        contentHash: expectedHash,
      }),
    ])

    const draft = DraftRepository.getFull(draftId)
    expect(draft).toMatchObject({
      id: draftId,
      chapterNumber: 1,
      status: 'finalized',
      content,
    })
    expect(draft!.wordCount).toBeGreaterThan(0)

    // 实体稿是可读回的物理投影，且不能留下临时文件。
    const manuscriptPath = path.join(projectRoot, record!.targetFileName)
    expect(fs.existsSync(manuscriptPath)).toBe(true)
    expect(fs.readFileSync(manuscriptPath, 'utf8')).toBe(`第1章 ${chapterTitle}\n\n${content}`)
    expect(fs.readdirSync(projectRoot).filter(name => name.endsWith('.tmp'))).toEqual([])

    // 响应丢失后的重试与同一冻结快照重放都不得产生第二份提交/第二个文件。
    const retried = await retryFinalizationPublication(result.finalizationId!, session)
    expect(retried).toMatchObject({
      success: true,
      committed: true,
      finalizationId: result.finalizationId,
      publicationStatus: 'published',
    })
    const replayed = await commitFinalizationSnapshot(snapshot)
    expect(replayed).toMatchObject({
      success: true,
      committed: true,
      finalizationId: result.finalizationId,
      publicationStatus: 'published',
    })
    expect(ipcCalls.map(call => call.channel)).toEqual([
      'finalization:commit',
      'finalization:retry',
      'finalization:commit',
    ])
    expect(FinalizationRepository.listRecent(10)).toHaveLength(1)
    expect(fs.readdirSync(projectRoot).filter(name => name.endsWith('.txt'))).toHaveLength(1)
    expect(fs.readFileSync(manuscriptPath, 'utf8')).toBe(`第1章 ${chapterTitle}\n\n${content}`)
  })

  it('同一草稿的不同正文再次提交会被拒绝，数据库事实与实体稿都保持首次快照', async () => {
    const originalContent = '首次定稿正文，任何后续提交都不能替换它。'
    const first = await commitFinalizationSnapshot(snapshotFor({
      draftId,
      chapterNumber: 1,
      chapterTitle: '夜雨',
      content: originalContent,
      contentRevision: 2,
    }))
    expect(first).toMatchObject({
      success: true,
      committed: true,
      publicationStatus: 'published',
    })

    const recordBefore = FinalizationRepository.get(first.finalizationId!)
    expect(recordBefore).not.toBeNull()
    const manuscriptPath = path.join(projectRoot, recordBefore!.targetFileName)
    const manuscriptBefore = fs.readFileSync(manuscriptPath, 'utf8')

    const replacement = await commitFinalizationSnapshot(snapshotFor({
      draftId,
      chapterNumber: 1,
      chapterTitle: '夜雨',
      content: '试图覆盖已定稿事实的正文',
      contentRevision: 5,
    }))

    expect(replacement).toMatchObject({ success: false, committed: false })
    expect(replacement.error).toContain('已有内容不同的不可替换定稿提交')
    expect(replacement.publicationStatus).toBeUndefined()
    expect(FinalizationRepository.get(first.finalizationId!)).toEqual(recordBefore)
    expect(FinalizationRepository.listRecent(10)).toHaveLength(1)
    expect(DraftRepository.getFull(draftId)).toMatchObject({
      status: 'finalized',
      content: originalContent,
    })
    expect(fs.readFileSync(manuscriptPath, 'utf8')).toBe(manuscriptBefore)
    expect(fs.readdirSync(projectRoot).filter(name => name.endsWith('.txt'))).toHaveLength(1)
  })

  it('项目切换后主进程会话守卫拒绝旧会话的定稿写入，且不污染另一个项目', async () => {
    const first = await commitFinalizationSnapshot(snapshotFor({
      draftId,
      chapterNumber: 1,
      chapterTitle: '第一章',
      content: 'A 项目已定稿正文',
      contentRevision: 1,
    }))
    expect(first).toMatchObject({ success: true, publicationStatus: 'published' })

    const secondDraftId = DraftRepository.create({
      chapterNumber: 2,
      source: 'write',
      content: 'A 项目第二章草稿',
      wordCount: 8,
    })
    const staleSnapshot = snapshotFor({
      draftId: secondDraftId,
      chapterNumber: 2,
      chapterTitle: '第二章',
      content: 'A 项目第二章试图定稿',
      contentRevision: 1,
    })
    const filesInABefore = fs.readdirSync(projectRoot).sort()

    // 主进程已切到项目 B：数据库连接与受信会话租约都属于 B，但渲染层仍握着 A 的冻结会话。
    const parent = path.dirname(projectRoot)
    const fixtureB = createProjectFixture(parent, 'other-novel')
    expect(fixtureB.rootPath).not.toBe(projectRoot)

    const staleWrite = await commitFinalizationSnapshot(staleSnapshot)
    expect(staleWrite).toMatchObject({ success: false, committed: false })
    expect(staleWrite.error).toEqual(expect.stringContaining('项目会话'))

    // 新项目 B 的 SQLite 与目录里没有产生任何定稿记录或实体稿。
    expect(FinalizationRepository.listRecent(10)).toEqual([])
    expect(fs.readdirSync(fixtureB.rootPath).filter(name => name.endsWith('.txt'))).toEqual([])

    // 渲染层也切到 B 后，旧 A 快照在客户端即被拒绝，不再发出 IPC。
    setActiveProjectSessionContext({ projectId: fixtureB.projectId, projectPath: fixtureB.rootPath })
    const callsBeforeRejectedSnapshots = ipcCalls.length
    await expect(commitFinalizationSnapshot(staleSnapshot))
      .rejects.toThrow('项目会话已变化，已拒绝提交旧定稿快照')
    await expect(retryFinalizationPublication(first.finalizationId!, session))
      .rejects.toThrow('项目会话已变化，已拒绝实体稿重试')
    expect(ipcCalls.length).toBe(callsBeforeRejectedSnapshots)

    // 切回 A 读回：第二章仍是未定稿草稿，只有第一章的实体稿存在。
    initProjectDatabase(projectRoot)
    expect(FinalizationRepository.getByDraftId(secondDraftId)).toBeNull()
    expect(DraftRepository.getFull(secondDraftId)).toMatchObject({
      status: 'draft',
      content: 'A 项目第二章草稿',
    })
    expect(fs.readdirSync(projectRoot).sort()).toEqual(filesInABefore)
    expect(FinalizationRepository.get(first.finalizationId!)).toMatchObject({
      publicationStatus: 'published',
      contentSnapshot: 'A 项目已定稿正文',
    })
  })
})
