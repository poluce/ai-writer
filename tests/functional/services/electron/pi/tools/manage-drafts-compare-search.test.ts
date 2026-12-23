import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { closeProjectDatabase, initProjectDatabase } from '../../../../../../electron/database'
import { projectAccess } from '../../../../../../electron/services/project-access'
import { DraftRepository } from '../../../../../../electron/repositories/draft-repository'
import { createManageDraftsTool } from '../../../../../../electron/pi/tools/manage-drafts.tool.ts'

let projectRoot = ''

function textOf(result: { content: Array<{ type: string; text?: string }> }): string {
  const first = result.content[0]
  if (!first || first.type !== 'text' || typeof first.text !== 'string') {
    throw new Error('expected text content')
  }
  return first.text
}

beforeEach(() => {
  projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'vela-draft-compare-'))
  initProjectDatabase(projectRoot)
  projectAccess.beginSession({ kind: 'manifest', projectId: 'test-project', rootPath: projectRoot })
})

afterEach(() => {
  closeProjectDatabase()
  projectAccess.invalidateCurrentSession()
  fs.rmSync(projectRoot, { recursive: true, force: true })
})

describe('manage_drafts 版本对比与跨章检索', () => {
  it('lists change summaries, compares two versions, and finds a phrase across chapters', async () => {
    DraftRepository.create({
      chapterNumber: 1,
      source: 'write',
      content: '顾晨在灯下调试手机。\n\n窗外雷声渐近。',
      wordCount: 20,
      changeSummary: '首版开篇',
    })
    DraftRepository.create({
      chapterNumber: 1,
      source: 'rewrite',
      content: '顾晨在灯下调试手机。\n\n电源指示灯泛起过载蓝光。',
      wordCount: 24,
      changeSummary: '补上章末蓝光',
    })
    DraftRepository.create({
      chapterNumber: 2,
      source: 'write',
      content: '高远在宿舍问起那部手机。',
      wordCount: 14,
      changeSummary: '第二章初稿',
    })

    const tool = createManageDraftsTool('zh-CN', async () => ({ ok: true as const, summary: 'ok' }))

    const versions = await tool.execute('c1', { action: 'list_versions', chapter_number: 1 })
    expect(textOf(versions)).toContain('补上章末蓝光')
    expect(textOf(versions)).toContain('当前推荐')

    const compared = await tool.execute('c2', {
      action: 'compare',
      chapter_number: 1,
      base_version: 1,
      target_version: 2,
    })
    expect(textOf(compared)).toContain('v1 → v2')
    expect(textOf(compared)).toContain('过载蓝光')
    expect(compared.details).toMatchObject({ addedCount: 1, removedCount: 1 })

    const searched = await tool.execute('c3', { action: 'search', query: '手机' })
    expect(textOf(searched)).toContain('第 1 章')
    expect(textOf(searched)).toContain('第 2 章')
    expect((searched.details as { total: number }).total).toBe(2)
  })
})
