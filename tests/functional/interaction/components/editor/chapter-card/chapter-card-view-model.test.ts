import { describe, expect, it } from 'vitest'

import type { ChapterBlueprint } from '../../../../../../src/services/blueprint-domain'
import {
  AUTO_SAVE_DELAY_MS,
  FILTER_ALL,
  FILTER_GUIDANCE,
  deriveAvailableRoles,
  deriveChapterCardCapabilities,
  filterChapterBlueprints,
  hasAnyAuthorGuidance,
  isAutoSaveSettled,
  isTocChapterActive,
  planChapterAddition,
  resolveActiveTocChapterAfterLoad,
  resolveActiveTocChapterAfterRemoval,
  resolveActiveTocChapterFromScroll,
  resolveAutoSaveLabel,
  resolveChapterEntryMode,
  resolveDisplayedAutoSaveState,
  type AutoSaveState,
} from '../../../../../../src/components/editor/chapter-card/chapter-card-view-model'

function blueprint(chapterNumber: number, overrides: Partial<ChapterBlueprint> = {}): ChapterBlueprint {
  return {
    chapterNumber,
    title: `第${chapterNumber}章标题`,
    role: '发展',
    purpose: '',
    keyEvents: '',
    characters: [],
    suspenseHook: '',
    userGuidance: '',
    notes: '',
    notesUpdatedAt: '',
    ...overrides,
  }
}

function text(zh: string, en: string): string {
  return `${zh}|${en}`
}

describe('chapter-card view model — auto save presentation', () => {
  it('promotes an idle auto-save state to pending only while dirty chapters exist', () => {
    expect(resolveDisplayedAutoSaveState('idle', 2)).toBe('pending')
    expect(resolveDisplayedAutoSaveState('idle', 0)).toBe('idle')
    expect(resolveDisplayedAutoSaveState('saved', 3)).toBe('saved')
    expect(resolveDisplayedAutoSaveState('pending', 0)).toBe('pending')
    expect(resolveDisplayedAutoSaveState('saving', 1)).toBe('saving')
    expect(resolveDisplayedAutoSaveState('error', 1)).toBe('error')
  })

  it.each<[AutoSaveState, string]>([
    ['idle', '已自动保存|Saved automatically'],
    ['saved', '已自动保存|Saved automatically'],
    ['pending', '待保存|Unsaved'],
    ['saving', '保存中…|Saving…'],
    ['error', '保存失败|Save failed'],
  ])('maps %s to its bilingual label', (state, expected) => {
    expect(resolveAutoSaveLabel(state, text)).toBe(expected)
  })

  it('shows the settled check only for saved and idle states', () => {
    expect(isAutoSaveSettled('idle')).toBe(true)
    expect(isAutoSaveSettled('saved')).toBe(true)
    expect(isAutoSaveSettled('pending')).toBe(false)
    expect(isAutoSaveSettled('saving')).toBe(false)
    expect(isAutoSaveSettled('error')).toBe(false)
  })

  it('keeps the auto-save delay and filter sentinels stable', () => {
    expect(AUTO_SAVE_DELAY_MS).toBe(700)
    expect(FILTER_ALL).toBe('all')
    expect(FILTER_GUIDANCE).toBe('guidance')
  })
})

describe('chapter-card view model — role and guidance derivation', () => {
  it('orders known roles by the ledger role order, then appends custom roles by first appearance', () => {
    const blueprints = [
      blueprint(1, { role: '番外' }),
      blueprint(2, { role: '高潮' }),
      blueprint(3, { role: '开端' }),
      blueprint(4, { role: '伏笔' }),
      blueprint(5, { role: '' }),
      blueprint(6, { role: '发展' }),
      blueprint(7, { role: '伏笔' }),
      blueprint(8, { role: '番外' }),
    ]

    expect(deriveAvailableRoles(blueprints)).toEqual(['开端', '发展', '高潮', '番外', '伏笔'])
  })

  it('returns an empty list when no blueprint carries a role', () => {
    expect(deriveAvailableRoles([])).toEqual([])
    expect(deriveAvailableRoles([blueprint(1, { role: '' })])).toEqual([])
  })

  it('detects author guidance only from non-blank userGuidance', () => {
    expect(hasAnyAuthorGuidance([])).toBe(false)
    expect(hasAnyAuthorGuidance([blueprint(1, { userGuidance: '   \n\t ' })])).toBe(false)
    expect(hasAnyAuthorGuidance([
      blueprint(1, { userGuidance: ' ' }),
      blueprint(2, { userGuidance: '强化低心率' }),
    ])).toBe(true)
  })
})

describe('chapter-card view model — filtering', () => {
  const blueprints = [
    blueprint(1, {
      title: 'Heartbeat Stops',
      role: '开端',
      purpose: ' incubation 目标 ',
      keyEvents: '急救室心跳拉平',
      characters: ['陆沉', 'Zhao Mang'],
      suspenseHook: '骨骼摩擦声',
      userGuidance: '',
      notes: '仅归档备注出现的关键字',
    }),
    blueprint(2, {
      title: '别过来，我害怕',
      role: '高潮',
      purpose: '完成首次反杀立威。',
      keyEvents: '诱导赵莽触发规则',
      characters: ['林萍'],
      suspenseHook: '门缝底下多了一双纸鞋。',
      userGuidance: '强化精密动作，全程保持低心率。',
    }),
    blueprint(10, {
      title: '第十章的黎明',
      role: '发展',
      purpose: '',
      keyEvents: '',
      characters: [],
      suspenseHook: '',
      userGuidance: '   ',
    }),
  ]

  it('keeps every blueprint for the all sentinel and empty query', () => {
    expect(filterChapterBlueprints(blueprints, { roleFilter: FILTER_ALL, searchQuery: '' }))
      .toEqual(blueprints)
    expect(filterChapterBlueprints(blueprints, { roleFilter: FILTER_ALL, searchQuery: '   ' }))
      .toEqual(blueprints)
  })

  it('filters by exact role and only keeps non-blank guidance chapters for the guidance sentinel', () => {
    expect(filterChapterBlueprints(blueprints, { roleFilter: '高潮', searchQuery: '' })
      .map(item => item.chapterNumber)).toEqual([2])
    expect(filterChapterBlueprints(blueprints, { roleFilter: FILTER_GUIDANCE, searchQuery: '' })
      .map(item => item.chapterNumber)).toEqual([2])
  })

  it('searches chapter number, title, purpose, key events, hook, and cast case-insensitively with trimming', () => {
    expect(filterChapterBlueprints(blueprints, { roleFilter: FILTER_ALL, searchQuery: '  HEARTBEAT ' })
      .map(item => item.chapterNumber)).toEqual([1])
    expect(filterChapterBlueprints(blueprints, { roleFilter: FILTER_ALL, searchQuery: 'zhao mang' })
      .map(item => item.chapterNumber)).toEqual([1])
    expect(filterChapterBlueprints(blueprints, { roleFilter: FILTER_ALL, searchQuery: '骨骼' })
      .map(item => item.chapterNumber)).toEqual([1])
    expect(filterChapterBlueprints(blueprints, { roleFilter: FILTER_ALL, searchQuery: '纸鞋' })
      .map(item => item.chapterNumber)).toEqual([2])
    // 章节号按字符串包含匹配：'1' 命中第 1 章与第 10 章。
    expect(filterChapterBlueprints(blueprints, { roleFilter: FILTER_ALL, searchQuery: '1' })
      .map(item => item.chapterNumber)).toEqual([1, 10])
    // 原始搜索范围不包含备注、作者微操、角色定位与章节号整词以外的字段。
    expect(filterChapterBlueprints(blueprints, { roleFilter: FILTER_ALL, searchQuery: '仅归档备注' }))
      .toEqual([])
    expect(filterChapterBlueprints(blueprints, { roleFilter: FILTER_ALL, searchQuery: '强化精密' }))
      .toEqual([])
    expect(filterChapterBlueprints(blueprints, { roleFilter: FILTER_ALL, searchQuery: '不存在的关键字' }))
      .toEqual([])
  })

  it('combines role/guidance filtering with search', () => {
    expect(filterChapterBlueprints(blueprints, { roleFilter: '高潮', searchQuery: '反杀' })
      .map(item => item.chapterNumber)).toEqual([2])
    expect(filterChapterBlueprints(blueprints, { roleFilter: '高潮', searchQuery: '心跳' }))
      .toEqual([])
    expect(filterChapterBlueprints(blueprints, { roleFilter: FILTER_GUIDANCE, searchQuery: '反杀' })
      .map(item => item.chapterNumber)).toEqual([2])
    // 搜索不扫描作者微操字段：微操内容存在但关键词只出现在微操里时不会命中。
    expect(filterChapterBlueprints(blueprints, { roleFilter: FILTER_GUIDANCE, searchQuery: '低心率' }))
      .toEqual([])
    // 有微操筛选只保留 userGuidance.trim() 非空的章节；纯空白微操不会进入结果。
    expect(filterChapterBlueprints(blueprints, { roleFilter: FILTER_GUIDANCE, searchQuery: '第十章' }))
      .toEqual([])
  })

  it('does not mutate the input blueprint array', () => {
    const input = [blueprint(2, { role: '高潮' }), blueprint(1, { role: '开端' })]
    const snapshot = input.map(item => ({ ...item }))
    const result = filterChapterBlueprints(input, { roleFilter: FILTER_ALL, searchQuery: '' })

    expect(result).toEqual(input)
    expect(input).toEqual(snapshot)
  })
})

describe('chapter-card view model — presentation state', () => {
  it('lets inline editing override density only for the editing chapter', () => {
    expect(resolveChapterEntryMode(2, 'read', 2)).toBe('edit')
    expect(resolveChapterEntryMode(2, 'compact', 2)).toBe('edit')
    expect(resolveChapterEntryMode(2, 'read', 1)).toBe('read')
    expect(resolveChapterEntryMode(2, 'compact', 1)).toBe('compact')
    expect(resolveChapterEntryMode(null, 'read', 2)).toBe('read')
    expect(resolveChapterEntryMode(null, 'compact', 2)).toBe('compact')
  })

  it('highlights the selected TOC chapter, otherwise falling back to the first visible chapter', () => {
    expect(isTocChapterActive(2, 2, 1)).toBe(true)
    expect(isTocChapterActive(2, 1, 1)).toBe(false)
    expect(isTocChapterActive(null, 1, 1)).toBe(true)
    expect(isTocChapterActive(null, 2, 1)).toBe(false)
  })

  it('keeps an existing TOC selection after reload and falls back to the first chapter otherwise', () => {
    const chapters = [blueprint(1), blueprint(3), blueprint(5)]

    expect(resolveActiveTocChapterAfterLoad(3, chapters)).toBe(3)
    expect(resolveActiveTocChapterAfterLoad(2, chapters)).toBe(1)
    expect(resolveActiveTocChapterAfterLoad(null, chapters)).toBe(1)
    expect(resolveActiveTocChapterAfterLoad(4, [])).toBe(4)
    expect(resolveActiveTocChapterAfterLoad(null, [])).toBeNull()
  })

  it('falls back to the first remaining chapter only when the removed chapter was active', () => {
    const remaining = [blueprint(2), blueprint(4)]

    expect(resolveActiveTocChapterAfterRemoval(1, 1, remaining)).toBe(2)
    expect(resolveActiveTocChapterAfterRemoval(4, 4, remaining)).toBe(2)
    expect(resolveActiveTocChapterAfterRemoval(2, 4, remaining)).toBe(2)
    expect(resolveActiveTocChapterAfterRemoval(null, 1, remaining)).toBeNull()
    expect(resolveActiveTocChapterAfterRemoval(1, 1, [])).toBeNull()
  })
})

describe('chapter-card view model — scroll spy', () => {
  const bounds = { firstChapterNumber: 1, lastChapterNumber: 5 }

  it('picks the last entry whose top reached the anchor threshold', () => {
    const entries = [
      { chapterNumber: 1, top: 100 },
      { chapterNumber: 2, top: 250 },
      { chapterNumber: 3, top: 400 },
      { chapterNumber: 4, top: 520 },
      { chapterNumber: 5, top: 700 },
    ]
    const metrics = {
      threshold: 350,
      scrollTop: 0,
      clientHeight: 800,
      scrollHeight: 2000,
    }

    expect(resolveActiveTocChapterFromScroll(entries, bounds, metrics)).toBe(2)
  })

  it('includes an entry whose top is exactly at the threshold', () => {
    const entries = [
      { chapterNumber: 1, top: 90 },
      { chapterNumber: 2, top: 350 },
      { chapterNumber: 3, top: 351 },
    ]

    expect(resolveActiveTocChapterFromScroll(entries, bounds, {
      threshold: 350,
      scrollTop: 0,
      clientHeight: 800,
      scrollHeight: 2000,
    })).toBe(2)
  })

  it('falls back to the first visible chapter when no entry is mounted or crossed yet', () => {
    expect(resolveActiveTocChapterFromScroll([], bounds, {
      threshold: 350,
      scrollTop: 0,
      clientHeight: 800,
      scrollHeight: 2000,
    })).toBe(1)
    expect(resolveActiveTocChapterFromScroll(
      [{ chapterNumber: 3, top: 600 }],
      { firstChapterNumber: 2, lastChapterNumber: 5 },
      { threshold: 350, scrollTop: 0, clientHeight: 800, scrollHeight: 2000 },
    )).toBe(2)
  })

  it('forces the last visible chapter within 24px of the bottom', () => {
    const localBounds = { firstChapterNumber: 1, lastChapterNumber: 3 }
    const entries = [
      { chapterNumber: 1, top: 0 },
      { chapterNumber: 2, top: 200 },
      { chapterNumber: 3, top: 400 },
    ]
    const base = { threshold: 350, clientHeight: 800, scrollHeight: 2000 }

    expect(resolveActiveTocChapterFromScroll(entries, localBounds, {
      ...base,
      scrollTop: 1200,
    })).toBe(3)
    // scrollTop + clientHeight 恰好等于 scrollHeight - 24 时已触底。
    expect(resolveActiveTocChapterFromScroll(entries, localBounds, {
      ...base,
      scrollTop: 1176,
    })).toBe(3)
    expect(resolveActiveTocChapterFromScroll(entries, localBounds, {
      ...base,
      scrollTop: 1175,
    })).toBe(2)
  })
})

describe('chapter-card view model — authoritative chapter addition', () => {
  it('reports no plan when the authoritative next chapter is unavailable', () => {
    expect(planChapterAddition([blueprint(1)], null)).toBeNull()
    expect(planChapterAddition([], null)).toBeNull()
  })

  it('uses the authoritative next chapter when no blueprint for it exists', () => {
    expect(planChapterAddition([], 10)).toEqual({
      chapterNumber: 10,
      nextWriteChapter: 10,
      authoritativeBlueprintExists: false,
    })
    expect(planChapterAddition([blueprint(1), blueprint(2)], 10)).toEqual({
      chapterNumber: 10,
      nextWriteChapter: 10,
      authoritativeBlueprintExists: false,
    })
  })

  it('appends after the blueprint maximum when the authoritative next blueprint already exists', () => {
    expect(planChapterAddition([blueprint(10)], 10)).toEqual({
      chapterNumber: 11,
      nextWriteChapter: 10,
      authoritativeBlueprintExists: true,
    })
    expect(planChapterAddition([blueprint(11), blueprint(10), blueprint(12)], 10)).toEqual({
      chapterNumber: 13,
      nextWriteChapter: 10,
      authoritativeBlueprintExists: true,
    })
  })

  it('keeps the authoritative chapter as the writing entry even when appending after a higher existing maximum', () => {
    expect(planChapterAddition([blueprint(10), blueprint(11)], 10)).toMatchObject({
      chapterNumber: 12,
      nextWriteChapter: 10,
      authoritativeBlueprintExists: true,
    })
  })

  it('uses a missing authoritative next chapter even when other higher chapters exist', () => {
    expect(planChapterAddition([blueprint(10), blueprint(11), blueprint(20)], 12)).toEqual({
      chapterNumber: 12,
      nextWriteChapter: 12,
      authoritativeBlueprintExists: false,
    })
  })
})

describe('chapter-card view model — action availability', () => {
  const ready = {
    projectDataReady: true,
    authorityError: null as string | null,
    nextWriteChapter: 10 as number | null,
    blueprintCount: 2,
    saving: false,
  }

  it('enables planning, creating, and clearing when project data and authority are ready', () => {
    expect(deriveChapterCardCapabilities(ready)).toEqual({
      canPlanBlueprints: true,
      canAddChapter: true,
      canClearAllBlueprints: true,
    })
  })

  it('disables every action until project data is ready', () => {
    expect(deriveChapterCardCapabilities({ ...ready, projectDataReady: false })).toEqual({
      canPlanBlueprints: false,
      canAddChapter: false,
      canClearAllBlueprints: false,
    })
  })

  it('blocks planning and creating on authority errors while leaving clear-all governed by data/saving/count', () => {
    expect(deriveChapterCardCapabilities({ ...ready, authorityError: '第 3 章存在重复记录' }))
      .toEqual({
        canPlanBlueprints: false,
        canAddChapter: false,
        canClearAllBlueprints: true,
      })
    expect(deriveChapterCardCapabilities({ ...ready, authorityError: '' })).toEqual({
      canPlanBlueprints: true,
      canAddChapter: true,
      canClearAllBlueprints: true,
    })
  })

  it('requires an authoritative next chapter to create manually', () => {
    expect(deriveChapterCardCapabilities({ ...ready, nextWriteChapter: null }))
      .toMatchObject({
        canPlanBlueprints: true,
        canAddChapter: false,
        canClearAllBlueprints: true,
      })
  })

  it('requires visible blueprints and no in-flight save to clear all', () => {
    expect(deriveChapterCardCapabilities({ ...ready, blueprintCount: 0 }))
      .toMatchObject({ canClearAllBlueprints: false, canPlanBlueprints: true })
    expect(deriveChapterCardCapabilities({ ...ready, saving: true }))
      .toEqual({
        canPlanBlueprints: true,
        canAddChapter: true,
        canClearAllBlueprints: false,
      })
  })
})
