import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import {
  closeProjectDatabase,
  setProjectDatabaseClosingHandler,
} from '../../../../electron/database'
import {
  closeActiveProjectDatabase,
  getActiveProjectPath,
  getProjectDatabaseStatus,
  isProjectDatabaseOpen,
  openProjectDatabase,
  runInProjectDatabaseTransaction,
  setProjectDatabaseClosingHandler as registerLifecycleClosingHandler,
} from '../../../../electron/database-lifecycle'
import { ProjectCoreRepository } from '../../../../electron/repositories/project-core-repository'

let projectRoot = ''

beforeEach(() => {
  projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ai-novel-lifecycle-'))
})

afterEach(() => {
  try {
    closeActiveProjectDatabase()
  } catch {
    // 测试清理时数据库可能已被显式关闭或未能打开。
  }
  setProjectDatabaseClosingHandler(null)
  registerLifecycleClosingHandler(null)
  fs.rmSync(projectRoot, { recursive: true, force: true })
})

describe('project database lifecycle adapter', () => {
  it('runs the registered closing handler even when no database is open', () => {
    const calls: string[] = []
    registerLifecycleClosingHandler(() => {
      calls.push('close')
    })
    closeActiveProjectDatabase()
    expect(calls).toEqual(['close'])
  })

  it('opens a project database and exposes only status/path through the lifecycle adapter', () => {
    expect(getProjectDatabaseStatus()).toEqual({
      activeProjectPath: null,
      databaseOpen: false,
    })
    expect(getActiveProjectPath()).toBeNull()
    expect(isProjectDatabaseOpen()).toBe(false)

    openProjectDatabase(projectRoot)

    expect(getActiveProjectPath()).toBe(projectRoot)
    expect(isProjectDatabaseOpen()).toBe(true)
    expect(getProjectDatabaseStatus()).toEqual({
      activeProjectPath: projectRoot,
      databaseOpen: true,
    })

    closeActiveProjectDatabase()

    expect(getActiveProjectPath()).toBeNull()
    expect(isProjectDatabaseOpen()).toBe(false)
    expect(getProjectDatabaseStatus()).toEqual({
      activeProjectPath: null,
      databaseOpen: false,
    })
  })

  it('triggers the closing handler while the database is still open, then resets identity', () => {
    openProjectDatabase(projectRoot)
    const observations: Array<{ open: boolean; projectPath: string | null }> = []
    registerLifecycleClosingHandler(() => {
      observations.push({
        open: isProjectDatabaseOpen(),
        projectPath: getActiveProjectPath(),
      })
    })

    closeActiveProjectDatabase()

    expect(observations).toEqual([{ open: true, projectPath: projectRoot }])
    expect(isProjectDatabaseOpen()).toBe(false)
    expect(getActiveProjectPath()).toBeNull()
  })

  it('runs project-core writes inside an atomic transaction and rolls back on failure', () => {
    openProjectDatabase(projectRoot)
    ProjectCoreRepository.init('生命周期测试', 'zh-CN')

    runInProjectDatabaseTransaction(() => {
      ProjectCoreRepository.update({ genre: 'committed-genre' })
    })
    expect(ProjectCoreRepository.get()?.genre).toBe('committed-genre')

    expect(() => runInProjectDatabaseTransaction(() => {
      ProjectCoreRepository.update({ genre: 'rolled-back-genre' })
      throw new Error('transaction boom')
    })).toThrow('transaction boom')

    expect(ProjectCoreRepository.get()?.genre).toBe('committed-genre')
  })

  it('rejects transactional writes when no project database is open', () => {
    expect(() => runInProjectDatabaseTransaction(() => 'never')).toThrow('项目数据库未打开')
  })

  it('keeps database.ts closing-hook registration working for repository-level callers', () => {
    const calls: string[] = []
    setProjectDatabaseClosingHandler(() => {
      calls.push('direct')
    })
    closeProjectDatabase()
    expect(calls).toEqual(['direct'])
  })
})
