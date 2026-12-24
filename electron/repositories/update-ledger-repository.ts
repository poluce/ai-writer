/**
 * 项目更新账本：资源修订、项目信息快照、监听设置与会话投递游标。
 *
 * 草稿修订仍走既有 `revisions` 表；这里只记录助手需要感知的项目事实与文件变化。
 */
import { getProjectDb } from '../database'
import {
  allProjectRulesFileNames,
  projectRulesFileName,
} from '../../src/shared/project-agents-file'
import {
  allProjectCompactFileNames,
  projectCompactFileName,
} from '../../src/shared/project-compact-file'
import {
  DEFAULT_PROJECT_UPDATE_WATCH_SETTINGS,
  isExcludedWatchPath,
  normalizeProjectUpdateWatchSettings,
  type ProjectUpdateWatchSettings,
} from '../../src/shared/project-update-watch'
import type { ProjectCoreData } from '../../src/shared/contracts/project-core'
import { resolveWritingLanguage, type WritingLanguage } from '../../src/shared/writing-language'
import { ensureUpdateLedgerSchema } from './update-ledger-schema'

export const PROJECT_INFORMATION_RESOURCE = 'project_information'
export const ARCHITECTURE_RESOURCE = 'architecture'
export const BLUEPRINT_RESOURCE = 'blueprint'
export const CHARACTERS_RESOURCE = 'characters'
export const NARRATIVE_THREADS_RESOURCE = 'narrative_threads'
export const PROJECT_INFORMATION_SNAPSHOT_LIMIT = 20

export const PROJECT_INFORMATION_FIELDS = [
  'projectName',
  'genre',
  'subGenre',
  'targetAudience',
  'totalChapters',
  'wordsPerChapter',
  'plotStructure',
  'narrativePov',
  'writingStyle',
  'coreOutline',
  'worldSetting',
  'goldenFinger',
  'needsGoldenFinger',
  'protagonistProfile',
  'globalGuidance',
  'premise',
  'worldbuilding',
  'synopsis',
] as const

export const ARCHITECTURE_FIELDS = [
  'premise',
  'worldbuilding',
  'synopsis',
] as const

export type ProjectInformationField = typeof PROJECT_INFORMATION_FIELDS[number]
export type ArchitectureField = typeof ARCHITECTURE_FIELDS[number]

export interface ProjectInformationSnapshot {
  projectName: string
  genre: string
  subGenre: string
  targetAudience: string
  totalChapters: number
  wordsPerChapter: number
  plotStructure: string
  narrativePov: string
  writingStyle: string
  coreOutline: string
  worldSetting: string
  goldenFinger: string
  needsGoldenFinger: boolean
  protagonistProfile: string
  globalGuidance: string
  premise: string
  worldbuilding: string
  synopsis: string
}

export interface ResourceRevisionRecord {
  resourceKey: string
  revision: number
  changedChapters: number[]
  deleted: boolean
}

export interface ConversationCursor {
  conversationId: string
  readRevisions: Record<string, number>
  notifiedRevisions: Record<string, number>
}

export interface PendingUpdateNotice {
  resourceKey: string
  revision: number
  previousRevision: number
  changedChapters: number[]
  deleted: boolean
}

type ProjectInformationWriteListener = () => void

let projectInformationWriteListener: ProjectInformationWriteListener | null = null

export function setProjectInformationWriteListener(
  listener: ProjectInformationWriteListener | null,
): void {
  projectInformationWriteListener = listener
}

export function fileResourceKey(relativePath: string): string {
  return `file:${normalizeLedgerRelativePath(relativePath)}`
}

export function normalizeLedgerRelativePath(relativePath: string): string {
  return relativePath.replace(/\\/g, '/').replace(/^\/+/, '').replace(/\/+$/, '')
}

export function snapshotProjectInformation(
  core: ProjectCoreData | ProjectInformationSnapshot | null | undefined,
): ProjectInformationSnapshot {
  return {
    projectName: core?.projectName ?? '',
    genre: core?.genre ?? '',
    subGenre: core?.subGenre ?? '',
    targetAudience: core?.targetAudience ?? '',
    totalChapters: core?.totalChapters ?? 0,
    wordsPerChapter: core?.wordsPerChapter ?? 0,
    plotStructure: core?.plotStructure ?? '',
    narrativePov: core?.narrativePov ?? '',
    writingStyle: core?.writingStyle ?? '',
    coreOutline: core?.coreOutline ?? '',
    worldSetting: core?.worldSetting ?? '',
    goldenFinger: core?.goldenFinger ?? '',
    needsGoldenFinger: core?.needsGoldenFinger !== false,
    protagonistProfile: core?.protagonistProfile ?? '',
    globalGuidance: core?.globalGuidance ?? '',
    premise: core?.premise ?? '',
    worldbuilding: core?.worldbuilding ?? '',
    synopsis: core?.synopsis ?? '',
  }
}

export function classifyProjectCoreWrite(data: Partial<ProjectCoreData>): {
  projectInformation: boolean
  architecture: boolean
} {
  const keys = Object.keys(data)
  return {
    projectInformation: keys.some(key => (PROJECT_INFORMATION_FIELDS as readonly string[]).includes(key)),
    architecture: keys.some(key => (ARCHITECTURE_FIELDS as readonly string[]).includes(key)),
  }
}

export function projectInformationFieldsChanged(
  before: ProjectInformationSnapshot,
  after: ProjectInformationSnapshot,
): boolean {
  return PROJECT_INFORMATION_FIELDS.some(field => before[field] !== after[field])
}

export function architectureFieldsChanged(
  before: Pick<ProjectCoreData, ArchitectureField> | null | undefined,
  after: Pick<ProjectCoreData, ArchitectureField> | null | undefined,
): boolean {
  return ARCHITECTURE_FIELDS.some(field => (before?.[field] ?? '') !== (after?.[field] ?? ''))
}

function requireDb() {
  const db = getProjectDb()
  if (!db) throw new Error('项目数据库未打开')
  ensureUpdateLedgerSchema(db)
  return db
}

function parseJsonObject(value: string): Record<string, number> {
  try {
    const parsed = JSON.parse(value) as unknown
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
    const result: Record<string, number> = {}
    for (const [key, revision] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof revision === 'number' && Number.isFinite(revision)) result[key] = revision
    }
    return result
  } catch {
    return {}
  }
}

function parseChapterList(value: string): number[] {
  try {
    const parsed = JSON.parse(value) as unknown
    if (!Array.isArray(parsed)) return []
    return parsed
      .map(item => Number(item))
      .filter(item => Number.isInteger(item) && item > 0)
  } catch {
    return []
  }
}

function readRevisionRow(resourceKey: string): ResourceRevisionRecord | null {
  const row = requireDb().prepare(`
    SELECT resource_key AS resourceKey, revision, changed_chapters AS changedChapters, deleted
    FROM update_resource_revisions
    WHERE resource_key = ?
  `).get(resourceKey) as {
    resourceKey: string
    revision: number
    changedChapters: string
    deleted: number
  } | undefined
  if (!row) return null
  return {
    resourceKey: row.resourceKey,
    revision: row.revision,
    changedChapters: parseChapterList(row.changedChapters),
    deleted: row.deleted === 1,
  }
}

function writeRevisionRow(
  resourceKey: string,
  revision: number,
  changedChapters: readonly number[],
  deleted: boolean,
): void {
  requireDb().prepare(`
    INSERT INTO update_resource_revisions (
      resource_key, revision, changed_chapters, deleted, updated_at
    ) VALUES (?, ?, ?, ?, datetime('now'))
    ON CONFLICT(resource_key) DO UPDATE SET
      revision = excluded.revision,
      changed_chapters = excluded.changed_chapters,
      deleted = excluded.deleted,
      updated_at = excluded.updated_at
  `).run(resourceKey, revision, JSON.stringify([...changedChapters]), deleted ? 1 : 0)
}

function saveProjectInformationSnapshot(revision: number, snapshot: ProjectInformationSnapshot): void {
  const db = requireDb()
  db.prepare(`
    INSERT INTO project_information_snapshots (revision, fields_json)
    VALUES (?, ?)
    ON CONFLICT(revision) DO UPDATE SET fields_json = excluded.fields_json
  `).run(revision, JSON.stringify(snapshot))
  db.prepare(`
    DELETE FROM project_information_snapshots
    WHERE revision <= ?
  `).run(revision - PROJECT_INFORMATION_SNAPSHOT_LIMIT)
}

export function requestProjectInformationProjectionSync(): void {
  notifyProjectInformationWrite()
}

function notifyProjectInformationWrite(): void {
  try {
    projectInformationWriteListener?.()
  } catch (error) {
    console.warn('[Vela Update Ledger] 项目信息投影同步失败，将在下次打开或更新时重试', error)
  }
}

function currentProjectWritingLanguage(): WritingLanguage {
  try {
    const db = getProjectDb()
    if (!db) return resolveWritingLanguage(undefined)
    const row = db.prepare('SELECT writing_language AS writingLanguage FROM project_core WHERE id = ?')
      .get('main') as { writingLanguage?: string } | undefined
    return resolveWritingLanguage(row?.writingLanguage)
  } catch {
    return resolveWritingLanguage(undefined)
  }
}

function moveRevisionKey(
  revisions: Record<string, number>,
  fromKey: string,
  toKey: string,
): boolean {
  if (!(fromKey in revisions)) return false
  revisions[toKey] = Math.max(revisions[toKey] ?? 0, revisions[fromKey] ?? 0)
  delete revisions[fromKey]
  return true
}

function currentProjectInformationSnapshot(): ProjectInformationSnapshot {
  try {
    const db = getProjectDb()
    if (!db) return snapshotProjectInformation(null)
    const row = db.prepare('SELECT * FROM project_core WHERE id = ?').get('main') as Record<string, unknown> | undefined
    if (!row) return snapshotProjectInformation(null)
    return snapshotProjectInformation({
      projectName: String(row.project_name ?? ''),
      genre: String(row.genre ?? ''),
      subGenre: String(row.sub_genre ?? ''),
      targetAudience: String(row.target_audience ?? ''),
      totalChapters: Number(row.total_chapters ?? 0),
      wordsPerChapter: Number(row.words_per_chapter ?? 0),
      plotStructure: String(row.plot_structure ?? ''),
      narrativePov: String(row.narrative_pov ?? ''),
      writingStyle: String(row.writing_style ?? ''),
      coreOutline: String(row.core_outline ?? ''),
      worldSetting: String(row.world_setting ?? ''),
      goldenFinger: String(row.golden_finger ?? ''),
      needsGoldenFinger: row.needs_golden_finger !== 0,
      protagonistProfile: String(row.protagonist_profile ?? ''),
      globalGuidance: String(row.global_guidance ?? ''),
      premise: String(row.premise ?? ''),
      worldbuilding: String(row.worldbuilding ?? ''),
      synopsis: String(row.synopsis ?? ''),
    })
  } catch {
    return snapshotProjectInformation(null)
  }
}

export class UpdateLedgerRepository {
  static ensureInitialized(): void {
    const db = getProjectDb()
    if (!db) return
    ensureUpdateLedgerSchema(db)
    this.ensureResource(PROJECT_INFORMATION_RESOURCE)
    this.ensureResource(ARCHITECTURE_RESOURCE)
    this.ensureResource(BLUEPRINT_RESOURCE)
    this.ensureResource(CHARACTERS_RESOURCE)
    this.ensureResource(NARRATIVE_THREADS_RESOURCE)
    this.migrateNamedWatchFiles()
    this.seedDefaultAgentsWatch()
  }

  /** 把监听列表和修订键里的旧文件名改成当前写作语言的规则文档、压缩设定。 */
  private static migrateNamedWatchFiles(): void {
    const language = currentProjectWritingLanguage()
    this.renameWatchedFileAliases(allProjectRulesFileNames(), projectRulesFileName(language))
    this.renameWatchedFileAliases(allProjectCompactFileNames(), projectCompactFileName(language))
  }

  private static renameWatchedFileAliases(knownNames: readonly string[], canonicalName: string): void {
    const aliases = knownNames.filter(name => name !== canonicalName)
    if (aliases.length === 0) return
    const db = requireDb()
    const row = db.prepare(`
      SELECT files_json AS filesJson
      FROM update_watch_settings
      WHERE id = 'main'
    `).get() as { filesJson: string } | undefined
    if (row) {
      let files: string[] = []
      try {
        const parsed = JSON.parse(row.filesJson) as unknown
        if (Array.isArray(parsed)) {
          files = parsed.filter((item): item is string => typeof item === 'string')
        }
      } catch {
        files = []
      }
      const next = [...new Set(files.map((item) => {
        const normalized = item.replace(/\\/g, '/')
        return aliases.includes(normalized) ? canonicalName : item
      }))]
      if (next.join('\0') !== files.join('\0')) {
        db.prepare(`
          UPDATE update_watch_settings
          SET files_json = ?
          WHERE id = 'main'
        `).run(JSON.stringify(next))
      }
    }
    for (const alias of aliases) {
      this.renameResourceKey(`file:${alias}`, `file:${canonicalName}`)
    }
  }

  private static renameResourceKey(fromKey: string, toKey: string): void {
    if (fromKey === toKey) return
    const db = requireDb()
    const fromRow = readRevisionRow(fromKey)
    if (!fromRow) {
      this.rewriteCursorResourceKey(fromKey, toKey)
      return
    }
    const toRow = readRevisionRow(toKey)
    if (!toRow) {
      db.prepare(`
        UPDATE update_resource_revisions
        SET resource_key = ?
        WHERE resource_key = ?
      `).run(toKey, fromKey)
    } else {
      if (fromRow.revision > toRow.revision) {
        writeRevisionRow(toKey, fromRow.revision, fromRow.changedChapters, fromRow.deleted)
      }
      db.prepare('DELETE FROM update_resource_revisions WHERE resource_key = ?').run(fromKey)
    }
    this.rewriteCursorResourceKey(fromKey, toKey)
  }

  private static rewriteCursorResourceKey(fromKey: string, toKey: string): void {
    const db = requireDb()
    const rows = db.prepare(`
      SELECT conversation_id AS conversationId,
             read_revisions_json AS readRevisionsJson,
             notified_revisions_json AS notifiedRevisionsJson
      FROM update_conversation_cursors
    `).all() as Array<{
      conversationId: string
      readRevisionsJson: string
      notifiedRevisionsJson: string
    }>
    for (const row of rows) {
      const readRevisions = parseJsonObject(row.readRevisionsJson)
      const notifiedRevisions = parseJsonObject(row.notifiedRevisionsJson)
      const moved = moveRevisionKey(readRevisions, fromKey, toKey)
        || moveRevisionKey(notifiedRevisions, fromKey, toKey)
      if (!moved) continue
      db.prepare(`
        UPDATE update_conversation_cursors
        SET read_revisions_json = ?, notified_revisions_json = ?, updated_at = datetime('now')
        WHERE conversation_id = ?
      `).run(JSON.stringify(readRevisions), JSON.stringify(notifiedRevisions), row.conversationId)
    }
  }

  /** 旧项目首次打开时把规则文档加入默认监听；用户之后可以自行移除。 */
  private static seedDefaultAgentsWatch(): void {
    const db = requireDb()
    const rulesFileName = projectRulesFileName(currentProjectWritingLanguage())
    const row = db.prepare(`
      SELECT files_json AS filesJson, agents_watch_seeded AS seeded
      FROM update_watch_settings
      WHERE id = 'main'
    `).get() as { filesJson: string; seeded: number } | undefined
    if (!row || row.seeded === 1) return
    let files: string[] = []
    try {
      const parsed = JSON.parse(row.filesJson) as unknown
      if (Array.isArray(parsed)) {
        files = parsed.filter((item): item is string => typeof item === 'string')
      }
    } catch {
      files = []
    }
    if (!files.some(item => item.replace(/\\/g, '/') === rulesFileName)) {
      files.push(rulesFileName)
    }
    this.ensureResource(`file:${rulesFileName}`)
    db.prepare(`
      UPDATE update_watch_settings
      SET files_json = ?, agents_watch_seeded = 1
      WHERE id = 'main'
    `).run(JSON.stringify(files))
  }

  static ensureResource(resourceKey: string): ResourceRevisionRecord {
    const existing = readRevisionRow(resourceKey)
    if (existing) return existing
    writeRevisionRow(resourceKey, 1, [], false)
    if (resourceKey === PROJECT_INFORMATION_RESOURCE) {
      saveProjectInformationSnapshot(1, currentProjectInformationSnapshot())
    }
    return {
      resourceKey,
      revision: 1,
      changedChapters: [],
      deleted: false,
    }
  }

  static getRevision(resourceKey: string): ResourceRevisionRecord {
    this.ensureInitialized()
    return this.ensureResource(resourceKey)
  }

  static getProjectInformationSnapshot(revision: number): ProjectInformationSnapshot | null {
    this.ensureInitialized()
    const row = requireDb().prepare(`
      SELECT fields_json AS fieldsJson
      FROM project_information_snapshots
      WHERE revision = ?
    `).get(revision) as { fieldsJson: string } | undefined
    if (!row) return null
    try {
      return snapshotProjectInformation(JSON.parse(row.fieldsJson) as ProjectInformationSnapshot)
    } catch {
      return null
    }
  }

  static recordProjectInformationChange(): ResourceRevisionRecord {
    const bumped = this.bump(PROJECT_INFORMATION_RESOURCE)
    saveProjectInformationSnapshot(bumped.revision, currentProjectInformationSnapshot())
    notifyProjectInformationWrite()
    return bumped
  }

  static recordArchitectureChange(): ResourceRevisionRecord {
    return this.bump(ARCHITECTURE_RESOURCE)
  }

  static recordBlueprintChange(changedChapters: readonly number[]): ResourceRevisionRecord {
    const unique = [...new Set(changedChapters.filter(chapter => Number.isInteger(chapter) && chapter > 0))]
      .sort((left, right) => left - right)
    return this.bump(BLUEPRINT_RESOURCE, { changedChapters: unique })
  }

  static recordCharactersChange(): ResourceRevisionRecord {
    return this.bump(CHARACTERS_RESOURCE)
  }

  static recordNarrativeThreadsChange(): ResourceRevisionRecord {
    return this.bump(NARRATIVE_THREADS_RESOURCE)
  }

  static recordFileChange(
    relativePath: string,
    options: { deleted?: boolean } = {},
  ): ResourceRevisionRecord | null {
    const normalized = normalizeLedgerRelativePath(relativePath)
    if (!normalized || isExcludedWatchPath(normalized)) return null
    const resourceKey = fileResourceKey(normalized)
    this.ensureResource(resourceKey)
    return this.bump(resourceKey, { deleted: options.deleted === true })
  }

  static getWatchSettings(): ProjectUpdateWatchSettings {
    this.ensureInitialized()
    const row = requireDb().prepare(`
      SELECT project_information AS projectInformation,
             architecture, blueprint, characters,
             narrative_threads AS narrativeThreads,
             interface_state AS interfaceState,
             files_json AS filesJson
      FROM update_watch_settings
      WHERE id = 'main'
    `).get() as {
      projectInformation: number
      architecture: number
      blueprint: number
      characters: number
      narrativeThreads: number
      interfaceState: number
      filesJson: string
    } | undefined
    if (!row) return { ...DEFAULT_PROJECT_UPDATE_WATCH_SETTINGS, files: [] }
    let files: string[] = []
    try {
      const parsed = JSON.parse(row.filesJson) as unknown
      if (Array.isArray(parsed)) {
        files = parsed.filter((item): item is string => typeof item === 'string')
      }
    } catch {
      files = []
    }
    return normalizeProjectUpdateWatchSettings({
      projectInformation: row.projectInformation !== 0,
      architecture: row.architecture === 1,
      blueprint: row.blueprint === 1,
      characters: row.characters === 1,
      narrativeThreads: row.narrativeThreads === 1,
      interfaceState: row.interfaceState !== 0,
      files,
    })
  }

  static saveWatchSettings(settings: ProjectUpdateWatchSettings): ProjectUpdateWatchSettings {
    this.ensureInitialized()
    const normalized = normalizeProjectUpdateWatchSettings(settings)
    const files: string[] = []
    for (const file of normalized.files) {
      const relative = normalizeLedgerRelativePath(file)
      if (!relative) {
        throw new Error(`监听路径无效：${file}`)
      }
      if (isExcludedWatchPath(relative)) {
        throw new Error(`不能监听该路径：${relative}。应用目录 .vela 与项目信息只读投影不能加入监听列表。`)
      }
      files.push(relative)
    }
    const saved = { ...normalized, files: [...new Set(files)] }
    requireDb().prepare(`
      INSERT INTO update_watch_settings (
        id, project_information, architecture, blueprint, characters, narrative_threads, interface_state, files_json
      ) VALUES ('main', ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        project_information = excluded.project_information,
        architecture = excluded.architecture,
        blueprint = excluded.blueprint,
        characters = excluded.characters,
        narrative_threads = excluded.narrative_threads,
        interface_state = excluded.interface_state,
        files_json = excluded.files_json
    `).run(
      saved.projectInformation ? 1 : 0,
      saved.architecture ? 1 : 0,
      saved.blueprint ? 1 : 0,
      saved.characters ? 1 : 0,
      saved.narrativeThreads ? 1 : 0,
      saved.interfaceState ? 1 : 0,
      JSON.stringify(saved.files),
    )
    for (const file of saved.files) {
      this.ensureResource(fileResourceKey(file))
    }
    return saved
  }

  static getConversationCursor(conversationId: string): ConversationCursor {
    this.ensureInitialized()
    const row = requireDb().prepare(`
      SELECT conversation_id AS conversationId,
             read_revisions_json AS readRevisionsJson,
             notified_revisions_json AS notifiedRevisionsJson
      FROM update_conversation_cursors
      WHERE conversation_id = ?
    `).get(conversationId) as {
      conversationId: string
      readRevisionsJson: string
      notifiedRevisionsJson: string
    } | undefined
    return {
      conversationId,
      readRevisions: row ? parseJsonObject(row.readRevisionsJson) : {},
      notifiedRevisions: row ? parseJsonObject(row.notifiedRevisionsJson) : {},
    }
  }

  static advanceConversationRead(conversationId: string, resourceKey: string, revision?: number): void {
    if (!conversationId) return
    const current = revision ?? this.getRevision(resourceKey).revision
    this.writeCursor(conversationId, (cursor) => {
      cursor.readRevisions[resourceKey] = Math.max(cursor.readRevisions[resourceKey] ?? 0, current)
      cursor.notifiedRevisions[resourceKey] = Math.max(cursor.notifiedRevisions[resourceKey] ?? 0, current)
    })
  }

  static markConversationNotified(conversationId: string, resourceKey: string, revision: number): void {
    if (!conversationId) return
    this.writeCursor(conversationId, (cursor) => {
      cursor.notifiedRevisions[resourceKey] = Math.max(cursor.notifiedRevisions[resourceKey] ?? 0, revision)
    })
  }

  static deleteConversationCursor(conversationId: string): void {
    const db = getProjectDb()
    if (!db || !conversationId) return
    ensureUpdateLedgerSchema(db)
    db.prepare('DELETE FROM update_conversation_cursors WHERE conversation_id = ?').run(conversationId)
  }

  static hasReadCurrentProjectInformation(conversationId: string): boolean {
    if (!conversationId) return false
    const current = this.getRevision(PROJECT_INFORMATION_RESOURCE).revision
    const cursor = this.getConversationCursor(conversationId)
    return (cursor.readRevisions[PROJECT_INFORMATION_RESOURCE] ?? 0) >= current
  }

  static listPendingNotices(conversationId: string): PendingUpdateNotice[] {
    if (!conversationId) return []
    this.ensureInitialized()
    const settings = this.getWatchSettings()
    const cursor = this.getConversationCursor(conversationId)
    const pending: PendingUpdateNotice[] = []
    const consider = (resourceKey: string, enabled: boolean) => {
      if (!enabled) return
      const record = this.getRevision(resourceKey)
      const read = cursor.readRevisions[resourceKey] ?? 0
      const notified = cursor.notifiedRevisions[resourceKey] ?? 0
      // 文件刚加入监听时的修订 1 只是基线，不算一次更新。
      if (resourceKey.startsWith('file:') && record.revision === 1 && read === 0) return
      if (record.revision <= read || record.revision <= notified) return
      pending.push({
        resourceKey,
        revision: record.revision,
        previousRevision: read,
        changedChapters: record.changedChapters,
        deleted: record.deleted,
      })
    }
    consider(PROJECT_INFORMATION_RESOURCE, settings.projectInformation)
    consider(ARCHITECTURE_RESOURCE, settings.architecture)
    consider(BLUEPRINT_RESOURCE, settings.blueprint)
    consider(CHARACTERS_RESOURCE, settings.characters)
    consider(NARRATIVE_THREADS_RESOURCE, settings.narrativeThreads)
    for (const file of settings.files) {
      consider(fileResourceKey(file), true)
      const prefix = `${normalizeLedgerRelativePath(file)}/`
      const rows = requireDb().prepare(`
        SELECT resource_key AS resourceKey
        FROM update_resource_revisions
        WHERE resource_key LIKE ?
      `).all(`file:${prefix}%`) as Array<{ resourceKey: string }>
      for (const row of rows) consider(row.resourceKey, true)
    }
    return pending
  }

  static watchedRelativePaths(): string[] {
    return this.getWatchSettings().files.map(normalizeLedgerRelativePath)
  }

  private static bump(
    resourceKey: string,
    extra: { changedChapters?: readonly number[]; deleted?: boolean } = {},
  ): ResourceRevisionRecord {
    const existing = readRevisionRow(resourceKey)
    if (!existing) {
      writeRevisionRow(resourceKey, 1, extra.changedChapters ?? [], extra.deleted === true)
      if (resourceKey === PROJECT_INFORMATION_RESOURCE) {
        saveProjectInformationSnapshot(1, currentProjectInformationSnapshot())
      }
      return {
        resourceKey,
        revision: 1,
        changedChapters: [...(extra.changedChapters ?? [])],
        deleted: extra.deleted === true,
      }
    }
    const revision = existing.revision + 1
    writeRevisionRow(resourceKey, revision, extra.changedChapters ?? [], extra.deleted === true)
    return {
      resourceKey,
      revision,
      changedChapters: [...(extra.changedChapters ?? [])],
      deleted: extra.deleted === true,
    }
  }

  private static writeCursor(
    conversationId: string,
    mutate: (cursor: ConversationCursor) => void,
  ): void {
    const cursor = this.getConversationCursor(conversationId)
    mutate(cursor)
    requireDb().prepare(`
      INSERT INTO update_conversation_cursors (
        conversation_id, read_revisions_json, notified_revisions_json, updated_at
      ) VALUES (?, ?, ?, datetime('now'))
      ON CONFLICT(conversation_id) DO UPDATE SET
        read_revisions_json = excluded.read_revisions_json,
        notified_revisions_json = excluded.notified_revisions_json,
        updated_at = excluded.updated_at
    `).run(
      conversationId,
      JSON.stringify(cursor.readRevisions),
      JSON.stringify(cursor.notifiedRevisions),
    )
  }
}
