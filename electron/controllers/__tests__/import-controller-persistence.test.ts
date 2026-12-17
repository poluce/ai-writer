import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

type IpcHandler = (...args: unknown[]) => Promise<unknown>
const mocks = vi.hoisted(() => ({
  handlers: new Map<string, IpcHandler>(),
  showOpenDialog: vi.fn(),
}))

vi.mock('electron', () => ({
  app: { getLocale: () => 'en-US' },
  dialog: { showOpenDialog: mocks.showOpenDialog },
  ipcMain: { handle: vi.fn((channel: string, handler: IpcHandler) => mocks.handlers.set(channel, handler)) },
}))

import { closeProjectDatabase, getProjectDb, initProjectDatabase } from '../../database'
import { projectAccess } from '../../services/project-access'
import { ExternalFileGrantService } from '../../services/external-file-grant-service'
import { ImportInspectionStore } from '../../services/import-inspection-store'
import { ImportRunRepository } from '../../repositories/import-run-repository'
import type { WindowsSafeFileSystem } from '../../security/windows-safe-file-system'
import { nodeTestSecureFileSystem } from '../../../test/helpers/node-test-secure-file-system'
import { registerImportController } from '../import-controller'

let parent = ''
let projectRoot = ''
let session: { projectId: string; projectPath: string }
const secret = Buffer.alloc(32, 44)

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>(resolvePromise => { resolve = resolvePromise })
  return { promise, resolve }
}

function openNewProject(name: string) {
  closeProjectDatabase()
  const project = projectAccess.createProject(parent, name)
  const lease = projectAccess.beginSession(project)
  initProjectDatabase(lease.rootPath, secret)
  return lease.rootPath
}

function reopenProject(rootPath: string) {
  closeProjectDatabase()
  const project = projectAccess.probeExistingProject(rootPath)
  if (project.kind !== 'manifest') throw new Error('Expected a manifest project')
  projectAccess.beginSession(project)
  initProjectDatabase(project.rootPath, secret)
}

function importRows() {
  return {
    runs: getProjectDb()!.prepare('SELECT id, stage, status FROM import_runs ORDER BY id').all(),
    chapters: getProjectDb()!.prepare('SELECT run_id, chapter_number FROM import_run_chapters ORDER BY run_id, chapter_number').all(),
    sources: getProjectDb()!.prepare('SELECT run_id, status FROM import_run_sources ORDER BY source_index').all(),
  }
}

function selectEvent(id = 54) {
  return { sender: { id, once: vi.fn() } }
}

function authorSelection(runId: string, locale: 'zh-CN' | 'en-US', expectedProjectPath = projectRoot) {
  return { runId, purpose: 'author-manuscript' as const, locale, expectedProjectPath }
}

function registerWith(
  options: {
    fileSystem?: WindowsSafeFileSystem
    fileIdentity?: (filePath: string) => { canonicalLocation: string; fileIdentity?: string }
    limits?: { maxSourceFiles?: number; maxChapters?: number; maxTotalBytes?: number }
  } = {},
) {
  const inspections = new ImportInspectionStore()
  const grants = new ExternalFileGrantService()
  registerImportController(
    options.fileSystem ?? nodeTestSecureFileSystem,
    options.fileIdentity ?? (filePath => ({ canonicalLocation: filePath, fileIdentity: `file:${path.basename(filePath)}` })),
    options.limits ?? {},
    grants,
    inspections,
    secret,
  )
  return { inspections, grants }
}

beforeEach(() => {
  mocks.handlers.clear()
  mocks.showOpenDialog.mockReset()
  parent = fs.mkdtempSync(path.join(os.tmpdir(), 'ai-novel-import-persist-'))
  const project = projectAccess.createProject(parent, 'novel')
  const lease = projectAccess.beginSession(project)
  projectRoot = lease.rootPath
  session = { projectId: lease.projectId, projectPath: lease.rootPath }
  initProjectDatabase(projectRoot, secret)
})

afterEach(() => {
  closeProjectDatabase()
  projectAccess.invalidateCurrentSession()
  fs.rmSync(parent, { recursive: true, force: true })
})

describe('current-project author manuscript selection', () => {
  it.each([
    {
      kind: 'source count', locale: 'zh-CN', limits: { maxSourceFiles: 1 },
      expected: '所选文件数量超过导入上限（最多 1 个）。',
    },
    {
      kind: 'source count', locale: 'en-US', limits: { maxSourceFiles: 1 },
      expected: 'The import source-file limit was exceeded (limit: 1).',
    },
    {
      kind: 'total bytes', locale: 'zh-CN', limits: { maxTotalBytes: 10 },
      expected: '所选文件总大小超过导入上限（最多 10 字节）。',
    },
    {
      kind: 'total bytes', locale: 'en-US', limits: { maxTotalBytes: 10 },
      expected: 'The import source-size limit was exceeded (limit: 10 bytes).',
    },
    {
      kind: 'chapter count', locale: 'zh-CN', limits: { maxChapters: 1 },
      expected: '拆分后的章节数超过导入上限（最多 1 章）。',
    },
    {
      kind: 'chapter count', locale: 'en-US', limits: { maxChapters: 1 },
      expected: 'The import chapter limit was exceeded (limit: 1).',
    },
  ] as const)('returns the frozen $locale copy for the $kind limit', async ({ kind, locale, limits, expected }) => {
    const sourceA = path.join(parent, `limit-${kind}-a.txt`)
    const sourceB = path.join(parent, `limit-${kind}-b.txt`)
    const content = kind === 'total bytes'
      ? '12345678901'
      : kind === 'chapter count'
        ? 'Chapter 1 One\nbody one\nChapter 2 Two\nbody two'
        : 'body'
    fs.writeFileSync(sourceA, content, 'utf8')
    fs.writeFileSync(sourceB, 'body', 'utf8')
    mocks.showOpenDialog.mockResolvedValue({
      canceled: false,
      filePaths: kind === 'source count' ? [sourceA, sourceB] : [sourceA],
    })
    const { inspections } = registerWith({ limits })

    await expect(mocks.handlers.get('dialog:select-novel-files')!(
      selectEvent(),
      authorSelection(`limit-${kind}-${locale}`, locale),
      session,
    )).resolves.toEqual({ success: false, error: expected })
    expect(inspections.activeCount()).toBe(0)
    expect(importRows()).toEqual({ runs: [], chapters: [], sources: [] })
  })

  it('returns an author inspection without creating an import run or source ledger', async () => {
    const source = path.join(parent, 'manuscript.txt')
    fs.writeFileSync(source, '第1章 开端\n第一段正文\n第2章 转折\n第二段正文', 'utf8')
    mocks.showOpenDialog.mockResolvedValue({ canceled: false, filePaths: [source] })
    const { inspections, grants } = registerWith()

    const result = await mocks.handlers.get('dialog:select-novel-files')!(
      selectEvent(),
      authorSelection('author-selection', 'zh-CN'),
      session,
    ) as {
      success: true
      inspection: {
        inspectionId: string
        purpose: string
        chapterCount: number
        sourceCount: number
        preview: Array<{ number: number; title: string }>
      }
    }

    expect(result).toMatchObject({
      success: true,
      inspection: {
        purpose: 'author-manuscript',
        chapterCount: 2,
        sourceCount: 1,
        preview: [
          { number: 1, title: '开端' },
          { number: 2, title: '转折' },
        ],
      },
    })
    expect(JSON.stringify(result)).not.toContain('第一段正文')
    expect(JSON.stringify(result)).not.toContain(projectRoot)
    expect(inspections.peek(result.inspection.inspectionId, 54, 'author-manuscript').chapters[0]).toMatchObject({
      number: 1,
      content: '第一段正文',
    })
    expect(grants.activeCount()).toBe(0)
    expect(importRows()).toEqual({ runs: [], chapters: [], sources: [] })
  })

  it('keeps explicit author chapter numbers from the manuscript headings', async () => {
    const source = path.join(parent, 'numbered.txt')
    fs.writeFileSync(source, '第5章 远行\n正文', 'utf8')
    mocks.showOpenDialog.mockResolvedValue({ canceled: false, filePaths: [source] })
    const { inspections } = registerWith()

    await expect(mocks.handlers.get('dialog:select-novel-files')!(
      selectEvent(),
      authorSelection('author-numbered', 'zh-CN'),
      session,
    )).resolves.toMatchObject({
      success: true,
      inspection: { purpose: 'author-manuscript', preview: [{ number: 5, title: '远行' }] },
    })
    expect(inspections.activeCount()).toBe(1)
    expect(importRows().runs).toEqual([])
  })

  it('rejects duplicate author chapter numbers with an actionable localized message', async () => {
    const first = path.join(parent, 'author-a.txt')
    const second = path.join(parent, 'author-b.txt')
    fs.writeFileSync(first, '第1章 开始\n第一份正文', 'utf8')
    fs.writeFileSync(second, '第1章 重复\n第二份正文', 'utf8')
    mocks.showOpenDialog.mockResolvedValue({ canceled: false, filePaths: [first, second] })
    const { inspections } = registerWith()

    await expect(mocks.handlers.get('dialog:select-novel-files')!(
      selectEvent(),
      authorSelection('author-duplicate', 'zh-CN'),
      session,
    )).resolves.toMatchObject({
      success: false,
      error: expect.stringMatching(/duplicate Chapter 1/),
    })
    expect(inspections.activeCount()).toBe(0)
    expect(importRows()).toEqual({ runs: [], chapters: [], sources: [] })
  })

  it('reports an empty manuscript without caching an inspection', async () => {
    const empty = path.join(parent, 'empty.txt')
    fs.writeFileSync(empty, '   \n  ', 'utf8')
    mocks.showOpenDialog.mockResolvedValue({ canceled: false, filePaths: [empty] })
    const { inspections } = registerWith()

    await expect(mocks.handlers.get('dialog:select-novel-files')!(
      selectEvent(),
      authorSelection('author-empty', 'en-US'),
      session,
    )).resolves.toEqual({
      success: false,
      error: 'One or more selected files are empty. Add novel text and choose the files again.',
    })
    expect(inspections.activeCount()).toBe(0)
    expect(importRows().runs).toEqual([])
  })

  it('reports a title-only manuscript without caching an inspection', async () => {
    const titleOnly = path.join(parent, 'title-only.txt')
    fs.writeFileSync(titleOnly, '第1章 只有标题', 'utf8')
    mocks.showOpenDialog.mockResolvedValue({ canceled: false, filePaths: [titleOnly] })
    const { inspections } = registerWith()

    await expect(mocks.handlers.get('dialog:select-novel-files')!(
      selectEvent(),
      authorSelection('author-title-only', 'zh-CN'),
      session,
    )).resolves.toMatchObject({
      success: false,
      error: expect.stringContaining('只有章节标题'),
    })
    expect(inspections.activeCount()).toBe(0)
    expect(importRows().runs).toEqual([])
  })

  it('does not import or cache an inspection when the project changes while the file picker is open', async () => {
    const source = path.join(parent, 'picker.txt')
    fs.writeFileSync(source, '第1章 选择\n正文', 'utf8')
    const picker = deferred<{ canceled: boolean; filePaths: string[] }>()
    mocks.showOpenDialog.mockReturnValue(picker.promise)
    const { inspections } = registerWith()
    const pending = mocks.handlers.get('dialog:select-novel-files')!(
      selectEvent(56),
      authorSelection('picker-switch', 'en-US'),
      session,
    )

    openNewProject('other-picker-project')
    picker.resolve({ canceled: false, filePaths: [source] })

    await expect(pending).resolves.toMatchObject({ success: false })
    expect(inspections.activeCount()).toBe(0)
    expect(importRows()).toEqual({ runs: [], chapters: [], sources: [] })
    reopenProject(projectRoot)
    expect(importRows()).toEqual({ runs: [], chapters: [], sources: [] })
  })

  it('drops a read result that returns after the active project switched', async () => {
    const source = path.join(parent, 'single.txt')
    fs.writeFileSync(source, '第1章 切换\n正文', 'utf8')
    mocks.showOpenDialog.mockResolvedValue({ canceled: false, filePaths: [source] })
    const read = deferred<string>()
    const fileSystem = { readText: vi.fn(() => read.promise) } as unknown as WindowsSafeFileSystem
    const { inspections } = registerWith({ fileSystem })
    const pending = mocks.handlers.get('dialog:select-novel-files')!(
      selectEvent(57),
      authorSelection('single-read-switch', 'en-US'),
      session,
    )

    await vi.waitFor(() => expect(fileSystem.readText).toHaveBeenCalledOnce())
    openNewProject('other-read-project')
    read.resolve('第1章 切换\n正文')

    await expect(pending).resolves.toMatchObject({ success: false })
    expect(inspections.activeCount()).toBe(0)
    expect(importRows()).toEqual({ runs: [], chapters: [], sources: [] })
    reopenProject(projectRoot)
    expect(importRows()).toEqual({ runs: [], chapters: [], sources: [] })
  })

  it('still rejects the retired reference purpose before opening the file picker', async () => {
    const { inspections, grants } = registerWith()

    await expect(mocks.handlers.get('dialog:select-novel-files')!(
      selectEvent(58),
      { runId: 'retired-reference', purpose: 'reference', locale: 'en-US', expectedProjectPath: projectRoot },
      session,
    )).resolves.toMatchObject({ success: false })
    expect(mocks.showOpenDialog).not.toHaveBeenCalled()
    expect(inspections.activeCount()).toBe(0)
    expect(grants.activeCount()).toBe(0)
    expect(importRows()).toEqual({ runs: [], chapters: [], sources: [] })
  })

  it('lists no resumable author run after selection because preparation creates it later', async () => {
    const source = path.join(parent, 'resume.txt')
    fs.writeFileSync(source, '第1章 准备\n正文', 'utf8')
    mocks.showOpenDialog.mockResolvedValue({ canceled: false, filePaths: [source] })
    registerWith()

    await expect(mocks.handlers.get('dialog:select-novel-files')!(
      selectEvent(59),
      authorSelection('not-yet-prepared', 'zh-CN'),
      session,
    )).resolves.toMatchObject({ success: true })
    expect(ImportRunRepository.listResumable()).toEqual([])
    expect(ImportRunRepository.listRecent(10)).toEqual([])
  })
})
