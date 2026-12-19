import { describe, expect, it } from 'vitest'

import {
  buildFrozenDraftSource,
  classifyRevisionStaleReason,
  formatRevisionStaleReason,
  isDraftTargetTab,
  matchesCleanDraftSnapshot,
  matchesFrozenDraftSource,
} from '../../../../../../src/components/editor/draft-editor/draft-editor-source'
import type { ExpectedDraftSource } from '../../../../../../src/shared/contracts/draft'
import type { EditorTab } from '../../../../../../src/shared/contracts/editor-tab'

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

const SOURCE_DRAFT = {
  id: 7,
  chapterNumber: 3,
  version: 2,
  status: 'draft' as const,
  contentRevision: 4,
}

const EXPECTED = {
  id: 7,
  chapterNumber: 3,
  version: 2,
  status: 'draft' as const,
}

const REVISION_SOURCE: ExpectedDraftSource = {
  id: 7,
  chapterNumber: 3,
  version: 2,
  status: 'draft',
  content: '源稿正文',
}

const zh = (zhCN: string) => zhCN
const en = (_zhCN: string, enUS: string) => enUS

describe('draft-editor frozen source identity', () => {
  it('freezes draft identity from the tab, falling back to loaded metadata', () => {
    const frozen = buildFrozenDraftSource(
      { id: 7, chapterNumber: 3, version: 2, status: 'draft' },
      { draftStatus: 'reviewed', contentRevision: 5 },
    )
    expect(frozen).toEqual({
      id: 7,
      chapterNumber: 3,
      version: 2,
      status: 'reviewed',
      contentRevision: 5,
    })
    expect(Object.isFrozen(frozen)).toBe(true)

    const fallback = buildFrozenDraftSource(
      { id: 8, chapterNumber: 4, version: 1, status: 'revised' },
      { draftStatus: undefined, contentRevision: undefined },
    )
    expect(fallback).toEqual({
      id: 8,
      chapterNumber: 4,
      version: 1,
      status: 'revised',
      contentRevision: 0,
    })
  })

  it('accepts legacy tabs without a draft id but rejects a different draft identity', () => {
    expect(isDraftTargetTab(undefined, 7)).toBe(false)
    expect(isDraftTargetTab(makeTab({ draftId: undefined }), 7)).toBe(true)
    expect(isDraftTargetTab(makeTab({ draftId: 7 }), 7)).toBe(true)
    expect(isDraftTargetTab(makeTab({ draftId: 8 }), 7)).toBe(false)
  })

  it('keeps the frozen AI source valid only while body, revision and identity stay unchanged', () => {
    const tab = makeTab({
      content: '冻结正文',
      contentRevision: 4,
      draftId: 7,
      chapterNumber: 3,
      draftStatus: 'draft',
    })
    expect(matchesFrozenDraftSource(tab, '冻结正文', SOURCE_DRAFT)).toBe(true)
    expect(matchesFrozenDraftSource(undefined, '冻结正文', SOURCE_DRAFT)).toBe(false)
    expect(matchesFrozenDraftSource(makeTab({ ...tab, content: '改过的正文' }), '冻结正文', SOURCE_DRAFT)).toBe(false)
    expect(matchesFrozenDraftSource(makeTab({ ...tab, contentRevision: 3 }), '冻结正文', SOURCE_DRAFT)).toBe(false)
    expect(matchesFrozenDraftSource(makeTab({ ...tab, contentRevision: undefined }), '冻结正文', SOURCE_DRAFT)).toBe(false)
    expect(matchesFrozenDraftSource(makeTab({ ...tab, draftId: 8 }), '冻结正文', SOURCE_DRAFT)).toBe(false)
    expect(matchesFrozenDraftSource(makeTab({ ...tab, chapterNumber: 4 }), '冻结正文', SOURCE_DRAFT)).toBe(false)
    expect(matchesFrozenDraftSource(makeTab({ ...tab, draftStatus: 'reviewed' }), '冻结正文', SOURCE_DRAFT)).toBe(false)

    // 旧 Tab 可能没有身份字段：缺省不否决，但已有值必须一致。
    expect(matchesFrozenDraftSource(makeTab({
      content: '冻结正文',
      contentRevision: 4,
      draftId: undefined,
      chapterNumber: undefined,
      draftStatus: undefined,
    }), '冻结正文', SOURCE_DRAFT)).toBe(true)
  })

  it('requires a clean tab still sitting on the captured snapshot before committing merge results', () => {
    const snapshot = { content: '保存态正文', contentRevision: 2 }
    const clean = makeTab({ content: '保存态正文', contentRevision: 2, dirty: false })
    expect(matchesCleanDraftSnapshot(clean, snapshot)).toBe(true)
    expect(matchesCleanDraftSnapshot(makeTab({ ...clean, dirty: true }), snapshot)).toBe(false)
    expect(matchesCleanDraftSnapshot(makeTab({ ...clean, content: '又改了' }), snapshot)).toBe(false)
    expect(matchesCleanDraftSnapshot(makeTab({ ...clean, contentRevision: 1 }), snapshot)).toBe(false)
    expect(matchesCleanDraftSnapshot(undefined, snapshot)).toBe(false)
    expect(matchesCleanDraftSnapshot(
      makeTab({ content: '保存态正文', contentRevision: undefined, dirty: false }),
      { content: '保存态正文', contentRevision: 0 },
    )).toBe(true)
  })
})

describe('draft-editor revision source binding', () => {
  it('classifies legacy revisions without a frozen source as non-mergeable', () => {
    expect(classifyRevisionStaleReason({
      source: null,
      expected: EXPECTED,
      currentSavedContent: '源稿正文',
    })).toBe('missing-source')
    expect(classifyRevisionStaleReason({
      source: undefined,
      expected: EXPECTED,
      currentSavedContent: '源稿正文',
    })).toBe('missing-source')
  })

  it('accepts only the frozen source that still matches the current saved draft', () => {
    expect(classifyRevisionStaleReason({
      source: REVISION_SOURCE,
      expected: EXPECTED,
      currentSavedContent: '源稿正文',
    })).toBeNull()

    for (const source of [
      { ...REVISION_SOURCE, id: 8 },
      { ...REVISION_SOURCE, chapterNumber: 4 },
      { ...REVISION_SOURCE, version: 3 },
      { ...REVISION_SOURCE, status: 'reviewed' as const },
    ]) {
      expect(classifyRevisionStaleReason({
        source,
        expected: EXPECTED,
        currentSavedContent: '源稿正文',
      })).toBe('source-mismatch')
    }
    expect(classifyRevisionStaleReason({
      source: REVISION_SOURCE,
      expected: { ...EXPECTED, status: 'reviewed' },
      currentSavedContent: '源稿正文',
    })).toBe('source-mismatch')
    expect(classifyRevisionStaleReason({
      source: REVISION_SOURCE,
      expected: EXPECTED,
      currentSavedContent: '源稿正文作者后来保存的改动',
    })).toBe('source-mismatch')
  })

  it('formats stale revision reasons in both languages and leaves fresh sources unlabelled', () => {
    expect(formatRevisionStaleReason(null, zh)).toBeNull()
    expect(formatRevisionStaleReason('missing-source', zh))
      .toBe('旧修订稿缺少生成时源稿，修订仍可查看但不能合并。')
    expect(formatRevisionStaleReason('source-mismatch', zh))
      .toBe('当前草稿已不是该修订稿的生成时源稿，修订仍可查看但不能合并。')
    expect(formatRevisionStaleReason('missing-source', en))
      .toBe('This legacy revision has no generation source. It remains viewable but cannot be merged.')
    expect(formatRevisionStaleReason('source-mismatch', en))
      .toBe('The current draft no longer matches this revision’s generation source. It remains viewable but cannot be merged.')
  })
})
