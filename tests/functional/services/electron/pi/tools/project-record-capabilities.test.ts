import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { closeProjectDatabase, initProjectDatabase } from '../../../../../../electron/database'
import { projectAccess } from '../../../../../../electron/services/project-access'
import { DraftRepository } from '../../../../../../electron/repositories/draft-repository'
import { BlueprintRepository } from '../../../../../../electron/repositories/blueprint-repository'
import { StoryLedgerRepository } from '../../../../../../electron/repositories/story-ledger-repository'
import { CharacterRepository } from '../../../../../../electron/repositories/character-repository'
import { NarrativeThreadRepository } from '../../../../../../electron/repositories/narrative-thread-repository'
import { createManageKnowledgeBaseTool } from '../../../../../../electron/pi/tools/manage-knowledge-base.tool.ts'
import { createManageDraftsTool } from '../../../../../../electron/pi/tools/manage-drafts.tool.ts'
import { createManageCharactersTool } from '../../../../../../electron/pi/tools/manage-characters.tool.ts'
import { createReadNarrativeThreadsTool } from '../../../../../../electron/pi/tools/read-narrative-threads.tool.ts'
import { withCompleteToolResults } from '../../../../../../electron/pi/tool-builder'
import { createReadProjectStateTool } from '../../../../../../electron/pi/tools/read-project-state.tool.ts'

let projectRoot = ''

function textOf(result: { content: Array<{ type: string; text?: string }> }): string {
  const first = result.content[0]
  if (!first || first.type !== 'text' || typeof first.text !== 'string') {
    throw new Error('expected text content')
  }
  return first.text
}

beforeEach(() => {
  projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'vela-record-caps-'))
  initProjectDatabase(projectRoot)
  projectAccess.beginSession({ kind: 'manifest', projectId: 'test-project', rootPath: projectRoot })
})

afterEach(() => {
  closeProjectDatabase()
  projectAccess.invalidateCurrentSession()
  fs.rmSync(projectRoot, { recursive: true, force: true })
})

describe('项目记录工具的核对、检索、提醒、导出与完整回执', () => {
  it('checks ledger values against drafts and reports pending mismatches', async () => {
    DraftRepository.create({
      chapterNumber: 3,
      source: 'write',
      content: '样机推理速度只有 30 tokens/s。',
      wordCount: 18,
    })
    StoryLedgerRepository.append({
      category: 'hardware',
      entryKey: 'infer_speed',
      title: '推理速度',
      value: '200 tokens/s',
      chapterNumber: 3,
    })
    const tool = createManageKnowledgeBaseTool('zh-CN')
    const result = await tool.execute('c1', { action: 'check_ledger' })
    expect(textOf(result)).toContain('待确认')
    expect(textOf(result)).toContain('infer_speed')
  })

  it('returns a complete empty-search message that says what was searched and how to search next', async () => {
    DraftRepository.create({
      chapterNumber: 1,
      source: 'write',
      content: '灯下没有那味松香。',
      wordCount: 10,
    })
    const tool = createManageDraftsTool('zh-CN', async () => ({ ok: true as const, summary: 'ok' }), { readOnly: true })
    const result = await tool.execute('c2', { action: 'search', query: '不存在的词xyz' })
    expect(textOf(result)).toContain('结果为空')
    expect(textOf(result)).toContain('search_scope: "project"')
  })

  it('searches drafts, blueprints, and the ledger together', async () => {
    DraftRepository.create({
      chapterNumber: 2,
      source: 'write',
      content: '高远问起松香的来历。',
      wordCount: 12,
    })
    BlueprintRepository.upsert({
      chapterNumber: 2,
      title: '松香',
      role: '铺垫',
      purpose: '引出气味线索',
      keyEvents: '松香出现在第二章',
      characters: [],
      suspenseHook: '',
      userGuidance: '',
      notes: '',
      notesUpdatedAt: '',
    })
    StoryLedgerRepository.append({
      category: 'other',
      entryKey: 'songxiang',
      title: '松香',
      value: '第二章首次出现',
    })
    const tool = createManageDraftsTool('zh-CN', async () => ({ ok: true as const, summary: 'ok' }), { readOnly: true })
    const result = await tool.execute('c3', { action: 'search', query: '松香', search_scope: 'project' })
    expect(textOf(result)).toContain('[draft]')
    expect(textOf(result)).toContain('[blueprint]')
    expect(textOf(result)).toContain('[ledger]')
  })

  it('marks a thread overdue from draft progress even when no chapter is finalized', async () => {
    DraftRepository.create({
      chapterNumber: 7,
      source: 'write',
      content: '第七章草稿。',
      wordCount: 6,
    })
    NarrativeThreadRepository.createPlan({
      title: '旧约',
      type: '伏笔',
      targetStartChapter: 1,
      targetEndChapter: 3,
      authorIntent: '第三章前回收。',
    })
    const tool = createReadNarrativeThreadsTool('zh-CN')
    const result = await tool.execute('c4', {})
    expect(textOf(result)).toContain('逾期')
  })

  it('renders a knowledge matrix with the earliest known chapter', async () => {
    CharacterRepository.upsert({
      name: '顾晨', role: 'protagonist', gender: '', age: '', appearance: '', personality: '',
      background: '', abilities: '', motivation: '', relationships: '', arc: '', notes: '',
    })
    const tool = createManageCharactersTool('zh-CN', async () => ({ ok: true as const, summary: 'ok' }))
    await tool.execute('k1', {
      action: 'update_knowledge',
      character_name: '顾晨',
      fact_key: 'phone_secret',
      fact_summary: '手机秘密',
      knowledge_state: 'knows',
      chapter_number: 1,
    })
    await tool.execute('k2', {
      action: 'update_knowledge',
      character_name: '顾晨',
      fact_key: 'phone_secret',
      knowledge_state: 'knows',
      chapter_number: 4,
    })
    const result = await tool.execute('k3', { action: 'read_knowledge' })
    expect(textOf(result)).toContain('| 事实 | 顾晨 |')
    expect(textOf(result)).toContain('最早第1章')
  })

  it('exports adopted drafts before finalization and saves a local snapshot', async () => {
    DraftRepository.create({
      chapterNumber: 1,
      source: 'write',
      content: '未定稿也可以导出。',
      wordCount: 9,
    })
    const tool = createManageDraftsTool('zh-CN', async () => ({ ok: true as const, summary: 'ok' }), { readOnly: true })
    const exported = await tool.execute('e1', { action: 'export_book', export_format: 'txt' })
    expect(textOf(exported)).toContain('已导出 1 章')
    const saved = await tool.execute('e2', { action: 'save_snapshot' })
    expect(textOf(saved)).toContain('已保存项目快照')
    const listed = await tool.execute('e3', { action: 'list_snapshots' })
    expect(textOf(listed)).toContain('本地快照')
  })

  it('returns a readable failure message when a wrapped tool call throws', async () => {
    const tool = withCompleteToolResults(createManageKnowledgeBaseTool('zh-CN'), 'zh-CN')
    const result = await tool.execute('f1', { action: 'read_ledger' })
    expect(textOf(result)).toContain('调用失败')
    expect(textOf(result)).toContain('entry_key')
    expect(result.isError).toBe(true)
  })

  it('shows adopted version, summary flag, and open review count in the chapter status table', async () => {
    DraftRepository.create({
      chapterNumber: 1,
      source: 'write',
      content: '第一章。',
      wordCount: 4,
    })
    const tool = createReadProjectStateTool('zh-CN')
    const result = await tool.execute('p1', { sections: ['progress'] })
    expect(textOf(result)).toContain('采用版')
    expect(textOf(result)).toContain('未销项')
  })
})
