import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { closeProjectDatabase, initProjectDatabase } from '../../../../../electron/database'
import { projectAccess } from '../../../../../electron/services/project-access'
import { ProjectCoreRepository } from '../../../../../electron/repositories/project-core-repository'
import { UpdateLedgerRepository } from '../../../../../electron/repositories/update-ledger-repository'
import { publishProjectInformationProjection } from '../../../../../electron/services/project-information-projection-publisher'
import { projectInformationProjectionFileName } from '../../../../../src/shared/project-information-projection'
import { buildExecutionTools, projectExecutionEnv } from '../../../../../electron/pi/execution-tools'

let projectRoot = ''

beforeEach(() => {
  projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'vela-projection-'))
  initProjectDatabase(projectRoot)
  ProjectCoreRepository.init('潮门')
  ProjectCoreRepository.update({ coreOutline: '揭开潮门真相。' })
  projectAccess.beginSession({ kind: 'manifest', projectId: 'test-project', rootPath: projectRoot })
})

afterEach(() => {
  closeProjectDatabase()
  projectAccess.invalidateCurrentSession()
  fs.rmSync(projectRoot, { recursive: true, force: true })
})

describe('project information projection', () => {
  it('writes a read-only root file from the current project core facts', () => {
    expect(publishProjectInformationProjection(projectRoot)).toBe(true)
    const filePath = path.join(projectRoot, projectInformationProjectionFileName('zh-CN'))
    const content = fs.readFileSync(filePath, 'utf8')
    expect(content).not.toContain('只读投影')
    expect(content).toContain('## 当前项目信息')
    expect(content).toContain('项目名称: 潮门')
    expect(content).toContain('揭开潮门真相。')
  })

  it('refuses an execution-environment write to the projection file with a concrete reason', async () => {
    publishProjectInformationProjection(projectRoot)
    const write = buildExecutionTools(projectExecutionEnv(projectRoot)).find(tool => tool.name === 'write')!
    await expect(write.execute('write-1', {
      path: projectInformationProjectionFileName('zh-CN'),
      content: '试图改写投影',
    } as never)).rejects.toThrow(/只读投影/)
  })

  it('does not bump a watched-file revision when the system republishes the projection', () => {
    UpdateLedgerRepository.ensureInitialized()
    publishProjectInformationProjection(projectRoot)
    const fileName = projectInformationProjectionFileName('zh-CN')
    const before = UpdateLedgerRepository.getRevision(`file:${fileName}`).revision
    publishProjectInformationProjection(projectRoot)
    expect(UpdateLedgerRepository.getRevision(`file:${fileName}`).revision).toBe(before)
  })
})
