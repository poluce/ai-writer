import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { closeProjectDatabase, initProjectDatabase } from '../../../../../electron/database'
import { ProjectCoreRepository } from '../../../../../electron/repositories/project-core-repository'
import { UpdateLedgerRepository } from '../../../../../electron/repositories/update-ledger-repository'
import { projectAccess } from '../../../../../electron/services/project-access'
import { buildExecutionTools, projectExecutionEnv } from '../../../../../electron/pi/execution-tools'
import { publishProjectInformationProjection } from '../../../../../electron/services/project-information-projection-publisher'
import { projectInformationProjectionFileName } from '../../../../../src/shared/project-information-projection'
import type { AnyAgentTool } from '../../../../../electron/pi/tool-types'

let projectRoot = ''

function findTool(tools: readonly AnyAgentTool[], name: string): AnyAgentTool {
  const tool = tools.find(candidate => candidate.name === name)
  if (!tool) throw new Error(`Missing tool: ${name}`)
  return tool
}

beforeEach(() => {
  projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'vela-exec-watch-'))
  initProjectDatabase(projectRoot)
  ProjectCoreRepository.init('潮门')
  UpdateLedgerRepository.ensureInitialized()
  projectAccess.beginSession({ kind: 'manifest', projectId: 'exec-watch', rootPath: projectRoot })
})

afterEach(() => {
  closeProjectDatabase()
  projectAccess.invalidateCurrentSession()
  fs.rmSync(projectRoot, { recursive: true, force: true })
})

describe('助手命令执行后的监听文件修订', () => {
  it('records a watched file revision only when bash changes that file between the before and after fingerprints', async () => {
    const notes = path.join(projectRoot, 'notes.md')
    fs.writeFileSync(notes, '旧笔记', 'utf8')
    UpdateLedgerRepository.saveWatchSettings({
      projectInformation: true,
      architecture: false,
      blueprint: false,
      characters: false,
      narrativeThreads: false,
      interfaceState: true,
      files: ['notes.md'],
    })

    const tools = buildExecutionTools(projectExecutionEnv(projectRoot))
    const bash = findTool(tools, 'bash')
    const before = UpdateLedgerRepository.getRevision('file:notes.md').revision

    await bash.execute('bash-unchanged', { command: 'node -e "process.stdout.write(\'ok\')"' } as never)
    expect(UpdateLedgerRepository.getRevision('file:notes.md').revision).toBe(before)

    await bash.execute('bash-changed', {
      command: 'node -e "require(\'fs\').writeFileSync(\'notes.md\', \'新笔记\')"',
    } as never)
    expect(fs.readFileSync(notes, 'utf8')).toBe('新笔记')
    expect(UpdateLedgerRepository.getRevision('file:notes.md').revision).toBeGreaterThan(before)
  })

  it('restores the project-information projection and reports a concrete reason when bash rewrites it', async () => {
    expect(publishProjectInformationProjection(projectRoot)).toBe(true)
    const projection = path.join(projectRoot, projectInformationProjectionFileName('zh-CN'))
    const original = fs.readFileSync(projection, 'utf8')
    const bash = findTool(buildExecutionTools(projectExecutionEnv(projectRoot)), 'bash')

    await expect(bash.execute('bash-projection', {
      command: 'node -e "require(\'fs\').writeFileSync(\'项目信息.md\', \'试图改写投影\')"',
    } as never)).rejects.toThrow(/只读投影/)
    expect(fs.readFileSync(projection, 'utf8')).toBe(original)
  })
})
