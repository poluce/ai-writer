import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

type IpcHandler = (event: unknown, ...args: unknown[]) => Promise<unknown> | unknown

const harness = vi.hoisted(() => ({
  handlers: new Map<string, IpcHandler>(),
}))

// 只替换 Electron 宿主边界与不参与该流程的向量引擎；项目 controller、
// 会话守卫、数据库生命周期、repository、SQLite 与最近项目文件均为真实实现。
vi.mock('electron', () => ({
  ipcMain: {
    handle: vi.fn((channel: string, handler: IpcHandler) => {
      harness.handlers.set(channel, handler)
    }),
  },
  dialog: {
    showOpenDialog: vi.fn(),
  },
}))

vi.mock('../../../electron/vector-store', () => ({
  closeConnection: vi.fn(),
}))

import { registerProjectController } from '../../../electron/controllers/project-controller'
import { closeProjectDatabase } from '../../../electron/database'
import { projectAccess } from '../../../electron/services/project-access'
import { RECENT_PROJECTS_PATH } from '../../../electron/utils/config-utils'
import {
  projectCreate,
  projectGetRuntimeContext,
  projectOpen,
  projectRecentList,
  projectSaveWithSession,
} from '../../../src/services/clients/project-client'
import type { CreateProjectConfig } from '../../../src/shared/ipc-channels'
import type { NovelConfig, ProjectData } from '../../../src/shared/domain-data'
import {
  projectSessionContextFromProject,
  setActiveProjectSessionContext,
  setActiveProjectSnapshot,
} from '../../../src/shared/project-session-context'

const temporaryParents: string[] = []

interface PreloadCall {
  channel: string
  args: unknown[]
}

/**
 * 模拟 preload 暴露的 window.velaAPI：把渲染层领域客户端的调用转交给真实
 * 注册的 IPC handler，不 mock controller 或任何持久化层。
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

let parent: string
let ipcCalls: PreloadCall[]

const baseNovelConfig: NovelConfig = {
  writingLanguage: 'zh-CN',
  creativeStrategy: 'consistency-first',
  genre: '奇幻',
  subGenre: '史诗',
  targetAudience: '成人',
  totalChapters: 120,
  wordsPerChapter: 3200,
  plotStructure: 'multi_thread',
  narrativePOV: 'first_person',
  coreOutline: '新版核心大纲：守夜人追查失落钟楼',
  worldSetting: '双城世界',
  goldenFinger: '记忆回溯',
  protagonistProfile: '沉默的守夜人',
  globalGuidance: '保持悬念，不要提前揭示真凶',
  writingStyle: '冷峻克制',
  referenceWorks: '无',
}

async function createProjectThroughClient(
  name: string,
  token: string,
  overrides: Partial<CreateProjectConfig> = {},
) {
  return await projectCreate({
    name,
    path: parent,
    genre: '悬疑',
    targetAudience: '成人',
    writingLanguage: 'zh-CN',
    ...overrides,
  }, token, null)
}

async function openProjectThroughClient(
  projectPath: string,
  token: string,
  rendererProjectPath: string | null,
) {
  return await projectOpen(projectPath, token, rendererProjectPath)
}

function activeSessionFor(project: ProjectData) {
  const session = projectSessionContextFromProject(project)
  if (!session) throw new Error('测试项目缺少有效会话身份')
  setActiveProjectSessionContext(session)
  setActiveProjectSnapshot(project)
  return session
}

beforeAll(() => {
  registerProjectController()
})

beforeEach(() => {
  parent = fs.mkdtempSync(path.join(os.tmpdir(), 'vela-flow-project-'))
  temporaryParents.push(parent)
  // 最近项目写在测试隔离的 VELA_HOME 中；每个用例从空列表开始，避免上一用例
  // 已删除的临时项目残留在列表里。
  fs.rmSync(RECENT_PROJECTS_PATH, { force: true })
  ipcCalls = []
  installPreloadBridge(ipcCalls)
  setActiveProjectSessionContext(null)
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

describe('跨层流程：项目创建、打开切换、配置保存与真实 SQLite 持久化', () => {
  it('创建并打开项目后保存配置，重新打开仍能从 SQLite 读回保存结果', async () => {
    const created = await createProjectThroughClient('长夜行', 'create-A')
    expect(created).toMatchObject({
      success: true,
      projectId: expect.any(String),
      requestToken: 'create-A',
      activeProjectPath: null,
      databaseRestored: true,
      dbReady: true,
    })
    const expectedRoot = path.join(fs.realpathSync.native(parent), '长夜行')
    expect(created.projectPath).toBe(expectedRoot)
    expect(await projectGetRuntimeContext()).toEqual({
      activeProjectPath: null,
      dbReady: true,
    })
    // 最近项目导航是创建/保存的真实侧效应，写到测试隔离的 VELA_HOME。
    expect(await projectRecentList()).toEqual([
      expect.objectContaining({ name: '长夜行', path: created.projectPath }),
    ])

    const opened = await openProjectThroughClient(created.projectPath!, 'open-A-1', null)
    expect(opened).toMatchObject({
      success: true,
      requestToken: 'open-A-1',
      activeProjectPath: created.projectPath,
      databaseRestored: true,
      dbReady: true,
    })
    expect(opened.project).not.toBeNull()
    expect(opened.project).toMatchObject({
      id: created.projectId,
      name: '长夜行',
      path: created.projectPath,
    })
    expect(opened.project!.novelConfig).toMatchObject({
      genre: '悬疑',
      targetAudience: '成人',
      writingLanguage: 'zh-CN',
    })
    expect(await projectGetRuntimeContext()).toEqual({
      activeProjectPath: created.projectPath,
      dbReady: true,
    })

    const session = activeSessionFor(opened.project!)
    const saved = await projectSaveWithSession(session, opened.project!.id, {
      path: opened.project!.path,
      name: '长夜行·修订',
      novelConfig: baseNovelConfig,
    }, opened.project!.path)
    expect(saved).toMatchObject({ success: true })

    // 重新经 IPC 打开会关闭并重新打开同一 SQLite 文件，读回的不是内存草稿。
    const reopened = await openProjectThroughClient(
      opened.project!.path,
      'open-A-2',
      opened.project!.path,
    )
    expect(reopened).toMatchObject({
      success: true,
      activeProjectPath: opened.project!.path,
      databaseRestored: true,
      dbReady: true,
    })
    expect(reopened.project).toMatchObject({
      id: created.projectId,
      name: '长夜行·修订',
      path: opened.project!.path,
    })
    expect(reopened.project!.novelConfig).toMatchObject(baseNovelConfig)
    expect(await projectGetRuntimeContext()).toEqual({
      activeProjectPath: opened.project!.path,
      dbReady: true,
    })
    expect(await projectRecentList()).toEqual([
      expect.objectContaining({ name: '长夜行·修订', path: opened.project!.path }),
    ])
    expect(ipcCalls.map(call => call.channel)).toEqual([
      'project:create',
      'project:get-runtime-context',
      'project:recent-list',
      'project:open',
      'project:get-runtime-context',
      'project:save',
      'project:open',
      'project:get-runtime-context',
      'project:recent-list',
    ])
  })

  it('从项目 A 切到项目 B 后保存互相隔离，旧会话或伪造项目的写入都不能覆盖任一项目', async () => {
    const createdA = await createProjectThroughClient('甲项目', 'create-A', { genre: '悬疑' })
    expect(createdA).toMatchObject({ success: true, activeProjectPath: null })
    const openedA = await openProjectThroughClient(createdA.projectPath!, 'open-A', null)
    expect(openedA).toMatchObject({ success: true, activeProjectPath: createdA.projectPath })
    const projectA = openedA.project!
    const sessionA = activeSessionFor(projectA)
    const configA: NovelConfig = {
      ...baseNovelConfig,
      genre: '悬疑',
      coreOutline: '甲项目核心大纲：雨夜失踪案',
      totalChapters: 80,
    }
    expect(await projectSaveWithSession(sessionA, projectA.id, {
      path: projectA.path,
      name: '甲项目·定稿',
      novelConfig: configA,
    }, projectA.path)).toMatchObject({ success: true })
    expect(await projectGetRuntimeContext()).toEqual({
      activeProjectPath: projectA.path,
      dbReady: true,
    })

    // 在 A 打开时创建 B：创建只落盘，完成后仍恢复 A 的数据库与租约。
    const createdB = await createProjectThroughClient('乙项目', 'create-B', { genre: '科幻' })
    expect(createdB).toMatchObject({
      success: true,
      requestToken: 'create-B',
      activeProjectPath: projectA.path,
      databaseRestored: true,
      dbReady: true,
    })
    expect(createdB.projectId).not.toBe(projectA.id)
    expect(await projectGetRuntimeContext()).toEqual({
      activeProjectPath: projectA.path,
      dbReady: true,
    })

    const openedB = await openProjectThroughClient(
      createdB.projectPath!,
      'open-B',
      projectA.path,
    )
    expect(openedB).toMatchObject({
      success: true,
      activeProjectPath: createdB.projectPath,
      databaseRestored: true,
      dbReady: true,
    })
    const projectB = openedB.project!
    expect(projectB).toMatchObject({
      id: createdB.projectId,
      name: '乙项目',
      path: createdB.projectPath,
    })
    expect(projectB.id).not.toBe(projectA.id)
    // B 是独立数据库，不继承 A 的类型/大纲/章节数。
    expect(projectB.novelConfig).toMatchObject({ genre: '科幻', coreOutline: '' })
    expect(projectB.novelConfig.totalChapters).not.toBe(80)

    const sessionB = activeSessionFor(projectB)
    const configB: NovelConfig = {
      ...baseNovelConfig,
      genre: '科幻',
      coreOutline: '乙项目核心大纲：星港回声',
      totalChapters: 60,
    }
    expect(await projectSaveWithSession(sessionB, projectB.id, {
      path: projectB.path,
      name: '乙项目·修订',
      novelConfig: configB,
    }, projectB.path)).toMatchObject({ success: true })

    // 旧 A 会话仍尝试用 A 的路径/数据保存：任何字段都不能落盘。
    const staleFromA = await projectSaveWithSession(sessionA, projectA.id, {
      path: projectA.path,
      name: '甲项目被旧会话串写',
      novelConfig: { ...configA, genre: '恐怖', coreOutline: '被串写的旧会话大纲' },
    }, projectA.path)
    expect(staleFromA).toMatchObject({ success: false })
    expect(staleFromA.error).toEqual(expect.stringContaining('项目上下文已切换'))

    // 旧 A 会话借当前 B 路径与项目身份写入：被主进程 ProjectAccess 租约守卫拒绝。
    const spoofedWithSessionA = await projectSaveWithSession(sessionA, projectA.id, {
      path: projectB.path,
      name: '跨会话写入 B',
      novelConfig: { ...configB, genre: '被污染' },
    }, projectB.path)
    expect(spoofedWithSessionA).toMatchObject({ success: false })
    expect(spoofedWithSessionA.error).toEqual(expect.stringContaining('项目会话'))

    // 再用当前 B 会话带 A 的身份：项目 ID 与冻结会话不匹配，同样不得写入。
    const mismatchedProjectId = await projectSaveWithSession(sessionB, projectA.id, {
      path: projectB.path,
      name: '错配项目身份写入 B',
      novelConfig: { ...configB, genre: '被错配污染' },
    }, projectB.path)
    expect(mismatchedProjectId).toMatchObject({ success: false })
    expect(mismatchedProjectId.error).toEqual(expect.stringContaining('项目身份不匹配'))

    expect(await projectGetRuntimeContext()).toEqual({
      activeProjectPath: projectB.path,
      dbReady: true,
    })

    // 重新打开 B 与 A，读回各自保存的数据，确认失败写入没有任何持久化副作用。
    const reopenedB = await openProjectThroughClient(projectB.path, 'reopen-B', projectB.path)
    expect(reopenedB).toMatchObject({ success: true, activeProjectPath: projectB.path })
    expect(reopenedB.project).toMatchObject({
      id: projectB.id,
      name: '乙项目·修订',
      path: projectB.path,
    })
    expect(reopenedB.project!.novelConfig).toMatchObject({
      genre: '科幻',
      coreOutline: '乙项目核心大纲：星港回声',
      totalChapters: 60,
    })

    const reopenedA = await openProjectThroughClient(projectA.path, 'reopen-A', projectB.path)
    expect(reopenedA).toMatchObject({ success: true, activeProjectPath: projectA.path })
    expect(reopenedA.project).toMatchObject({
      id: projectA.id,
      name: '甲项目·定稿',
      path: projectA.path,
    })
    expect(reopenedA.project!.novelConfig).toMatchObject({
      genre: '悬疑',
      coreOutline: '甲项目核心大纲：雨夜失踪案',
      totalChapters: 80,
    })
  })
})
