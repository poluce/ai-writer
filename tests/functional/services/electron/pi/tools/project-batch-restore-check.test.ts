import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { closeProjectDatabase, initProjectDatabase } from '../../../../../../electron/database'
import { projectAccess } from '../../../../../../electron/services/project-access'
import { DraftRepository } from '../../../../../../electron/repositories/draft-repository'
import { BlueprintRepository } from '../../../../../../electron/repositories/blueprint-repository'
import { CharacterRepository } from '../../../../../../electron/repositories/character-repository'
import { ProjectCoreRepository } from '../../../../../../electron/repositories/project-core-repository'
import { createReadProjectStateTool } from '../../../../../../electron/pi/tools/read-project-state.tool.ts'
import { createManageKnowledgeBaseTool } from '../../../../../../electron/pi/tools/manage-knowledge-base.tool.ts'
import { createManageNarrativeThreadsTool } from '../../../../../../electron/pi/tools/manage-narrative-threads.tool.ts'
import { createManageReviewReportsTool } from '../../../../../../electron/pi/tools/manage-review-reports.tool.ts'
import { createManageDraftsTool } from '../../../../../../electron/pi/tools/manage-drafts.tool.ts'
import { NarrativeThreadRepository } from '../../../../../../electron/repositories/narrative-thread-repository'

let projectRoot = ''

function textOf(result: { content: Array<{ type: string; text?: string }> }): string {
  const first = result.content[0]
  if (!first || first.type !== 'text' || typeof first.text !== 'string') {
    throw new Error('expected text content')
  }
  return first.text
}

beforeEach(() => {
  projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'vela-batch-restore-'))
  initProjectDatabase(projectRoot)
  projectAccess.beginSession({ kind: 'manifest', projectId: 'test-project', rootPath: projectRoot })
  ProjectCoreRepository.update({ wordsPerChapter: 3000 })
})

afterEach(() => {
  closeProjectDatabase()
  projectAccess.invalidateCurrentSession()
  fs.rmSync(projectRoot, { recursive: true, force: true })
})

describe('字数偏离、批量候选、全书核对与快照回滚', () => {
  it('lists chapters whose adopted word count is below the per-chapter minimum', async () => {
    DraftRepository.create({
      chapterNumber: 1,
      source: 'write',
      content: '短章。',
      wordCount: 2200,
    })
    DraftRepository.create({
      chapterNumber: 2,
      source: 'write',
      content: '长章。',
      wordCount: 3600,
    })
    const tool = createReadProjectStateTool('zh-CN')
    const result = await tool.execute('w1', { sections: ['word_targets'] })
    expect(textOf(result)).toContain('未达每章最少字数')
    expect(textOf(result)).toContain('第 1 章')
    expect(textOf(result)).toContain('2200')
    expect(textOf(result)).not.toContain('第 2 章')
  })

  it('previews blueprint seed candidates and writes them only after commit', async () => {
    BlueprintRepository.upsert({
      chapterNumber: 3,
      title: '机房',
      role: '铺垫',
      purpose: '交代算力',
      keyEvents: '实验室只有 1 台服务器，埋下手机秘密伏笔。',
      characters: [],
      suspenseHook: '手机秘密尚未揭开',
      userGuidance: '',
      notes: '伏笔：手机秘密',
      notesUpdatedAt: '',
    })
    const kb = createManageKnowledgeBaseTool('zh-CN')
    const preview = await kb.execute('s1', { action: 'seed_records' })
    expect(textOf(preview)).toContain('未落盘')
    expect(textOf(preview)).toContain('1 台')

    const committed = await kb.execute('s2', {
      action: 'commit_seed',
      ledger_entries: [{
        category: 'hardware',
        entry_key: 'lab_servers',
        title: '实验室服务器',
        value: '1 台',
        chapter_number: 3,
      }],
      summaries: [{ chapter_number: 3, summary: '交代实验室只有一台服务器，并埋下手机秘密。' }],
    })
    expect(textOf(committed)).toContain('已写入登记 1 条')

    const threads = createManageNarrativeThreadsTool('zh-CN')
    const threadPreview = await threads.execute('s3', { action: 'seed_plans' })
    expect(textOf(threadPreview)).toContain('未落盘')
    expect(NarrativeThreadRepository.list()).toHaveLength(0)
  })

  it('seeds ledger and summaries from draft text, skips calendar years, and collapses repeated measurements', async () => {
    BlueprintRepository.upsert({
      chapterNumber: 1,
      title: '出航',
      role: '铺垫',
      purpose: '交代燃料',
      keyEvents: '1998年飞船燃料还剩 80%。识别率停在 40%。',
      characters: [],
      suspenseHook: '返航灯忽然熄灭',
      userGuidance: '',
      notes: '',
      notesUpdatedAt: '',
    })
    BlueprintRepository.upsert({
      chapterNumber: 2,
      title: '检修',
      role: '推进',
      purpose: '复查燃料',
      keyEvents: '飞船燃料还剩 80%。识别率停在 40%。',
      characters: [],
      suspenseHook: '返航灯仍未亮起',
      userGuidance: '',
      notes: '',
      notesUpdatedAt: '',
    })
    DraftRepository.create({
      chapterNumber: 1,
      source: 'write',
      content: '出航当夜，飞船燃料还剩 80%，识别率停在 40%。返航灯忽然熄灭。',
      wordCount: 32,
    })
    const kb = createManageKnowledgeBaseTool('zh-CN')
    const preview = await kb.execute('s4', { action: 'seed_records' })
    expect(textOf(preview)).toContain('未落盘')
    expect(textOf(preview)).toContain('80 %')
    expect(textOf(preview)).not.toContain('1998 年')
    expect(textOf(preview)).toContain('出航当夜')
    const ledger = (preview.details as { ledger: Array<{ value: string }> }).ledger
    expect(ledger.filter(item => item.value === '80 %')).toHaveLength(1)

    const threads = createManageNarrativeThreadsTool('zh-CN')
    const threadPreview = await threads.execute('s5', { action: 'seed_plans' })
    expect(textOf(threadPreview)).toContain('未落盘')
    expect(textOf(threadPreview)).toContain('返航灯')
  })

  it('does not treat different objects that share a unit as the same contradiction', async () => {
    DraftRepository.create({
      chapterNumber: 1,
      source: 'write',
      content: '飞船燃料还剩 80%。识别率停在 40%。货舱里只有 16 GB 备用电池，仓库另有 128 GB 录音盘。',
      wordCount: 40,
    })
    DraftRepository.create({
      chapterNumber: 2,
      source: 'write',
      content: '飞船燃料还剩 80%。识别率停在 40%。货舱里只有 16 GB 备用电池，仓库另有 128 GB 录音盘。',
      wordCount: 36,
    })
    const tool = createManageReviewReportsTool('zh-CN', async () => {})
    const result = await tool.execute('b0', { action: 'check_book' })
    expect(textOf(result)).toContain('没有发现待确认矛盾')
    expect(textOf(result)).not.toContain('80 % / 40 %')
    expect(textOf(result)).not.toContain('16 GB / 128 GB')
  })

  it('flags the same nearby object when its measured value changes across chapters', async () => {
    DraftRepository.create({
      chapterNumber: 4,
      source: 'write',
      content: '飞船燃料还剩 80%。',
      wordCount: 10,
    })
    DraftRepository.create({
      chapterNumber: 9,
      source: 'write',
      content: '飞船燃料还剩 35%。',
      wordCount: 10,
    })
    const tool = createManageReviewReportsTool('zh-CN', async () => {})
    const result = await tool.execute('b2', { action: 'check_book' })
    expect(textOf(result)).toContain('待确认')
    expect(textOf(result)).toContain('燃料')
    expect(textOf(result)).toMatch(/80 %|35 %/)
  })

  it('lists pending cross-chapter title and count contradictions', async () => {
    CharacterRepository.upsert({
      name: '林助教', role: 'supporting', gender: '', age: '', appearance: '', personality: '',
      background: '', abilities: '', motivation: '', relationships: '', arc: '', notes: '',
    })
    DraftRepository.create({
      chapterNumber: 12,
      source: 'write',
      content: '林助教还在实验室，屋里只有 1 台服务器。',
      wordCount: 20,
    })
    DraftRepository.create({
      chapterNumber: 20,
      source: 'write',
      content: '林助教忽然成了副教授，机房里摆着 3 台服务器。',
      wordCount: 24,
    })
    const tool = createManageReviewReportsTool('zh-CN', async () => {})
    const result = await tool.execute('b1', { action: 'check_book' })
    expect(textOf(result)).toContain('待确认')
    expect(textOf(result)).toMatch(/1 台|3 台|副教授|助教/)
  })

  it('restores an earlier snapshot as new draft versions and keeps a backup first', async () => {
    DraftRepository.create({
      chapterNumber: 1,
      source: 'write',
      content: '第一版正文。',
      wordCount: 6,
    })
    const tool = createManageDraftsTool('zh-CN', async () => ({ ok: true as const, summary: 'ok' }))
    await tool.execute('r1', { action: 'save_snapshot' })
    const snapshots = await tool.execute('r2', { action: 'list_snapshots' })
    const name = (snapshots.details as { snapshots: string[] }).snapshots[0]
    DraftRepository.create({
      chapterNumber: 1,
      source: 'rewrite',
      content: '改坏了的正文。',
      wordCount: 7,
    })
    const restored = await tool.execute('r3', { action: 'restore_snapshot', snapshot_name: name })
    expect(textOf(restored)).toContain('已从快照')
    expect(textOf(restored)).toContain('恢复前已另存当前快照')
    const adopted = DraftRepository.getAdoptedByChapter(1)
    expect(DraftRepository.getFull(adopted!.id)?.content).toContain('第一版正文')
  })

  it('explains how to restore when the snapshot name is missing', async () => {
    const tool = createManageDraftsTool('zh-CN', async () => ({ ok: true as const, summary: 'ok' }))
    const result = await tool.execute('r4', { action: 'restore_snapshot' })
    expect(textOf(result)).toContain('必须提供 snapshot_name')
    expect(textOf(result)).toContain('list_snapshots')
  })
})
