import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { closeProjectDatabase, getProjectDb, initProjectDatabase } from '../../../../../electron/database'
import { BlueprintRepository } from '../../../../../electron/repositories/blueprint-repository'
import { CharacterRosterRepository } from '../../../../../electron/repositories/character-roster-repository'
import { ProjectCoreRepository } from '../../../../../electron/repositories/project-core-repository'
import {
  ARCHITECTURE_RESOURCE,
  BLUEPRINT_RESOURCE,
  CHARACTERS_RESOURCE,
  PROJECT_INFORMATION_RESOURCE,
  UpdateLedgerRepository,
} from '../../../../../electron/repositories/update-ledger-repository'
import { publishProjectInformationProjection } from '../../../../../electron/services/project-information-projection-publisher'
import { recordWatchedFileChange } from '../../../../../electron/services/project-file-watch'
import { projectInformationProjectionFileName } from '../../../../../src/shared/project-information-projection'
import { DEFAULT_PROJECT_UPDATE_WATCH_SETTINGS } from '../../../../../src/shared/project-update-watch'

let projectRoot = ''

beforeEach(() => {
  projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'vela-update-ledger-'))
  initProjectDatabase(projectRoot)
  ProjectCoreRepository.init('潮门')
  UpdateLedgerRepository.ensureInitialized()
})

afterEach(() => {
  closeProjectDatabase()
  fs.rmSync(projectRoot, { recursive: true, force: true })
})

describe('update ledger classification', () => {
  it('bumps project information and architecture on their own fields', () => {
    const infoBefore = UpdateLedgerRepository.getRevision(PROJECT_INFORMATION_RESOURCE).revision
    const archBefore = UpdateLedgerRepository.getRevision(ARCHITECTURE_RESOURCE).revision

    ProjectCoreRepository.update({ coreOutline: '新大纲' })
    expect(UpdateLedgerRepository.getRevision(PROJECT_INFORMATION_RESOURCE).revision).toBe(infoBefore + 1)
    expect(UpdateLedgerRepository.getRevision(ARCHITECTURE_RESOURCE).revision).toBe(archBefore)

    ProjectCoreRepository.update({ synopsis: '新情节大纲' })
    expect(UpdateLedgerRepository.getRevision(ARCHITECTURE_RESOURCE).revision).toBe(archBefore + 1)
    expect(UpdateLedgerRepository.getRevision(PROJECT_INFORMATION_RESOURCE).revision).toBe(infoBefore + 2)
  })

  it('bumps project information when writing rules change', () => {
    const infoBefore = UpdateLedgerRepository.getRevision(PROJECT_INFORMATION_RESOURCE).revision
    ProjectCoreRepository.update({ globalGuidance: '每章留一个可回收的钩子。' })
    expect(UpdateLedgerRepository.getRevision(PROJECT_INFORMATION_RESOURCE).revision).toBe(infoBefore + 1)
  })

  it('bumps project information and architecture when committing a synopsis', () => {
    const infoBefore = UpdateLedgerRepository.getRevision(PROJECT_INFORMATION_RESOURCE).revision
    const archBefore = UpdateLedgerRepository.getRevision(ARCHITECTURE_RESOURCE).revision
    const core = ProjectCoreRepository.get()!
    expect(ProjectCoreRepository.commitSynopsis({
      synopsis: '提交后的情节大纲',
      expected: {
        synopsis: core.synopsis,
        premise: core.premise,
        charactersArch: core.charactersArch,
        worldbuilding: core.worldbuilding,
        genre: core.genre,
        totalChapters: core.totalChapters,
        wordsPerChapter: core.wordsPerChapter,
        writingLanguage: core.writingLanguage,
        plotStructure: core.plotStructure,
        narrativePov: core.narrativePov,
        globalGuidance: core.globalGuidance,
      },
    })).toBe(true)
    expect(UpdateLedgerRepository.getRevision(ARCHITECTURE_RESOURCE).revision).toBe(archBefore + 1)
    expect(UpdateLedgerRepository.getRevision(PROJECT_INFORMATION_RESOURCE).revision).toBe(infoBefore + 1)
  })

  it('bumps both project information and architecture when creative fields are reset', () => {
    ProjectCoreRepository.update({ coreOutline: '大纲', synopsis: '情节', premise: '前提' })
    const infoBefore = UpdateLedgerRepository.getRevision(PROJECT_INFORMATION_RESOURCE).revision
    const archBefore = UpdateLedgerRepository.getRevision(ARCHITECTURE_RESOURCE).revision
    ProjectCoreRepository.resetCreativeFields()
    expect(UpdateLedgerRepository.getRevision(PROJECT_INFORMATION_RESOURCE).revision).toBe(infoBefore + 1)
    expect(UpdateLedgerRepository.getRevision(ARCHITECTURE_RESOURCE).revision).toBe(archBefore + 1)
  })

  it('bumps characters without treating a roster commit as an architecture change', () => {
    const charsBefore = UpdateLedgerRepository.getRevision(CHARACTERS_RESOURCE).revision
    const archBefore = UpdateLedgerRepository.getRevision(ARCHITECTURE_RESOURCE).revision
    const snapshot = CharacterRosterRepository.read()
    CharacterRosterRepository.commit({
      operationId: 'roster-1',
      expectedRevision: snapshot.revision,
      schemaVersion: 1,
      entries: [{
        name: '顾舟',
        role: 'protagonist',
        stance: 'aligned' as const,
        gender: '',
        age: '',
        appearance: '',
        personality: '',
        background: '',
        abilities: '',
        motivation: '',
        relationships: [],
        arc: '',
        notes: '',
      }],
    })
    expect(UpdateLedgerRepository.getRevision(CHARACTERS_RESOURCE).revision).toBe(charsBefore + 1)
    expect(UpdateLedgerRepository.getRevision(ARCHITECTURE_RESOURCE).revision).toBe(archBefore)
  })

  it('records every changed chapter number on a blueprint revision', () => {
    BlueprintRepository.upsertMany([
      {
        chapterNumber: 1, title: '一', role: '', purpose: '', keyEvents: '',
        characters: [], suspenseHook: '', userGuidance: '', notes: '', notesUpdatedAt: '',
      },
      {
        chapterNumber: 3, title: '三', role: '', purpose: '', keyEvents: '',
        characters: [], suspenseHook: '', userGuidance: '', notes: '', notesUpdatedAt: '',
      },
    ])
    expect(UpdateLedgerRepository.getRevision(BLUEPRINT_RESOURCE).changedChapters).toEqual([1, 3])
  })

  it('does not notify a conversation of a resource it is not watching', () => {
    UpdateLedgerRepository.saveWatchSettings({
      projectInformation: false,
      architecture: false,
      blueprint: false,
      characters: false,
      narrativeThreads: false,
      interfaceState: true,
      files: [],
    })
    UpdateLedgerRepository.advanceConversationRead('conv-a', PROJECT_INFORMATION_RESOURCE)
    ProjectCoreRepository.update({ synopsis: '只改架构' })
    expect(UpdateLedgerRepository.listPendingNotices('conv-a')).toEqual([])
  })

  it('notifies project information when story architecture text changes', () => {
    UpdateLedgerRepository.saveWatchSettings({
      projectInformation: true,
      architecture: false,
      blueprint: false,
      characters: false,
      narrativeThreads: false,
      interfaceState: true,
      files: [],
    })
    UpdateLedgerRepository.advanceConversationRead('conv-a', PROJECT_INFORMATION_RESOURCE)
    ProjectCoreRepository.update({ synopsis: '只改架构' })
    expect(UpdateLedgerRepository.listPendingNotices('conv-a').some(item => (
      item.resourceKey === PROJECT_INFORMATION_RESOURCE
    ))).toBe(true)
  })

  it('does not notify the conversation that just wrote the watched resource', () => {
    ProjectCoreRepository.update({ coreOutline: '自己刚写的大纲' })
    const revision = UpdateLedgerRepository.getRevision(PROJECT_INFORMATION_RESOURCE).revision
    UpdateLedgerRepository.advanceConversationRead('writer-1', PROJECT_INFORMATION_RESOURCE, revision)
    expect(UpdateLedgerRepository.listPendingNotices('writer-1')).toEqual([])
    expect(UpdateLedgerRepository.listPendingNotices('writer-2').some(item => (
      item.resourceKey === PROJECT_INFORMATION_RESOURCE
    ))).toBe(true)
  })

  it('deletes a conversation cursor so a reused id is treated as a new session', () => {
    UpdateLedgerRepository.advanceConversationRead('conv-clear', PROJECT_INFORMATION_RESOURCE)
    expect(UpdateLedgerRepository.hasReadCurrentProjectInformation('conv-clear')).toBe(true)
    UpdateLedgerRepository.deleteConversationCursor('conv-clear')
    expect(UpdateLedgerRepository.hasReadCurrentProjectInformation('conv-clear')).toBe(false)
  })

  it('rejects .vela paths and the project-information projection in the watch list', () => {
    expect(() => UpdateLedgerRepository.saveWatchSettings({
      projectInformation: true,
      architecture: false,
      blueprint: false,
      characters: false,
      narrativeThreads: false,
      interfaceState: true,
      files: ['.vela/secret.txt'],
    })).toThrow(/不能监听/)
    expect(() => UpdateLedgerRepository.saveWatchSettings({
      projectInformation: true,
      architecture: false,
      blueprint: false,
      characters: false,
      narrativeThreads: false,
      interfaceState: true,
      files: ['项目信息.md'],
    })).toThrow(/不能监听/)
  })

  it('bumps a watched file revision and skips the projection file', () => {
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
    fs.writeFileSync(notes, '新笔记', 'utf8')
    recordWatchedFileChange(notes, { projectRoot })
    expect(UpdateLedgerRepository.getRevision('file:notes.md').revision).toBeGreaterThanOrEqual(1)

    publishProjectInformationProjection(projectRoot)
    const projection = path.join(projectRoot, projectInformationProjectionFileName('zh-CN'))
    expect(fs.existsSync(projection)).toBe(true)
    const before = UpdateLedgerRepository.getRevision(`file:${projectInformationProjectionFileName('zh-CN')}`).revision
    recordWatchedFileChange(projection, { projectRoot })
    expect(UpdateLedgerRepository.getRevision(`file:${projectInformationProjectionFileName('zh-CN')}`).revision).toBe(before)
  })

  it('sends interface state by default and can persist turning it off', () => {
    expect(UpdateLedgerRepository.getWatchSettings()).toMatchObject({
      ...DEFAULT_PROJECT_UPDATE_WATCH_SETTINGS,
    })
    UpdateLedgerRepository.saveWatchSettings({
      ...DEFAULT_PROJECT_UPDATE_WATCH_SETTINGS,
      interfaceState: false,
    })
    expect(UpdateLedgerRepository.getWatchSettings().interfaceState).toBe(false)
  })

  it('treats an older watch-settings table without the interface-state column as still sending UI state', () => {
    const db = getProjectDb()
    if (!db) throw new Error('项目数据库未打开')
    db.exec('DROP TABLE update_watch_settings')
    db.exec(`
      CREATE TABLE update_watch_settings (
        id TEXT PRIMARY KEY CHECK(id = 'main'),
        project_information INTEGER NOT NULL DEFAULT 1 CHECK(project_information IN (0, 1)),
        architecture INTEGER NOT NULL DEFAULT 0 CHECK(architecture IN (0, 1)),
        blueprint INTEGER NOT NULL DEFAULT 0 CHECK(blueprint IN (0, 1)),
        characters INTEGER NOT NULL DEFAULT 0 CHECK(characters IN (0, 1)),
        narrative_threads INTEGER NOT NULL DEFAULT 0 CHECK(narrative_threads IN (0, 1)),
        files_json TEXT NOT NULL DEFAULT '[]'
      )
    `)
    db.prepare(`INSERT INTO update_watch_settings (id, project_information) VALUES ('main', 1)`).run()
    UpdateLedgerRepository.ensureInitialized()
    expect(UpdateLedgerRepository.getWatchSettings().interfaceState).toBe(true)
  })

  it('打开旧项目时把监听列表和修订记录里的 Agents.md 改成规则文档.md', () => {
    const db = getProjectDb()
    if (!db) throw new Error('项目数据库未打开')
    db.prepare(`
      UPDATE update_watch_settings
      SET files_json = ?, agents_watch_seeded = 1
      WHERE id = 'main'
    `).run(JSON.stringify(['Agents.md']))
    db.prepare(`
      INSERT INTO update_resource_revisions (resource_key, revision, changed_chapters, deleted)
      VALUES ('file:Agents.md', 3, '[]', 0)
    `).run()

    UpdateLedgerRepository.ensureInitialized()

    expect(UpdateLedgerRepository.getWatchSettings().files).toEqual(['规则文档.md'])
    expect(UpdateLedgerRepository.getRevision('file:规则文档.md').revision).toBe(3)
  })
})
