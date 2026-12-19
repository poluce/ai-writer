import { describe, expect, it } from 'vitest'

import {
  applyCapturedFinalizationTabs,
  applyManuscriptPublishedTabs,
  buildAnnotationScopeKey,
  buildDraftEditorMeta,
  buildDraftSaveSnapshot,
  buildHistoryView,
  canSaveDraftTab,
  draftChapterDir,
  draftStatusColor,
  formatDraftStatusLabel,
  hasActiveChapterFinalizeRun,
  isReadonlyDraftStatus,
  isViewingHistory,
  resolveChapterTitleFromBlueprints,
  resolveDraftEditorViewState,
  resolveDraftSaveTarget,
  resolveDraftStatus,
  resolveFinalizationDraftTab,
  toDraftVersionOptions,
  withDraftStatus,
} from '../../../../../../src/components/editor/draft-editor/draft-editor-model'
import type { DraftMeta } from '../../../../../../src/services/draft-index'
import type { EditorTab } from '../../../../../../src/shared/contracts/editor-tab'
import type { DraftStatus } from '../../../../../../src/shared/draft-status'

function makeMeta(overrides: Partial<DraftMeta> = {}): DraftMeta {
  return {
    id: 7,
    chapterNumber: 1,
    version: 1,
    status: 'draft',
    createdAt: '2026-09-01T00:00:00.000Z',
    updatedAt: '2026-09-02T00:00:00.000Z',
    source: 'write',
    filePath: 'vela://draft/7',
    fileName: 'draft_v1.md',
    ...overrides,
  }
}

function makeTab(overrides: Partial<EditorTab> = {}): EditorTab {
  return {
    id: 'draft-tab',
    name: 'Chapter 1',
    type: 'chapter',
    projectKey: 'C:\\novels\\project',
    content: '正文',
    dirty: false,
    contentRevision: 0,
    ...overrides,
  }
}

function makeEditorMeta(overrides: Partial<DraftMeta> = {}) {
  return buildDraftEditorMeta(makeMeta(overrides), { filePath: 'vela://draft/7' })
}

const both = (zhCN: string, enUS: string) => `${zhCN}|${enUS}`

describe('draft-editor metadata model', () => {
  it('resolves the chapter title from thumbnails only when the chapter matches', () => {
    const blueprints = [
      { chapterNumber: 1, title: '开端' },
      { chapterNumber: 2, title: '转折' },
    ]
    expect(resolveChapterTitleFromBlueprints(blueprints, 1)).toBe('开端')
    expect(resolveChapterTitleFromBlueprints(blueprints, 2)).toBe('转折')
    expect(resolveChapterTitleFromBlueprints(blueprints, 3)).toBeUndefined()
    expect(resolveChapterTitleFromBlueprints([{ chapterNumber: 4 }], 4)).toBeUndefined()
    expect(resolveChapterTitleFromBlueprints({ not: 'an array' }, 1)).toBeUndefined()
    expect(resolveChapterTitleFromBlueprints(null, 1)).toBeUndefined()
  })

  it('builds display metadata from the loaded draft without mutating it', () => {
    const meta = makeMeta({ chapterTitle: '旧标题', version: 3 })
    const result = buildDraftEditorMeta(meta, { filePath: 'vela://draft/7', chapterTitle: '蓝图标题' })

    expect(result).toMatchObject({
      id: 7,
      chapterNumber: 1,
      version: 3,
      status: 'draft',
      chapterTitle: '蓝图标题',
      filePath: 'vela://draft/7',
      fileName: 'v3',
      createdAt: '2026-09-02T00:00:00.000Z',
    })
    expect(meta.fileName).toBe('draft_v1.md')
    expect(meta.filePath).toBe('vela://draft/7')

    // 编辑器展示的标题只信蓝图；蓝图缺失时保留旧行为（显示未命名）。
    const withoutTitle = buildDraftEditorMeta(meta, { filePath: 'vela://draft/7' })
    expect(withoutTitle.chapterTitle).toBeUndefined()

    const withoutUpdate = makeMeta({ createdAt: '2026-09-01T00:00:00.000Z', updatedAt: undefined })
    expect(buildDraftEditorMeta(withoutUpdate, { filePath: 'vela://draft/7' }).createdAt)
      .toBe('2026-09-01T00:00:00.000Z')
  })

  it('sorts versions newest-first and normalizes missing statuses to draft', () => {
    const input = [
      { id: 11, version: 1, status: 'draft' },
      { id: 13, version: 3, status: 'finalized' },
      { id: 12, version: 2, status: null },
      { id: 14, version: 4 },
    ]
    expect(toDraftVersionOptions(input)).toEqual([
      { id: 14, version: 4, status: 'draft' },
      { id: 13, version: 3, status: 'finalized' },
      { id: 12, version: 2, status: 'draft' },
      { id: 11, version: 1, status: 'draft' },
    ])
    expect(input.map(entry => entry.id)).toEqual([11, 13, 12, 14])
    expect(toDraftVersionOptions([])).toEqual([])
  })

  it('derives status with the tab taking precedence over loaded metadata', () => {
    expect(resolveDraftStatus(undefined, undefined)).toBe('draft')
    expect(resolveDraftStatus('reviewed', 'finalized')).toBe('reviewed')
    expect(resolveDraftStatus(undefined, 'archived')).toBe('archived')
    expect(resolveDraftStatus('draft', 'reviewed')).toBe('draft')

    expect(isReadonlyDraftStatus('finalized')).toBe(true)
    expect(isReadonlyDraftStatus('archived')).toBe(true)
    expect(isReadonlyDraftStatus('reviewed')).toBe(false)
    expect(isReadonlyDraftStatus('draft')).toBe(false)
  })

  it('localizes known statuses and keeps historical fallbacks for unknown or missing ones', () => {
    expect(formatDraftStatusLabel('draft', both)).toBe('草稿|Draft')
    expect(formatDraftStatusLabel('revised', both)).toBe('已修稿|Revised')
    expect(formatDraftStatusLabel('reviewed', both)).toBe('已审稿|Reviewed')
    expect(formatDraftStatusLabel('finalized', both)).toBe('已定稿|Finalized')
    expect(formatDraftStatusLabel('archived', both)).toBe('已归档|Archived')
    expect(formatDraftStatusLabel('legacy', both)).toBe('legacy|legacy')
    expect(formatDraftStatusLabel(undefined, both)).toBe('draft|draft')
    expect(formatDraftStatusLabel(null, both)).toBe('draft|draft')

    expect(draftStatusColor('draft')).toBe('var(--color-text-muted)')
    expect(draftStatusColor('reviewed')).toBe('var(--color-category-review-text)')
    expect(draftStatusColor('finalized')).toBe('var(--color-success-text)')
    expect(draftStatusColor('archived')).toBe('var(--color-text-muted)')
    expect(draftStatusColor('unknown' as DraftStatus)).toBe('var(--color-text-muted)')
  })
})

describe('draft-editor save and snapshot reducers', () => {
  it('routes vela draft and manuscript paths to the database and everything else to files', () => {
    expect(resolveDraftSaveTarget('vela://draft/7')).toEqual({ transport: 'database', draftId: 7 })
    expect(resolveDraftSaveTarget('vela://manuscript/12')).toEqual({ transport: 'database', draftId: 12 })
    expect(resolveDraftSaveTarget('C:\\novels\\draft\\ch1.md')).toEqual({ transport: 'file' })
    expect(resolveDraftSaveTarget('vela://revision/3')).toEqual({ transport: 'file' })
  })

  it('builds save snapshots from the tab content and revision with fallbacks', () => {
    expect(buildDraftSaveSnapshot({ content: '屏幕正文', contentRevision: 4 }, '回退正文'))
      .toEqual({ content: '屏幕正文', contentRevision: 4 })
    expect(buildDraftSaveSnapshot({ content: undefined, contentRevision: undefined }, '回退正文'))
      .toEqual({ content: '回退正文', contentRevision: 0 })
    expect(buildDraftSaveSnapshot(undefined, '回退正文'))
      .toEqual({ content: '回退正文', contentRevision: 0 })
  })

  it('refuses to save finalized/archived targets from either the tab or loaded metadata', () => {
    const editableTab = makeTab({ draftStatus: 'draft' })
    expect(canSaveDraftTab(editableTab, 'draft')).toBe(true)
    expect(canSaveDraftTab(editableTab, 'reviewed')).toBe(true)
    expect(canSaveDraftTab(undefined, 'draft')).toBe(false)
    expect(canSaveDraftTab(makeTab({ draftStatus: 'finalized' }), 'draft')).toBe(false)
    expect(canSaveDraftTab(makeTab({ draftStatus: 'archived' }), 'reviewed')).toBe(false)
    expect(canSaveDraftTab(editableTab, 'finalized')).toBe(false)
    expect(canSaveDraftTab(editableTab, 'archived')).toBe(false)
  })

  it('completes missing finalization identity from metadata without mutating the tab', () => {
    const meta = makeEditorMeta({ id: 7, chapterNumber: 3 })
    const legacyTab = makeTab({
      draftId: undefined,
      chapterNumber: undefined,
      content: undefined,
      dirty: true,
    })
    const resolved = resolveFinalizationDraftTab(legacyTab, meta, '编辑器可见正文')

    expect(resolved).toMatchObject({
      id: legacyTab.id,
      draftId: 7,
      chapterNumber: 3,
      content: '编辑器可见正文',
      dirty: true,
    })
    expect(legacyTab.draftId).toBeUndefined()
    expect(legacyTab.content).toBeUndefined()

    const explicitTab = makeTab({ draftId: 9, chapterNumber: 4, content: '已有正文' })
    expect(resolveFinalizationDraftTab(explicitTab, meta, '编辑器可见正文')).toMatchObject({
      draftId: 9,
      chapterNumber: 4,
      content: '已有正文',
    })
  })

  it('writes captured finalization identity back only to the matching clean target', () => {
    const conflict = { finalizationId: 'old-finalization', publicationStatus: 'pending' as const }
    const target = makeTab({
      id: 'tab-a',
      projectKey: 'proj',
      draftId: 1,
      chapterNumber: 1,
      finalizationConflict: conflict,
      content: '保留正文',
    })
    const otherTab = makeTab({ id: 'tab-b', projectKey: 'proj', draftId: 2, chapterNumber: 2 })
    const otherProjectTab = makeTab({ id: 'tab-a', projectKey: 'other', draftId: 1, chapterNumber: 1 })
    const tabs = [target, otherTab, otherProjectTab]

    const next = applyCapturedFinalizationTabs(tabs, {
      tabId: 'tab-a',
      projectPath: 'proj',
      draftId: 7,
      chapterNumber: 3,
    })

    expect(next[0]).toMatchObject({
      id: 'tab-a',
      projectKey: 'proj',
      draftId: 7,
      chapterNumber: 3,
      content: '保留正文',
    })
    expect('finalizationConflict' in next[0]).toBe(true)
    expect(next[0].finalizationConflict).toBeUndefined()
    expect(next[1]).toBe(otherTab)
    expect(next[2]).toBe(otherProjectTab)
    expect(target.finalizationConflict).toBe(conflict)
    expect(target.draftId).toBe(1)
  })

  it('marks only the matching pending publication tab as published', () => {
    const target = makeTab({
      id: 'tab-a',
      projectKey: 'proj',
      finalizationId: 'final-1',
      finalizationPublication: 'pending',
    })
    const otherFinalization = makeTab({
      id: 'tab-a',
      projectKey: 'proj',
      finalizationId: 'final-2',
      finalizationPublication: 'pending',
    })
    const otherProject = makeTab({
      id: 'tab-a',
      projectKey: 'other',
      finalizationId: 'final-1',
      finalizationPublication: 'pending',
    })

    const next = applyManuscriptPublishedTabs(
      [target, otherFinalization, otherProject],
      { tabId: 'tab-a', projectKey: 'proj', finalizationId: 'final-1' },
    )

    expect(next[0].finalizationPublication).toBe('published')
    expect(next[1]).toBe(otherFinalization)
    expect(next[2]).toBe(otherProject)
    expect(target.finalizationPublication).toBe('pending')
  })

  it('updates merged metadata status immutably and leaves null metadata alone', () => {
    const meta = makeEditorMeta()
    const revised = withDraftStatus(meta, 'revised')
    expect(revised?.status).toBe('revised')
    expect(revised?.id).toBe(meta.id)
    expect(revised?.filePath).toBe(meta.filePath)
    expect(meta.status).toBe('draft')
    expect(withDraftStatus(null, 'revised')).toBeNull()
    expect(draftChapterDir(5)).toBe('vela://draft/ch5')
  })
})

describe('draft-editor history and view state', () => {
  it('maps a loaded full draft into a history view for the current file', () => {
    const historyView = buildHistoryView('vela://draft/9', {
      id: 9,
      version: 2,
      status: 'reviewed',
      content: '历史正文',
    })
    expect(historyView).toEqual({
      filePath: 'vela://draft/9',
      id: 9,
      version: 2,
      status: 'reviewed',
      content: '历史正文',
    })
    expect(isViewingHistory(historyView, 'vela://draft/9')).toBe(true)
    expect(isViewingHistory(historyView, 'vela://draft/8')).toBe(false)
    expect(isViewingHistory(null, 'vela://draft/9')).toBe(false)
  })

  it('derives read-only history display state and keeps editable access rules', () => {
    const meta = makeEditorMeta({ version: 2 })
    const latest = resolveDraftEditorViewState({
      meta,
      historyView: null,
      filePath: 'vela://draft/7',
      charCount: 123,
      isReadonly: false,
      isChapterBusy: false,
    })
    expect(latest).toEqual({
      viewingHistory: false,
      displayVersion: 2,
      displayCharCount: 123,
      canEditCurrent: true,
    })

    const historyView = buildHistoryView('vela://draft/7', {
      id: 9,
      version: 3,
      status: 'draft',
      content: '历史正文 123',
    })
    const viewing = resolveDraftEditorViewState({
      meta,
      historyView,
      filePath: 'vela://draft/7',
      charCount: 123,
      isReadonly: false,
      isChapterBusy: false,
    })
    expect(viewing.viewingHistory).toBe(true)
    expect(viewing.displayVersion).toBe(3)
    expect(viewing.displayCharCount).toBe(7)
    expect(viewing.canEditCurrent).toBe(false)

    // 历史视图仍记着另一个文件时不算在查看历史，但版本号沿用既有展示规则。
    const otherFile = resolveDraftEditorViewState({
      meta,
      historyView,
      filePath: 'vela://draft/8',
      charCount: 123,
      isReadonly: false,
      isChapterBusy: false,
    })
    expect(otherFile.viewingHistory).toBe(false)
    expect(otherFile.displayVersion).toBe(3)
    expect(otherFile.displayCharCount).toBe(123)
    expect(otherFile.canEditCurrent).toBe(true)

    const readonly = resolveDraftEditorViewState({
      meta,
      historyView: null,
      filePath: 'vela://draft/7',
      charCount: 123,
      isReadonly: true,
      isChapterBusy: false,
    })
    expect(readonly.canEditCurrent).toBe(false)

    const busy = resolveDraftEditorViewState({
      meta,
      historyView: null,
      filePath: 'vela://draft/7',
      charCount: 123,
      isReadonly: false,
      isChapterBusy: true,
    })
    expect(busy.canEditCurrent).toBe(false)
  })

  it('keys annotations by project and draft so stale chapter rows cannot leak', () => {
    expect(buildAnnotationScopeKey('C:\\novels\\a', 7)).toBe('C:\\novels\\a\u00007')
    expect(buildAnnotationScopeKey('C:\\novels\\a', undefined)).toBeNull()
    expect(buildAnnotationScopeKey('C:\\novels\\a', 0)).toBeNull()
  })

  it('matches active chapter finalization runs by project, type and both title forms', () => {
    const runs = [
      { projectPath: 'proj', type: 'chapter_finalize', title: '定稿 第3章 开端' },
    ]
    expect(hasActiveChapterFinalizeRun(runs, 'proj', 3)).toBe(true)
    expect(hasActiveChapterFinalizeRun(
      [{ projectPath: 'proj', type: 'chapter_finalize', title: '第 3 章 定稿' }],
      'proj',
      3,
    )).toBe(true)
    expect(hasActiveChapterFinalizeRun(runs, 'other', 3)).toBe(false)
    expect(hasActiveChapterFinalizeRun(
      [{ projectPath: 'proj', type: 'outline', title: '第3章 大纲' }],
      'proj',
      3,
    )).toBe(false)
    expect(hasActiveChapterFinalizeRun(runs, 'proj', 4)).toBe(false)
    expect(hasActiveChapterFinalizeRun(runs, 'proj', undefined)).toBe(false)
    expect(hasActiveChapterFinalizeRun([], 'proj', 3)).toBe(false)
  })
})
