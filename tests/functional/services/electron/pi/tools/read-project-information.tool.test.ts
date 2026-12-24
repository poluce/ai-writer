import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { closeProjectDatabase, initProjectDatabase } from '../../../../../../electron/database'
import { ProjectCoreRepository } from '../../../../../../electron/repositories/project-core-repository'
import {
  PROJECT_INFORMATION_RESOURCE,
  UpdateLedgerRepository,
} from '../../../../../../electron/repositories/update-ledger-repository'
import { createReadProjectInformationTool } from '../../../../../../electron/pi/tools/read-project-information.tool'
import { toolResultText } from '../../../../../../electron/pi/source-freshness'

let projectRoot = ''

beforeEach(() => {
  projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'vela-project-information-'))
  initProjectDatabase(projectRoot)
  ProjectCoreRepository.init('潮门')
  ProjectCoreRepository.update({
    genre: '悬疑',
    coreOutline: '顾舟必须揭开潮门真相。',
    writingStyle: '短句。',
    globalGuidance: '每章留一个可回收的钩子。',
    premise: '潮门必须在天亮前关上。',
    worldbuilding: '潮门连着两座城。',
    synopsis: '顾舟先查潮汐，再关潮门。',
  })
})

afterEach(() => {
  closeProjectDatabase()
  fs.rmSync(projectRoot, { recursive: true, force: true })
})

describe('read_project_information', () => {
  it('returns the full project facts and current revision by default', async () => {
    const tool = createReadProjectInformationTool('zh-CN')
    const result = await tool.execute('read-1', {} as never)
    const text = toolResultText(result)
    expect(text).toContain('项目名称: 潮门')
    expect(text).toContain('核心大纲: 顾舟必须揭开潮门真相。')
    expect(text).toContain('写作要求: 每章留一个可回收的钩子。')
    expect(text).toContain('故事前提: 潮门必须在天亮前关上。')
    expect(text).toContain('故事架构世界观: 潮门连着两座城。')
    expect(text).toContain('故事大纲: 顾舟先查潮汐，再关潮门。')
    expect(text).toContain('修订号:')
    expect((result as { details?: { revision?: number; mode?: string } }).details?.mode).toBe('full')
  })

  it('initializes revision 1 and a snapshot on the first read of an old project ledger', async () => {
    const revision = UpdateLedgerRepository.getRevision(PROJECT_INFORMATION_RESOURCE).revision
    expect(revision).toBeGreaterThanOrEqual(1)
    expect(UpdateLedgerRepository.getProjectInformationSnapshot(revision)).not.toBeNull()
  })

  it('returns a field diff when since_revision still has a stored snapshot', async () => {
    const tool = createReadProjectInformationTool('zh-CN')
    const first = await tool.execute('read-1', {} as never)
    const since = (first as { details?: { revision?: number } }).details?.revision ?? 1
    ProjectCoreRepository.update({ coreOutline: '新大纲' })
    const diff = await tool.execute('read-2', { since_revision: since } as never)
    const text = toolResultText(diff)
    expect(text).toContain('核心大纲')
    expect(text).toContain('新大纲')
    expect(text).toContain('当前修订号')
  })

  it('says there is no update when since_revision is already current', async () => {
    const tool = createReadProjectInformationTool('zh-CN')
    const first = await tool.execute('read-1', {} as never)
    const since = (first as { details?: { revision?: number } }).details?.revision ?? 1
    const again = await tool.execute('read-2', { since_revision: since } as never)
    expect(toolResultText(again)).toContain('无更新')
  })

  it('falls back to the full text when the requested snapshot is missing', async () => {
    const tool = createReadProjectInformationTool('zh-CN')
    const result = await tool.execute('read-missing', { since_revision: 99 } as never)
    const text = toolResultText(result)
    expect(text).toContain('找不到修订 99')
    expect(text).toContain('项目名称: 潮门')
    expect((result as { details?: { mode?: string } }).details?.mode).toBe('fallback')
  })
})
