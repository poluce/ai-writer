import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

type IpcHandler = (...args: unknown[]) => Promise<unknown>

const handlers = new Map<string, IpcHandler>()

vi.mock('electron', () => ({
  ipcMain: {
    handle: vi.fn((channel: string, handler: IpcHandler) => {
      handlers.set(channel, handler)
    }),
  },
  dialog: {
    showOpenDialog: vi.fn(),
  },
}))

import { closeProjectDatabase, initProjectDatabase } from '../../../../../electron/database'
import { registerProjectController } from '../../../../../electron/controllers/project-controller'
import { ProjectCoreRepository } from '../../../../../electron/repositories/project-core-repository'
import { UpdateLedgerRepository } from '../../../../../electron/repositories/update-ledger-repository'
import { projectAccess } from '../../../../../electron/services/project-access'
import { DEFAULT_PROJECT_UPDATE_WATCH_SETTINGS } from '../../../../../src/shared/project-update-watch'

function handler(channel: string): IpcHandler {
  const registered = handlers.get(channel)
  if (!registered) throw new Error(`Missing IPC handler: ${channel}`)
  return registered
}

let parentDirectory = ''
let projectRoot = ''
let projectSession = { projectId: '', projectPath: '' }

beforeAll(() => {
  registerProjectController()
})

beforeEach(() => {
  parentDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'vela-watch-ipc-'))
  const project = projectAccess.createProject(parentDirectory, 'watch-ipc')
  const lease = projectAccess.beginSession(project)
  projectRoot = lease.rootPath
  projectSession = { projectId: lease.projectId, projectPath: lease.rootPath }
  initProjectDatabase(projectRoot)
  ProjectCoreRepository.init('监听设置')
  UpdateLedgerRepository.ensureInitialized()
})

afterEach(() => {
  closeProjectDatabase()
  projectAccess.invalidateCurrentSession()
  fs.rmSync(parentDirectory, { recursive: true, force: true })
})

describe('本项目更新监听设置的读取和保存', () => {
  it('reads default watch settings when the project session is the first argument', async () => {
    await expect(handler('project:update-watch-get')({}, projectSession)).resolves.toEqual({
      success: true,
      settings: { ...DEFAULT_PROJECT_UPDATE_WATCH_SETTINGS },
    })
  })

  it('saves watch settings when the project session comes first and the settings object comes second', async () => {
    const next = {
      projectInformation: true,
      architecture: true,
      blueprint: false,
      characters: false,
      narrativeThreads: false,
      interfaceState: false,
      files: ['notes.md'],
    }
    await expect(handler('project:update-watch-save')({}, projectSession, next)).resolves.toEqual({
      success: true,
    })
    await expect(handler('project:update-watch-get')({}, projectSession)).resolves.toMatchObject({
      success: true,
      settings: next,
    })
  })

  it('refuses to read or save watch settings when the project session is missing', async () => {
    await expect(handler('project:update-watch-get')({})).resolves.toMatchObject({
      success: false,
    })
    await expect(handler('project:update-watch-save')({}, {
      ...DEFAULT_PROJECT_UPDATE_WATCH_SETTINGS,
      architecture: true,
    })).resolves.toMatchObject({
      success: false,
    })
  })

  it('旧保存结果没有界面状态字段时，读取后仍默认附带界面快照', async () => {
    await expect(handler('project:update-watch-save')({}, projectSession, {
      projectInformation: true,
      architecture: false,
      blueprint: false,
      characters: false,
      narrativeThreads: false,
      files: [],
    })).resolves.toEqual({ success: true })
    await expect(handler('project:update-watch-get')({}, projectSession)).resolves.toMatchObject({
      success: true,
      settings: { interfaceState: true },
    })
  })
})
