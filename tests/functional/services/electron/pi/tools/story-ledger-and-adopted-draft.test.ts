import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { closeProjectDatabase, initProjectDatabase } from '../../../../../../electron/database'
import { projectAccess } from '../../../../../../electron/services/project-access'
import { DraftRepository } from '../../../../../../electron/repositories/draft-repository'
import { StoryLedgerRepository } from '../../../../../../electron/repositories/story-ledger-repository'
import { createManageKnowledgeBaseTool } from '../../../../../../electron/pi/tools/manage-knowledge-base.tool.ts'
import { createManageDraftsTool } from '../../../../../../electron/pi/tools/manage-drafts.tool.ts'
import { createManageReviewReportsTool } from '../../../../../../electron/pi/tools/manage-review-reports.tool.ts'
import { ReviewRepository } from '../../../../../../electron/repositories/review-repository'
import type { DraftStatus } from '../../../../../../src/shared/draft-status'

let projectRoot = ''

function textOf(result: { content: Array<{ type: string; text?: string }> }): string {
  const first = result.content[0]
  if (!first || first.type !== 'text' || typeof first.text !== 'string') {
    throw new Error('expected text content')
  }
  return first.text
}

beforeEach(() => {
  projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'vela-ledger-'))
  initProjectDatabase(projectRoot)
  projectAccess.beginSession({ kind: 'manifest', projectId: 'test-project', rootPath: projectRoot })
})

afterEach(() => {
  closeProjectDatabase()
  projectAccess.invalidateCurrentSession()
  fs.rmSync(projectRoot, { recursive: true, force: true })
})

describe('设定登记、章节摘要与当前采用版', () => {
  it('appends ledger history, writes a chapter summary, and reads the adopted draft', async () => {
    const firstId = DraftRepository.create({
      chapterNumber: 1,
      source: 'write',
      content: '奔腾 III 主频按 733MHz 写。',
      wordCount: 16,
    })
    const secondId = DraftRepository.create({
      chapterNumber: 1,
      source: 'rewrite',
      content: '奔腾 III 主频仍按 733MHz 写，并补上过载蓝光。',
      wordCount: 28,
    })
    DraftRepository.markRecommended(firstId)

    const kb = createManageKnowledgeBaseTool('zh-CN')
    await kb.execute('l1', {
      action: 'append_ledger',
      category: 'hardware',
      entry_key: 'pentium3_clock',
      title: '奔腾III主频',
      value: '733MHz',
      chapter_number: 1,
      draft_id: firstId,
      evidence: '奔腾 III 主频按 733MHz 写',
    })
    await kb.execute('l2', {
      action: 'append_ledger',
      category: 'hardware',
      entry_key: 'pentium3_clock',
      title: '奔腾III主频',
      value: '733MHz',
      chapter_number: 1,
      draft_id: secondId,
      note: '第1章修订后复核，主频未改。',
    })
    const ledger = await kb.execute('l3', { action: 'read_ledger', entry_key: 'pentium3_clock' })
    expect(textOf(ledger)).toContain('当前值：733MHz')
    expect(StoryLedgerRepository.listHistory('pentium3_clock')).toHaveLength(2)

    await kb.execute('s1', {
      action: 'write_summary',
      chapter_number: 1,
      draft_id: firstId,
      summary: '顾晨调试手机并确认本机硬件上限。他决定先按 733MHz 推进，不提前暴露跨代算力。',
    })
    const summaries = await kb.execute('s2', { action: 'list_summaries' })
    expect(textOf(summaries)).toContain('第 1 章')
    expect(textOf(summaries)).toContain('733MHz')

    const drafts = createManageDraftsTool('zh-CN', async () => ({ ok: true as const, summary: 'ok' }), { readOnly: true })
    const read = await drafts.execute('d1', { action: 'read', chapter_number: 1 })
    expect(textOf(read)).toContain('Draft v1')
    expect(textOf(read)).toContain('当前采用')
    expect(DraftRepository.getAdoptedByChapter(1)?.id).toBe(firstId)
  })

  it('marks an old review as stale against the adopted draft', async () => {
    const v1 = DraftRepository.create({
      chapterNumber: 2,
      source: 'write',
      content: '高远问起那部手机。',
      wordCount: 10,
    })
    const draft = DraftRepository.getFull(v1)!
    ReviewRepository.create({
      baseDraftId: v1,
      content: JSON.stringify({
        summary: '动机不足。',
        items: [{ category: '人物动机', severity: 'warning', description: '询问缺少铺垫。', quote: '高远问起那部手机' }],
      }),
      expectedSource: {
        id: draft.id,
        chapterNumber: draft.chapterNumber,
        version: draft.version,
        status: draft.status as DraftStatus,
        content: draft.content,
      },
    })
    DraftRepository.create({
      chapterNumber: 2,
      source: 'rewrite',
      content: '高远先看见稳压底座，再问起那部手机。',
      wordCount: 20,
    })

    const tool = createManageReviewReportsTool('zh-CN', async () => {})
    const listed = await tool.execute('r1', { action: 'list', chapter_number: 2 })
    expect(textOf(listed)).toContain('相对采用版已过期')
    const open = await tool.execute('r2', { action: 'list_open', chapter_number: 2 })
    expect(textOf(open)).toContain('报告基于 v1')
    expect(textOf(open)).toContain('当前采用 v2')
  })
})
