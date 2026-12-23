import { describe, it, expect, vi, beforeEach } from 'vitest'
import { createManageDraftsTool } from '../../../../../../electron/pi/tools/manage-drafts.tool.ts'
import { DraftRepository } from '../../../../../../electron/repositories/draft-repository'
import { DraftAnnotationRepository } from '../../../../../../electron/repositories/draft-annotation-repository'
import { RevisionRepository } from '../../../../../../electron/repositories/revision-repository'
import * as lifecycleModule from '../../../../../../electron/database-lifecycle'
import * as projectContextModule from '../../../../../../electron/pi/project-context'

vi.mock('../../../../../../electron/repositories/draft-repository', () => ({
  DraftRepository: {
    listByChapter: vi.fn(),
    getLatestByChapter: vi.fn(),
    getAdoptedByChapter: vi.fn(),
    getFinalizedByChapter: vi.fn(),
    getMeta: vi.fn(),
    getFull: vi.fn(),
    create: vi.fn(),
    updateContent: vi.fn(),
    delete: vi.fn(),
  },
}))

vi.mock('../../../../../../electron/repositories/draft-annotation-repository', () => ({
  DraftAnnotationRepository: {
    list: vi.fn(),
    replace: vi.fn(),
    resolve: vi.fn(),
  },
}))

vi.mock('../../../../../../electron/repositories/revision-repository', () => ({
  RevisionRepository: {
    listByDraft: vi.fn(),
    getFull: vi.fn(),
  },
}))

vi.mock('../../../../../../electron/pi/project-context', () => ({
  capturePiProjectContext: vi.fn(),
}))
vi.mock('../../../../../../electron/database-lifecycle', () => ({
  isProjectDatabaseOpen: vi.fn(),
}))

function textOf(res: { content: Array<{ type: string; text?: string }> }): string {
  const first = res.content[0]
  if (!first || first.type !== 'text' || typeof first.text !== 'string') {
    throw new Error('expected text content')
  }
  return first.text
}

describe('manage_drafts tool', () => {
  let emittedActions: unknown[]

  const rendererAction = vi.fn(async (action: unknown) => {
    emittedActions.push(action)
    if (typeof action === 'object' && action && 'type' in action && action.type === 'replace_draft_excerpt') {
      return { ok: true as const, summary: '已在第 1 章草稿中替换一处原文（3 → 5 字）。' }
    }
    return { ok: true as const, summary: '已同步草稿数据与界面状态' }
  })

  beforeEach(() => {
    vi.clearAllMocks()
    emittedActions = []

    vi.mocked(projectContextModule.capturePiProjectContext).mockReturnValue({
      projectId: 'test-project',
      rootPath: '/workspace/novel',
    })
    vi.mocked(lifecycleModule.isProjectDatabaseOpen).mockReturnValue(true)
    vi.mocked(DraftAnnotationRepository.list).mockReturnValue([])
    vi.mocked(DraftRepository.getAdoptedByChapter).mockImplementation((chapterNumber) => (
      DraftRepository.getLatestByChapter(chapterNumber)
    ))
  })

  // =========================================================================
  // 1. 读取 (read)
  // =========================================================================
  describe('read operation', () => {
    it('reads the latest draft by default', async () => {
      vi.mocked(DraftRepository.listByChapter).mockReturnValue([
        { id: 1, chapterNumber: 1, version: 1, status: 'draft', source: 'write', contentId: 1, wordCount: 1500, sourceDependencies: [], dependenciesStale: false, createdAt: '2026-09-18', updatedAt: '2026-09-18' },
        { id: 2, chapterNumber: 1, version: 2, status: 'revised', source: 'rewrite', contentId: 2, wordCount: 2200, sourceDependencies: [], dependenciesStale: false, createdAt: '2026-09-19', updatedAt: '2026-09-19' },
      ])
      vi.mocked(DraftRepository.getLatestByChapter).mockReturnValue({
        id: 2, chapterNumber: 1, version: 2, status: 'revised', source: 'rewrite', contentId: 2, wordCount: 2200, sourceDependencies: [], dependenciesStale: false, createdAt: '2026-09-19', updatedAt: '2026-09-19',
      })
      vi.mocked(DraftRepository.getFull).mockReturnValue({
        id: 2, chapterNumber: 1, version: 2, status: 'revised', source: 'rewrite', contentId: 2, wordCount: 2200, sourceDependencies: [], dependenciesStale: false, createdAt: '2026-09-19', updatedAt: '2026-09-19',
        content: '第一行正文\n第二行正文\n第三行正文',
      })

      const tool = createManageDraftsTool('zh-CN', rendererAction)
      const res = await tool.execute('c1', { action: 'read', chapter_number: 1 })

      expect(res.details.version).toBe(2)
      expect(res.details.wordCount).toBe(2200)
      const text = textOf(res)
      expect(text).toContain('Draft v2')
      expect(text).toContain('第一行正文')
      expect(text).toContain('第三行正文')
    })

    it('reads a specific draft version when version is requested', async () => {
      vi.mocked(DraftRepository.listByChapter).mockReturnValue([
        { id: 1, chapterNumber: 1, version: 1, status: 'draft', source: 'write', contentId: 1, wordCount: 1500, sourceDependencies: [], dependenciesStale: false, createdAt: '2026-09-18', updatedAt: '2026-09-18' },
        { id: 2, chapterNumber: 1, version: 2, status: 'revised', source: 'rewrite', contentId: 2, wordCount: 2200, sourceDependencies: [], dependenciesStale: false, createdAt: '2026-09-19', updatedAt: '2026-09-19' },
      ])
      vi.mocked(DraftRepository.getFull).mockReturnValue({
        id: 1, chapterNumber: 1, version: 1, status: 'draft', source: 'write', contentId: 1, wordCount: 1500, sourceDependencies: [], dependenciesStale: false, createdAt: '2026-09-18', updatedAt: '2026-09-18',
        content: 'v1 历史草稿',
      })

      const tool = createManageDraftsTool('zh-CN', rendererAction)
      const res = await tool.execute('c2', { action: 'read', chapter_number: 1, version: 1 })

      expect(res.details.version).toBe(1)
      expect(textOf(res)).toContain('Draft v1')
      expect(textOf(res)).toContain('v1 历史草稿')
    })

    it('supports line-level pagination with offset and limit', async () => {
      vi.mocked(DraftRepository.listByChapter).mockReturnValue([
        { id: 1, chapterNumber: 2, version: 1, status: 'draft', source: 'write', contentId: 1, wordCount: 3000, sourceDependencies: [], dependenciesStale: false, createdAt: '2026-09-18', updatedAt: '2026-09-18' },
      ])
      const lines = ['行1', '行2', '行3', '行4', '行5'].join('\n')
      vi.mocked(DraftRepository.getFull).mockReturnValue({
        id: 1, chapterNumber: 2, version: 1, status: 'draft', source: 'write', contentId: 1, wordCount: 3000, sourceDependencies: [], dependenciesStale: false, createdAt: '2026-09-18', updatedAt: '2026-09-18',
        content: lines,
      })

      const tool = createManageDraftsTool('zh-CN', rendererAction)
      const res = await tool.execute('c3', { action: 'read', chapter_number: 2, offset: 2, limit: 2 })

      expect(res.details.offset).toBe(2)
      expect(res.details.limit).toBe(2)
      const text = textOf(res)
      expect(text).toContain('行2')
      expect(text).toContain('行3')
      expect(text).not.toContain('行1')
      expect(text).not.toContain('行4')
    })

    it('throws when chapter has no drafts', async () => {
      vi.mocked(DraftRepository.listByChapter).mockReturnValue([])

      const tool = createManageDraftsTool('zh-CN', rendererAction)
      await expect(tool.execute('c4', { action: 'read', chapter_number: 99 }))
        .rejects.toThrow('第 99 章暂无任何草稿')
    })

    it('automatically includes author annotations when annotations exist', async () => {
      vi.mocked(DraftRepository.listByChapter).mockReturnValue([
        { id: 3, chapterNumber: 1, version: 1, status: 'draft', source: 'write', contentId: 3, wordCount: 1800, sourceDependencies: [], dependenciesStale: false, createdAt: '2026-09-18', updatedAt: '2026-09-18' },
      ])
      vi.mocked(DraftRepository.getLatestByChapter).mockReturnValue({
        id: 3, chapterNumber: 1, version: 1, status: 'draft', source: 'write', contentId: 3, wordCount: 1800, sourceDependencies: [], dependenciesStale: false, createdAt: '2026-09-18', updatedAt: '2026-09-18',
      })
      vi.mocked(DraftRepository.getFull).mockReturnValue({
        id: 3, chapterNumber: 1, version: 1, status: 'draft', source: 'write', contentId: 3, wordCount: 1800, sourceDependencies: [], dependenciesStale: false, createdAt: '2026-09-18', updatedAt: '2026-09-18',
        content: '这是正文段落。顾岩拔剑刺来。陆舟身形一晃避开。',
      })
      vi.mocked(DraftAnnotationRepository.list).mockReturnValue([
        { id: 'ann-1', from: 7, to: 13, quote: '顾岩拔剑刺来', note: '这里动作太死板，改为暗器突袭', createdAt: 1700000000000 },
      ])

      const tool = createManageDraftsTool('zh-CN', rendererAction)
      const res = await tool.execute('c1-ann', { action: 'read', chapter_number: 1 })

      expect(res.details.annotationsCount).toBe(1)
      const text = textOf(res)
      expect(text).toContain('本章作者划词标注')
      expect(text).toContain('顾岩拔剑刺来')
      expect(text).toContain('这里动作太死板，改为暗器突袭')
    })
  })

  // =========================================================================
  // 2. 划词标注清单 (list_annotations)
  // =========================================================================
  describe('list_annotations operation', () => {
    it('returns author annotations for the specified chapter draft', async () => {
      vi.mocked(DraftRepository.listByChapter).mockReturnValue([
        { id: 4, chapterNumber: 2, version: 1, status: 'draft', source: 'write', contentId: 4, wordCount: 2000, sourceDependencies: [], dependenciesStale: false, createdAt: '2026-09-18', updatedAt: '2026-09-18' },
      ])
      vi.mocked(DraftRepository.getLatestByChapter).mockReturnValue({
        id: 4, chapterNumber: 2, version: 1, status: 'draft', source: 'write', contentId: 4, wordCount: 2000, sourceDependencies: [], dependenciesStale: false, createdAt: '2026-09-18', updatedAt: '2026-09-18',
      })
      vi.mocked(DraftAnnotationRepository.list).mockReturnValue([
        { id: 'ann-2', from: 10, to: 20, quote: '林间微风吹拂', note: '环境描写不够凝重，加一点肃杀感', createdAt: 1700000001000 },
      ])

      const tool = createManageDraftsTool('zh-CN', rendererAction)
      const res = await tool.execute('c-ann-list', { action: 'list_annotations', chapter_number: 2 })

      expect(res.details.totalAnnotations).toBe(1)
      const text = textOf(res)
      expect(text).toContain('林间微风吹拂')
      expect(text).toContain('环境描写不够凝重，加一点肃杀感')
    })

    it('can include already resolved annotations on request', async () => {
      vi.mocked(DraftRepository.listByChapter).mockReturnValue([
        { id: 4, chapterNumber: 2, version: 1, status: 'draft', source: 'write', contentId: 4, wordCount: 2000, sourceDependencies: [], dependenciesStale: false, createdAt: '2026-09-18', updatedAt: '2026-09-18' },
      ])
      vi.mocked(DraftRepository.getLatestByChapter).mockReturnValue({
        id: 4, chapterNumber: 2, version: 1, status: 'draft', source: 'write', contentId: 4, wordCount: 2000, sourceDependencies: [], dependenciesStale: false, createdAt: '2026-09-18', updatedAt: '2026-09-18',
      })
      vi.mocked(DraftAnnotationRepository.list).mockReturnValue([
        { id: 'ann-3', from: 0, to: 4, quote: '旧码头', note: '已处理', createdAt: 1700000002000, resolved: true },
      ])

      const tool = createManageDraftsTool('zh-CN', rendererAction)
      const res = await tool.execute('c-ann-resolved', {
        action: 'list_annotations',
        chapter_number: 2,
        include_resolved: true,
      })

      expect(DraftAnnotationRepository.list).toHaveBeenCalledWith(4, { includeResolved: true })
      expect(textOf(res)).toContain('含已解决')
      expect(textOf(res)).toContain('（已解决）')
    })

    it('reports friendly notice when draft has no annotations', async () => {
      vi.mocked(DraftRepository.listByChapter).mockReturnValue([
        { id: 5, chapterNumber: 2, version: 1, status: 'draft', source: 'write', contentId: 5, wordCount: 2000, sourceDependencies: [], dependenciesStale: false, createdAt: '2026-09-18', updatedAt: '2026-09-18' },
      ])
      vi.mocked(DraftRepository.getLatestByChapter).mockReturnValue({
        id: 5, chapterNumber: 2, version: 1, status: 'draft', source: 'write', contentId: 5, wordCount: 2000, sourceDependencies: [], dependenciesStale: false, createdAt: '2026-09-18', updatedAt: '2026-09-18',
      })
      vi.mocked(DraftAnnotationRepository.list).mockReturnValue([])

      const tool = createManageDraftsTool('zh-CN', rendererAction)
      const res = await tool.execute('c-ann-empty', { action: 'list_annotations', chapter_number: 2 })

      expect(res.details.totalAnnotations).toBe(0)
      expect(textOf(res)).toContain('目前暂无作者划词标注意见')
    })

    it('reports friendly notice when chapter has no drafts', async () => {
      vi.mocked(DraftRepository.listByChapter).mockReturnValue([])

      const tool = createManageDraftsTool('zh-CN', rendererAction)
      const res = await tool.execute('c-ann-nodraft', { action: 'list_annotations', chapter_number: 99 })

      expect(res.details.totalAnnotations).toBe(0)
      expect(textOf(res)).toContain('暂无任何草稿记录')
    })
  })

  // =========================================================================
  // 3. 版本清单 (list_versions)
  // =========================================================================
  describe('list_versions operation', () => {
    it('lists all versions of a chapter', async () => {
      vi.mocked(DraftRepository.listByChapter).mockReturnValue([
        { id: 10, chapterNumber: 3, version: 1, status: 'draft', source: 'write', contentId: 10, wordCount: 2000, sourceDependencies: [], dependenciesStale: false, createdAt: '2026-09-18', updatedAt: '2026-09-18' },
        { id: 11, chapterNumber: 3, version: 2, status: 'finalized', source: 'rewrite', contentId: 11, wordCount: 2500, sourceDependencies: [], dependenciesStale: false, createdAt: '2026-09-19', updatedAt: '2026-09-19' },
      ])

      const tool = createManageDraftsTool('zh-CN', rendererAction)
      const res = await tool.execute('c5', { action: 'list_versions', chapter_number: 3 })

      expect(res.details.totalVersions).toBe(2)
      const text = textOf(res)
      expect(text).toContain('第 3 章草稿版本清单')
      expect(text).toContain('Draft v1')
      expect(text).toContain('Draft v2')
      expect(text).toContain('已定稿')
    })

    it('reports no drafts guidance if empty', async () => {
      vi.mocked(DraftRepository.listByChapter).mockReturnValue([])

      const tool = createManageDraftsTool('zh-CN', rendererAction)
      const res = await tool.execute('c6', { action: 'list_versions', chapter_number: 4 })

      expect(res.details.totalVersions).toBe(0)
      expect(textOf(res)).toContain('暂无任何草稿记录')
    })
  })

  // =========================================================================
  // 3. 修稿记录 (list_revisions / read_revision)
  // =========================================================================
  describe('revision read operations', () => {
    const baseDraft = {
      id: 20, chapterNumber: 1, version: 2, status: 'revised', source: 'rewrite', contentId: 20,
      wordCount: 2500, sourceDependencies: [], dependenciesStale: false,
      createdAt: '2026-10-20', updatedAt: '2026-10-21',
    }

    it('lists revisions with pending state and provenance', async () => {
      vi.mocked(DraftRepository.listByChapter).mockReturnValue([baseDraft])
      vi.mocked(DraftRepository.getMeta).mockReturnValue(baseDraft)
      vi.mocked(RevisionRepository.listByDraft).mockReturnValue([
        {
          id: 31, baseDraftId: 20, revisionIndex: 1, revisionType: 'review-fix', status: 'pending',
          mergedToDraftId: null, userPrompt: '保留开头的雨夜氛围', reviewSourceId: 7, contentId: 310,
          wordCount: 2600, createdAt: '2026-10-21T00:00:00Z', updatedAt: '2026-10-21T00:00:00Z',
        },
        {
          id: 32, baseDraftId: 20, revisionIndex: 2, revisionType: 'refine', status: 'merged',
          mergedToDraftId: 21, userPrompt: '', reviewSourceId: null, contentId: 311,
          wordCount: 2550, createdAt: '2026-10-22T00:00:00Z', updatedAt: '2026-10-22T00:00:00Z',
        },
      ])

      const tool = createManageDraftsTool('zh-CN', rendererAction)
      const res = await tool.execute('r1', { action: 'list_revisions', chapter_number: 1, draft_id: 20 })
      const body = textOf(res)

      expect(res.details).toMatchObject({ totalRevisions: 2, pending: 1, draftId: 20 })
      expect(body).toContain('修稿记录（共 2 份，待合并 1 份）')
      expect(body).toContain('修稿 #1（ID 31）· 待合并 · 按审稿修稿')
      expect(body).toContain('来源确认快照 #7')
      expect(body).toContain('作者附加要求：保留开头的雨夜氛围')
      expect(body).toContain('修稿 #2（ID 32）· 已合并 · 直接修稿')
      expect(body).toContain('已并入草稿 #21')
    })

    it('reads one revision body and verifies its chapter', async () => {
      vi.mocked(DraftRepository.getMeta).mockReturnValue(baseDraft)
      vi.mocked(RevisionRepository.getFull).mockReturnValue({
        id: 31, baseDraftId: 20, revisionIndex: 1, revisionType: 'review-fix', status: 'pending',
        mergedToDraftId: null, userPrompt: '', reviewSourceId: 7, contentId: 310,
        wordCount: 12, createdAt: '2026-10-21T00:00:00Z', updatedAt: '2026-10-21T00:00:00Z',
        content: '修订后的完整正文。', sourceDraft: null,
      })

      const tool = createManageDraftsTool('zh-CN', rendererAction)
      const res = await tool.execute('r2', { action: 'read_revision', chapter_number: 1, revision_id: 31 })

      expect(textOf(res)).toContain('修订后的完整正文。')
      expect(textOf(res)).toContain('来源确认快照：审核记录 #7')
      expect(res.details).toMatchObject({ revisionId: 31, baseDraftId: 20, status: 'pending', content: '修订后的完整正文。' })
    })

    it('rejects reading a revision from another chapter', async () => {
      vi.mocked(DraftRepository.getMeta).mockReturnValue({ ...baseDraft, chapterNumber: 2 })
      vi.mocked(RevisionRepository.getFull).mockReturnValue({
        id: 41, baseDraftId: 22, revisionIndex: 1, revisionType: 'refine', status: 'pending',
        mergedToDraftId: null, userPrompt: '', reviewSourceId: null, contentId: 410,
        wordCount: 12, createdAt: '2026-10-21T00:00:00Z', updatedAt: '2026-10-21T00:00:00Z',
        content: '别章修稿。', sourceDraft: null,
      })

      const tool = createManageDraftsTool('zh-CN', rendererAction)
      await expect(tool.execute('r3', { action: 'read_revision', chapter_number: 1, revision_id: 41 }))
        .rejects.toThrow('不属于第 1 章')
    })
  })

  // =========================================================================
  // 4. 写入 (write - 新建首版 / 追加新版 / 覆盖未定稿)
  // =========================================================================
  describe('write operation', () => {
    it('creates initial draft v1 when chapter has no drafts', async () => {
      vi.mocked(DraftRepository.listByChapter).mockReturnValue([])
      vi.mocked(DraftRepository.create).mockReturnValue(101)
      vi.mocked(DraftRepository.getMeta).mockReturnValue({
        id: 101, chapterNumber: 1, version: 1, status: 'draft', source: 'write', contentId: 101, wordCount: 2000, sourceDependencies: [], dependenciesStale: false, createdAt: '2026-09-19', updatedAt: '2026-09-19',
      })

      const tool = createManageDraftsTool('zh-CN', rendererAction)
      const res = await tool.execute('c7', {
        action: 'write',
        chapter_number: 1,
        content: '这是由项目助手为第 1 章直接撰写的全新正文草稿，字数充沛，描写生动。',
      })

      expect(res.details.draftId).toBe(101)
      expect(res.details.version).toBe(1)
      expect(DraftRepository.create).toHaveBeenCalledWith(expect.objectContaining({
        chapterNumber: 1,
        source: 'write',
      }))
      expect(emittedActions).toContainEqual(expect.objectContaining({
        type: 'sync_draft_content',
        chapterNumber: 1,
        draftId: 101,
        isNewVersion: true,
      }))
    })

    it('creates next version (Draft v2) for whole-chapter rewrite', async () => {
      vi.mocked(DraftRepository.listByChapter).mockReturnValue([
        { id: 1, chapterNumber: 1, version: 1, status: 'draft', source: 'write', contentId: 1, wordCount: 1500, sourceDependencies: [], dependenciesStale: false, createdAt: '2026-09-18', updatedAt: '2026-09-18' },
      ])
      vi.mocked(DraftRepository.create).mockReturnValue(102)
      vi.mocked(DraftRepository.getMeta).mockReturnValue({
        id: 102, chapterNumber: 1, version: 2, status: 'draft', source: 'rewrite', contentId: 102, wordCount: 2800, sourceDependencies: [], dependenciesStale: false, createdAt: '2026-09-19', updatedAt: '2026-09-19',
      })

      const tool = createManageDraftsTool('zh-CN', rendererAction)
      const res = await tool.execute('c8', {
        action: 'write',
        chapter_number: 1,
        mode: 'new_version',
        content: '推倒重写后的第二版完整正文。',
      })

      expect(res.details.version).toBe(2)
      expect(DraftRepository.create).toHaveBeenCalledWith(expect.objectContaining({
        chapterNumber: 1,
        source: 'rewrite',
      }))
    })

    it('overwrites unfinalized draft when mode is overwrite', async () => {
      vi.mocked(DraftRepository.listByChapter).mockReturnValue([
        { id: 5, chapterNumber: 1, version: 1, status: 'draft', source: 'write', contentId: 5, wordCount: 1500, sourceDependencies: [], dependenciesStale: false, createdAt: '2026-09-18', updatedAt: '2026-09-18' },
      ])
      vi.mocked(DraftRepository.getLatestByChapter).mockReturnValue({
        id: 5, chapterNumber: 1, version: 1, status: 'draft', source: 'write', contentId: 5, wordCount: 1500, sourceDependencies: [], dependenciesStale: false, createdAt: '2026-09-18', updatedAt: '2026-09-18',
      })

      const tool = createManageDraftsTool('zh-CN', rendererAction)
      const res = await tool.execute('c9', {
        action: 'write',
        chapter_number: 1,
        mode: 'overwrite',
        content: '覆盖更新后的正文。',
      })

      expect(res.details.mode).toBe('overwrite')
      expect(DraftRepository.updateContent).toHaveBeenCalledWith(5, '覆盖更新后的正文。', expect.any(Number))
      expect(DraftAnnotationRepository.replace).toHaveBeenCalledWith(5, [])
      expect(emittedActions).toContainEqual(expect.objectContaining({
        type: 'sync_draft_content',
        chapterNumber: 1,
        draftId: 5,
        isNewVersion: false,
      }))
    })

    it('strictly forbids overwrite if draft is finalized', async () => {
      vi.mocked(DraftRepository.listByChapter).mockReturnValue([
        { id: 9, chapterNumber: 1, version: 1, status: 'finalized', source: 'write', contentId: 9, wordCount: 2000, sourceDependencies: [], dependenciesStale: false, createdAt: '2026-09-18', updatedAt: '2026-09-18' },
      ])
      vi.mocked(DraftRepository.getLatestByChapter).mockReturnValue({
        id: 9, chapterNumber: 1, version: 1, status: 'finalized', source: 'write', contentId: 9, wordCount: 2000, sourceDependencies: [], dependenciesStale: false, createdAt: '2026-09-18', updatedAt: '2026-09-18',
      })

      const tool = createManageDraftsTool('zh-CN', rendererAction)
      await expect(tool.execute('c10', {
        action: 'write',
        chapter_number: 1,
        mode: 'overwrite',
        content: '企图强行覆盖已定稿正文',
      })).rejects.toThrow('已经定稿锁定，严禁覆盖修改')
    })
  })

  // =========================================================================
  // 4. 指定位置无损局部替换 (replace_excerpt)
  // =========================================================================
  describe('replace_excerpt operation', () => {
    it('invokes renderer action for passage replacement', async () => {
      const tool = createManageDraftsTool('zh-CN', rendererAction)
      const res = await tool.execute('c11', {
        action: 'replace_excerpt',
        chapter_number: 1,
        old_text: '他走了',
        new_text: '他悄然离开了',
      })

      expect(rendererAction).toHaveBeenCalledWith(expect.objectContaining({
        type: 'replace_draft_excerpt',
        chapterNumber: 1,
        oldText: '他走了',
        newText: '他悄然离开了',
      }))
      expect(textOf(res)).toContain('替换一处原文')
    })

    it('supports batch replacements with replacements array', async () => {
      const tool = createManageDraftsTool('zh-CN', rendererAction)
      const res = await tool.execute('c-batch', {
        action: 'replace_excerpt',
        chapter_number: 1,
        replacements: [
          { old_text: '第一句', new_text: '第1句修改' },
          { old_text: '第二句', new_text: '第2句修改' },
        ],
      })

      expect(rendererAction).toHaveBeenCalledWith(expect.objectContaining({
        type: 'replace_draft_excerpt',
        chapterNumber: 1,
        replacements: [
          { old_text: '第一句', new_text: '第1句修改' },
          { old_text: '第二句', new_text: '第2句修改' },
        ],
      }))
      expect(res.details.batchCount).toBe(2)
    })

    it('rejects empty old_text in replace_excerpt', async () => {
      const tool = createManageDraftsTool('zh-CN', rendererAction)
      await expect(tool.execute('c12', {
        action: 'replace_excerpt',
        chapter_number: 1,
        old_text: '',
        new_text: '新文本',
      })).rejects.toThrow('缺少要替换的原文 old_text')
    })
  })

  // =========================================================================
  // 5. 标记批注已解决 (resolve_annotation)
  // =========================================================================
  describe('resolve_annotation operation', () => {
    it('resolves a specific annotation by id', async () => {
      vi.mocked(DraftRepository.listByChapter).mockReturnValue([
        { id: 20, chapterNumber: 1, version: 1, status: 'draft', source: 'write', contentId: 20, wordCount: 1000, sourceDependencies: [], dependenciesStale: false, createdAt: '2026-09-18', updatedAt: '2026-09-18' },
      ])
      vi.mocked(DraftRepository.getLatestByChapter).mockReturnValue({
        id: 20, chapterNumber: 1, version: 1, status: 'draft', source: 'write', contentId: 20, wordCount: 1000, sourceDependencies: [], dependenciesStale: false, createdAt: '2026-09-18', updatedAt: '2026-09-18',
      })
      vi.mocked(DraftAnnotationRepository.resolve).mockReturnValue(1)

      const tool = createManageDraftsTool('zh-CN', rendererAction)
      const res = await tool.execute('c-res-1', {
        action: 'resolve_annotation',
        chapter_number: 1,
        annotation_id: 'ann-123',
      })

      expect(DraftAnnotationRepository.resolve).toHaveBeenCalledWith(20, ['ann-123'])
      expect(res.details.resolvedCount).toBe(1)
      expect(textOf(res)).toContain('已成功将第 1 章（Draft v1）的 1 处作者批注标记为已解决并归档')
    })

    it('resolves all annotations when resolve_all is true', async () => {
      vi.mocked(DraftRepository.listByChapter).mockReturnValue([
        { id: 20, chapterNumber: 1, version: 1, status: 'draft', source: 'write', contentId: 20, wordCount: 1000, sourceDependencies: [], dependenciesStale: false, createdAt: '2026-09-18', updatedAt: '2026-09-18' },
      ])
      vi.mocked(DraftRepository.getLatestByChapter).mockReturnValue({
        id: 20, chapterNumber: 1, version: 1, status: 'draft', source: 'write', contentId: 20, wordCount: 1000, sourceDependencies: [], dependenciesStale: false, createdAt: '2026-09-18', updatedAt: '2026-09-18',
      })
      vi.mocked(DraftAnnotationRepository.resolve).mockReturnValue(5)

      const tool = createManageDraftsTool('zh-CN', rendererAction)
      const res = await tool.execute('c-res-all', {
        action: 'resolve_annotation',
        chapter_number: 1,
        resolve_all: true,
      })

      expect(DraftAnnotationRepository.resolve).toHaveBeenCalledWith(20, 'all')
      expect(res.details.resolvedCount).toBe(5)
    })

    it('rejects resolve_annotation when neither annotation_id nor resolve_all is passed', async () => {
      vi.mocked(DraftRepository.listByChapter).mockReturnValue([
        { id: 20, chapterNumber: 1, version: 1, status: 'draft', source: 'write', contentId: 20, wordCount: 1000, sourceDependencies: [], dependenciesStale: false, createdAt: '2026-09-18', updatedAt: '2026-09-18' },
      ])
      vi.mocked(DraftRepository.getLatestByChapter).mockReturnValue({
        id: 20, chapterNumber: 1, version: 1, status: 'draft', source: 'write', contentId: 20, wordCount: 1000, sourceDependencies: [], dependenciesStale: false, createdAt: '2026-09-18', updatedAt: '2026-09-18',
      })

      const tool = createManageDraftsTool('zh-CN', rendererAction)
      await expect(tool.execute('c-res-fail', {
        action: 'resolve_annotation',
        chapter_number: 1,
      })).rejects.toThrow('resolve_annotation 必须提供 annotation_id 或 resolve_all: true')
    })
  })

  // =========================================================================
  // 5. 删除未定稿草稿 (delete)
  // =========================================================================
  describe('delete operation', () => {
    it('deletes unfinalized draft version', async () => {
      vi.mocked(DraftRepository.getMeta).mockReturnValue({
        id: 15, chapterNumber: 2, version: 3, status: 'draft', source: 'rewrite', contentId: 15, wordCount: 1000, sourceDependencies: [], dependenciesStale: false, createdAt: '2026-09-18', updatedAt: '2026-09-18',
      })

      const tool = createManageDraftsTool('zh-CN', rendererAction)
      const res = await tool.execute('c13', {
        action: 'delete',
        chapter_number: 2,
        draft_id: 15,
      })

      expect(res.details.deletedId).toBe(15)
      expect(DraftRepository.delete).toHaveBeenCalledWith(15)
      expect(emittedActions).toContainEqual(expect.objectContaining({
        type: 'sync_draft_content',
        chapterNumber: 2,
        draftId: 15,
      }))
    })

    it('rejects deletion if draft is finalized', async () => {
      vi.mocked(DraftRepository.getMeta).mockReturnValue({
        id: 16, chapterNumber: 2, version: 1, status: 'finalized', source: 'write', contentId: 16, wordCount: 2000, sourceDependencies: [], dependenciesStale: false, createdAt: '2026-09-18', updatedAt: '2026-09-18',
      })

      const tool = createManageDraftsTool('zh-CN', rendererAction)
      await expect(tool.execute('c14', {
        action: 'delete',
        chapter_number: 2,
        draft_id: 16,
      })).rejects.toThrow('已定稿草稿为不可变最终事实，严禁删除')
    })
  })
})
