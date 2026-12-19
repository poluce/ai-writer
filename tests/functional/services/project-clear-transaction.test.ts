import { createHash } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import {
  closeProjectDatabase,
  getProjectDb,
  initProjectDatabase,
} from '../../../electron/database'
import { BlueprintRepository } from '../../../electron/repositories/blueprint-repository'
import { CharacterRepository } from '../../../electron/repositories/character-repository'
import { DraftRepository } from '../../../electron/repositories/draft-repository'
import { FinalizationRepository } from '../../../electron/repositories/finalization-repository'
import { PostProcessRepository } from '../../../electron/repositories/post-process-repository'
import { ProjectClearRepository } from '../../../electron/repositories/project-clear-repository'
import { ProjectCoreRepository } from '../../../electron/repositories/project-core-repository'
import { RecoveryCandidateRepository } from '../../../electron/repositories/recovery-candidate-repository'
import { RevisionRepository } from '../../../electron/repositories/revision-repository'
import { SummaryRepository } from '../../../electron/repositories/summary-repository'

const blueprint = {
  chapterNumber: 1,
  title: '雾中列车',
  role: '发展',
  purpose: '建立追踪悬念',
  keyEvents: '林岚发现列车没有司机',
  characters: ['林岚'],
  suspenseHook: '隧道尽头出现第二辆列车',
  userGuidance: '保持封闭空间压迫感',
  notes: '',
  notesUpdatedAt: '',
}

const recoverySource = {
  chapterNumber: blueprint.chapterNumber,
  title: blueprint.title,
  role: blueprint.role,
  purpose: blueprint.purpose,
  keyEvents: blueprint.keyEvents,
  characters: blueprint.characters,
  suspenseHook: blueprint.suspenseHook,
  userGuidance: blueprint.userGuidance,
}

let projectRoot = ''

function listFilesRecursively(root: string): string[] {
  if (!fs.existsSync(root)) return []
  const collected: string[] = []
  for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
    const fullPath = path.join(root, entry.name)
    if (entry.isDirectory()) collected.push(...listFilesRecursively(fullPath))
    else collected.push(fullPath)
  }
  return collected
}

function countRows(tables: readonly string[]): Record<string, number> {
  const db = getProjectDb()
  if (!db) throw new Error('Expected the test project database to be open')
  return Object.fromEntries(tables.map(table => [
    table,
    (db.prepare(`SELECT COUNT(*) AS count FROM ${table}`).get() as { count: number }).count,
  ]))
}

function seedProjectFacts(options: { finalizeSecondChapter?: boolean } = {}) {
  ProjectCoreRepository.init('雾中列车计划', 'zh-CN')
  ProjectCoreRepository.update({
    projectName: '雾中列车计划',
    genre: '悬疑',
    totalChapters: 40,
    writingLanguage: 'zh-CN',
    writingStyle: '旧文风',
    premise: '旧故事前提',
    worldbuilding: '旧世界观',
    synopsis: '旧故事梗概',
    goldenFinger: '旧金手指',
    globalGuidance: '旧指导',
  })
  BlueprintRepository.upsert(blueprint)
  CharacterRepository.upsert({
    name: '林岚',
    role: 'protagonist',
    gender: '女',
    age: '二十五岁',
    appearance: '黑色风衣',
    personality: '冷静',
    background: '旧城区调查员',
    abilities: '线索分析',
    motivation: '找回失踪同伴',
    relationships: '',
    arc: '学会信任同伴',
    notes: '',
  })

  const draftId = DraftRepository.create({
    chapterNumber: 1,
    source: 'write',
    content: '第一章旧正文',
    wordCount: 6,
  })
  const revision = RevisionRepository.create({
    baseDraftId: draftId,
    revisionType: 'refine',
    content: '修订候选正文',
    wordCount: 6,
    expectedSource: {
      id: draftId,
      chapterNumber: 1,
      version: 1,
      status: 'draft',
      content: '第一章旧正文',
    },
  })
  RecoveryCandidateRepository.record({
    runId: 'run-functional-clear',
    stepId: 'generate-draft',
    projectId: 'project-functional-clear',
    chapterNumber: 1,
    chapterTitle: blueprint.title,
    source: recoverySource,
    sourceDraft: { id: draftId, version: 1 },
    visibleText: '未完成的候选正文',
    failureCode: 'PROVIDER_REQUEST_FAILED',
    failureReason: 'connection reset',
  })
  PostProcessRepository.createRun({
    triggerSourceType: 'chapter_finalize',
    triggerSourceId: '1',
    sourceLabel: '第1章定稿',
    steps: [{ key: 'kb_import', label: '导入知识库', critical: true }],
  })
  SummaryRepository.saveSnapshot(1, '林岚：正在追踪')

  if (options.finalizeSecondChapter) {
    const secondDraftContent = '第二章旧正文'
    const secondDraftId = DraftRepository.create({
      chapterNumber: 2,
      source: 'write',
      content: secondDraftContent,
      wordCount: 6,
    })
    FinalizationRepository.commit({
      finalizationId: 'finalization-clear-2',
      draftId: secondDraftId,
      chapterNumber: 2,
      chapterTitle: '终点站',
      content: secondDraftContent,
      contentHash: createHash('sha256').update(secondDraftContent, 'utf8').digest('hex'),
      contentRevision: 1,
      targetFileName: '第2章 终点站.txt',
    })
    fs.writeFileSync(
      path.join(projectRoot, '第2章 终点站.txt'),
      '第2章 终点站\n\n第二章旧正文',
      'utf8',
    )
  }

  return { draftId, revisionId: revision.id }
}

beforeEach(() => {
  projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'vela-functional-project-clear-'))
  initProjectDatabase(projectRoot)
})

afterEach(() => {
  closeProjectDatabase()
  fs.rmSync(projectRoot, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 })
  projectRoot = ''
})

describe('project clear repository transaction boundary', () => {
  it('clears generated facts and generated manuscript projections while preserving unrelated project facts', () => {
    const { draftId } = seedProjectFacts({ finalizeSecondChapter: true })
    fs.writeFileSync(path.join(projectRoot, '设定参考.txt'), '作者保留资料', 'utf8')

    const result = ProjectClearRepository.clearGeneratedData({ generatedText: true })

    expect(result).toEqual({ cleared: ['generatedText'], physicalFilesDeleted: 1 })
    expect(DraftRepository.listAll()).toEqual([])
    expect(RevisionRepository.listByDraft(draftId)).toEqual([])
    expect(RecoveryCandidateRepository.listPending()).toEqual([])
    expect(PostProcessRepository.listRuns()).toEqual([])
    expect(SummaryRepository.getLatestSnapshot()).toBeNull()
    expect(FinalizationRepository.get('finalization-clear-2')).toBeNull()

    expect(BlueprintRepository.getByChapter(1)).toMatchObject({
      chapterNumber: 1,
      title: blueprint.title,
      keyEvents: blueprint.keyEvents,
    })
    expect(CharacterRepository.getByName('林岚')).toMatchObject({
      name: '林岚',
      role: 'protagonist',
    })
    expect(ProjectCoreRepository.get()).toMatchObject({
      projectName: '雾中列车计划',
      genre: '悬疑',
      totalChapters: 40,
      writingLanguage: 'zh-CN',
      writingStyle: '旧文风',
      premise: '旧故事前提',
      worldbuilding: '旧世界观',
      synopsis: '旧故事梗概',
      goldenFinger: '旧金手指',
      globalGuidance: '旧指导',
    })

    expect(fs.existsSync(path.join(projectRoot, '第2章 终点站.txt'))).toBe(false)
    expect(fs.readFileSync(path.join(projectRoot, '设定参考.txt'), 'utf8')).toBe('作者保留资料')
    // The cleared projection is moved aside for rollback safety and only removed after the commit succeeds.
    expect(listFilesRecursively(path.join(projectRoot, '.vela', 'trash'))).toEqual([])
  })

  it('rolls back every database change and restores moved chapter files when a later delete fails', () => {
    const { draftId } = seedProjectFacts()
    const generatedFile = path.join(projectRoot, '第1章 回滚.txt')
    fs.writeFileSync(generatedFile, '第1章 回滚\n\n需要恢复的正文', 'utf8')
    fs.writeFileSync(path.join(projectRoot, '参考小说.txt'), '参考小说', 'utf8')
    const trackedTables = [
      'contents',
      'drafts',
      'revisions',
      'recovery_candidates',
      'post_process_runs',
      'post_process_steps',
      'summary_snapshots',
      'blueprints',
      'characters',
    ] as const
    const countsBefore = countRows(trackedTables)
    const db = getProjectDb()!
    db.exec(`
      CREATE TRIGGER fail_functional_clear_contents
      BEFORE DELETE ON contents
      BEGIN
        SELECT RAISE(ABORT, 'functional clear failure');
      END;
    `)

    expect(() => ProjectClearRepository.clearGeneratedData({
      generatedText: true,
      blueprints: true,
      creativeFields: true,
    })).toThrow('functional clear failure')

    expect(countRows(trackedTables)).toEqual(countsBefore)
    expect(DraftRepository.getFull(draftId)).toMatchObject({
      status: 'draft',
      content: '第一章旧正文',
    })
    expect(RevisionRepository.getPending(draftId)).toHaveLength(1)
    expect(RecoveryCandidateRepository.listPending()).toHaveLength(1)
    expect(PostProcessRepository.listRuns()).toHaveLength(1)
    expect(SummaryRepository.getLatestSnapshot()).not.toBeNull()
    expect(BlueprintRepository.getByChapter(1)).toMatchObject({ title: blueprint.title })
    expect(CharacterRepository.getByName('林岚')).not.toBeNull()
    expect(ProjectCoreRepository.get()).toMatchObject({
      projectName: '雾中列车计划',
      genre: '悬疑',
      totalChapters: 40,
      writingStyle: '旧文风',
      premise: '旧故事前提',
      worldbuilding: '旧世界观',
      synopsis: '旧故事梗概',
      goldenFinger: '旧金手指',
      globalGuidance: '旧指导',
    })

    expect(fs.readFileSync(generatedFile, 'utf8')).toBe('第1章 回滚\n\n需要恢复的正文')
    expect(fs.readFileSync(path.join(projectRoot, '参考小说.txt'), 'utf8')).toBe('参考小说')
    expect(listFilesRecursively(path.join(projectRoot, '.vela', 'trash'))).toEqual([])
  })
})
