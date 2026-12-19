import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

type IpcHandler = (event: unknown, ...args: unknown[]) => Promise<unknown> | unknown

const harness = vi.hoisted(() => ({
  handlers: new Map<string, IpcHandler>(),
}))

// 只替换 Electron 宿主边界；db-controller 的统一会话门禁、BlueprintRepository、
// 真实 SQLite 项目数据库与渲染层蓝图客户端都使用真实实现。
vi.mock('electron', () => ({
  ipcMain: {
    handle: vi.fn((channel: string, handler: IpcHandler) => {
      harness.handlers.set(channel, handler)
    }),
  },
}))

import { registerDatabaseController } from '../../../electron/controllers/db-controller'
import { closeProjectDatabase, initProjectDatabase } from '../../../electron/database'
import { BlueprintRepository } from '../../../electron/repositories/blueprint-repository'
import { projectAccess } from '../../../electron/services/project-access'
import {
  dbBlueprintGetAllWithSession,
  dbBlueprintGetWithSession,
  dbBlueprintUpsertWithSession,
} from '../../../src/services/clients/blueprint-client'
import type { BlueprintData } from '../../../src/shared/blueprint'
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

/** 模拟页面预加载脚本暴露的 window.velaAPI，只把调用转交给真实注册的目录数据请求处理函数（db:*）。 */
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

let parent: string
let projectRoot: string
let projectId: string
let session: ProjectSessionContext
let ipcCalls: PreloadCall[]

function createProjectFixture(name: string): { rootPath: string; projectId: string } {
  const trusted = projectAccess.createProject(parent, name)
  const lease = projectAccess.beginSession(trusted)
  initProjectDatabase(lease.rootPath)
  return { rootPath: lease.rootPath, projectId: lease.projectId }
}

function blueprintFor(
  chapterNumber: number,
  overrides: Partial<BlueprintData> = {},
): BlueprintData {
  return {
    chapterNumber,
    title: `第${chapterNumber}章`,
    role: '发展',
    purpose: '推进主线',
    keyEvents: '守夜人发现钟楼密道',
    characters: ['守夜人', '钟表匠'],
    suspenseHook: '密道尽头传来钟声',
    userGuidance: '保持克制',
    notes: '',
    notesUpdatedAt: '',
    ...overrides,
  }
}

beforeAll(() => {
  registerDatabaseController()
})

beforeEach(() => {
  parent = fs.mkdtempSync(path.join(os.tmpdir(), 'vela-flow-blueprint-'))
  temporaryParents.push(parent)
  const fixture = createProjectFixture('novel')
  projectRoot = fixture.rootPath
  projectId = fixture.projectId
  session = Object.freeze({ projectId, projectPath: projectRoot })
  ipcCalls = []
  installPreloadBridge(ipcCalls)
  setActiveProjectSessionContext(session)
  setActiveProjectSnapshot(null)
})

afterEach(() => {
  closeProjectDatabase()
  projectAccess.invalidateCurrentSession()
  setActiveProjectSessionContext(null)
  setActiveProjectSnapshot(null)
  vi.unstubAllGlobals()
  for (const directory of temporaryParents.splice(0)) {
    fs.rmSync(directory, { recursive: true, force: true })
  }
})

describe('跨层流程：章节蓝图经进程间通信写入项目数据库后读回与修订', () => {
  it('界面层蓝图客户端写入章节蓝图，关闭重开数据库后仍能经进程间通信读回并原地修订', async () => {
    const blueprint = blueprintFor(1, {
      title: '雨夜来信',
      keyEvents: '守夜人收到没有署名的信，\n按约来到旧钟楼。',
      notes: '初版细纲',
    })

    const upsert = await dbBlueprintUpsertWithSession(session, blueprint, projectRoot)
    expect(upsert).toEqual({ success: true })
    expect(ipcCalls.at(-1)).toMatchObject({ channel: 'db:blueprint-upsert' })
    // 渲染层冻结的项目会话必须随项目域请求一起穿过 IPC。
    expect(ipcCalls.at(-1)!.args.at(-1)).toEqual(session)

    const allAfterCreate = await dbBlueprintGetAllWithSession(session, projectRoot)
    expect(allAfterCreate).toEqual([blueprint])
    expect(await dbBlueprintGetWithSession(session, 1, projectRoot)).toEqual(blueprint)
    expect(BlueprintRepository.getByChapter(1)).toEqual(blueprint)

    // 关闭并从磁盘重新打开 SQLite：读回的仍是持久化事实而不是内存缓存。
    closeProjectDatabase()
    initProjectDatabase(projectRoot)
    expect(await dbBlueprintGetAllWithSession(session, projectRoot)).toEqual([blueprint])
    expect(await dbBlueprintGetWithSession(session, 1, projectRoot)).toEqual(blueprint)

    // 同一章节再次提交是修订，不应产生重复章节行。
    const revised = blueprintFor(1, {
      title: '雨夜来信（修订）',
      role: '高潮',
      keyEvents: '守夜人进入钟楼密道，\n发现被改写的值班表。',
      characters: ['守夜人', '钟表匠', '神秘来信人'],
      suspenseHook: '值班表上写着守夜人自己的名字',
      userGuidance: '强化悬疑，不要提前揭示真凶',
      notes: '修订后的细纲',
      notesUpdatedAt: '2026-01-02T03:04:05.000Z',
    })
    expect(await dbBlueprintUpsertWithSession(session, revised, projectRoot))
      .toEqual({ success: true })

    const allAfterRevision = await dbBlueprintGetAllWithSession(session, projectRoot)
    expect(allAfterRevision).toHaveLength(1)
    expect(allAfterRevision).toEqual([revised])
    expect(await dbBlueprintGetWithSession(session, 1, projectRoot)).toEqual(revised)
    expect(BlueprintRepository.getAll()).toEqual([revised])
  })

  it('项目切换后旧会话的蓝图读写被门禁拒绝，跨项目路径与数据互不串写', async () => {
    const blueprintA = blueprintFor(1, {
      title: '甲项目第一章',
      keyEvents: '甲项目独有的关键情节',
    })
    expect(await dbBlueprintUpsertWithSession(session, blueprintA, projectRoot))
      .toEqual({ success: true })

    const fixtureB = createProjectFixture('other-novel')
    expect(fixtureB.rootPath).not.toBe(projectRoot)
    // 新项目 B 的数据库是独立事实源，没有继承 A 的蓝图。
    expect(BlueprintRepository.getAll()).toEqual([])

    // 主进程当前是 B，渲染层仍持有 A 的冻结会话：写入被拒绝且不污染 B。
    const staleWrite = await dbBlueprintUpsertWithSession(
      session,
      blueprintFor(2, { title: '旧会话试图写入的第二章' }),
      projectRoot,
    )
    expect(staleWrite).toMatchObject({ success: false })
    expect(staleWrite.error).toEqual(expect.stringContaining('项目会话'))
    expect(BlueprintRepository.getAll()).toEqual([])

    // 旧会话读取 A 也被拒绝（只读通道直接抛出），不会拿到 B 的数据。
    await expect(dbBlueprintGetAllWithSession(session, projectRoot))
      .rejects.toThrow(/项目会话/)

    // 切回 A：A 中只有原先写入的第一章，没有出现旧会话的第二章。
    const probedA = projectAccess.probeExistingProject(projectRoot)
    if (probedA.kind !== 'manifest') throw new Error('测试项目 A 清单缺失')
    projectAccess.beginSession(probedA)
    initProjectDatabase(projectRoot)
    expect(await dbBlueprintGetAllWithSession(session, projectRoot)).toEqual([blueprintA])
    expect(await dbBlueprintGetWithSession(session, 2, projectRoot)).toBeNull()

    // 会话确实是当前 A 的，但请求携带 B 的路径：路径围栏拒绝跨项目写入。
    const crossPathWrite = await dbBlueprintUpsertWithSession(
      session,
      blueprintFor(3, { title: '试图写入 B 的第三章' }),
      fixtureB.rootPath,
    )
    expect(crossPathWrite).toMatchObject({ success: false })
    expect(crossPathWrite.error).toEqual(expect.stringContaining('项目上下文已切换'))
    expect(await dbBlueprintGetAllWithSession(session, projectRoot)).toEqual([blueprintA])

    // 切到 B 确认它始终为空，A 的失败写入没有泄漏到 B。
    const probedB = projectAccess.probeExistingProject(fixtureB.rootPath)
    if (probedB.kind !== 'manifest') throw new Error('测试项目 B 清单缺失')
    const sessionB = projectAccess.beginSession(probedB)
    initProjectDatabase(fixtureB.rootPath)
    expect(BlueprintRepository.getAll()).toEqual([])
    expect(await dbBlueprintGetWithSession(
      { projectId: sessionB.projectId, projectPath: sessionB.rootPath },
      1,
      fixtureB.rootPath,
    )).toBeNull()
  })
})
