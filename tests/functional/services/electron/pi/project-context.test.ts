import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { closeProjectDatabase, initProjectDatabase } from '../../../../../electron/database'
import { getActiveProjectPath } from '../../../../../electron/database-lifecycle'
import { capturePiProjectContext } from '../../../../../electron/pi/project-context'
import { createListFilesTool } from '../../../../../electron/pi/tools/list-files.tool'
import { createManageDraftsTool } from '../../../../../electron/pi/tools/manage-drafts.tool'
import { projectAccess } from '../../../../../electron/services/project-access'

let projectRoot = ''

beforeEach(() => {
  projectRoot = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'vela-pi-project-context-')))
  fs.writeFileSync(path.join(projectRoot, 'note.txt'), 'session-scoped note', 'utf8')
  projectAccess.invalidateCurrentSession()
})

afterEach(() => {
  closeProjectDatabase()
  projectAccess.invalidateCurrentSession()
  fs.rmSync(projectRoot, { recursive: true, force: true })
})

describe('Pi frozen project context', () => {
  it('captures an immutable copy of the trusted project session and clears it on invalidation', () => {
    expect(capturePiProjectContext()).toBeNull()

    projectAccess.beginSession({ kind: 'manifest', projectId: 'project-1', rootPath: projectRoot })

    const context = capturePiProjectContext()
    expect(context).toEqual({ projectId: 'project-1', rootPath: projectRoot })
    expect(Object.isFrozen(context)).toBe(true)

    projectAccess.invalidateCurrentSession()
    expect(capturePiProjectContext()).toBeNull()
  })

  it('does not let path-using tools fall back to the raw database project path without a trusted session', async () => {
    initProjectDatabase(projectRoot)
    expect(getActiveProjectPath()).toBe(projectRoot)

    const tool = createListFilesTool('zh-CN')
    await expect(tool.execute('call-1', {})).rejects.toThrow('未打开小说项目')

    projectAccess.beginSession({ kind: 'manifest', projectId: 'project-1', rootPath: projectRoot })
    const listed = await tool.execute('call-2', {})
    const text = listed.content[0]
    expect(text.type).toBe('text')
    if (text.type === 'text') expect(text.text).toContain('note.txt')

    projectAccess.invalidateCurrentSession()
    await expect(tool.execute('call-3', {})).rejects.toThrow('未打开小说项目')
  })

  it('still requires an open project database inside a trusted session for data tools', async () => {
    projectAccess.beginSession({ kind: 'manifest', projectId: 'project-1', rootPath: projectRoot })
    const tool = createManageDraftsTool('zh-CN', () => {}, { readOnly: true })

    await expect(tool.execute('call-1', { action: 'read', chapter_number: 1 }))
      .rejects.toThrow('项目数据库未初始化')
  })
})
