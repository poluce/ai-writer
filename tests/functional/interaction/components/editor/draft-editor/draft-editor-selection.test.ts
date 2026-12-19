import { describe, expect, it } from 'vitest'

import {
  CITATION_QUOTE_SNIPPET_LENGTH,
  buildReviewPrompt,
  createDefaultReviewDimensions,
  formatCitationAddedToast,
  formatCitationQuoteSnippet,
  selectedReviewDimensionKeys,
  toggleReviewDimension,
} from '../../../../../../src/components/editor/draft-editor/draft-editor-selection'
import { REVIEW_DIMENSION_KEYS } from '../../../../../../src/shared/review-dimensions'

const zh = (zhCN: string) => zhCN
const en = (_zhCN: string, enUS: string) => enUS

describe('draft-editor citation text', () => {
  it('truncates long quotes to 24 characters with a single ellipsis', () => {
    expect(CITATION_QUOTE_SNIPPET_LENGTH).toBe(24)
    expect(formatCitationQuoteSnippet('')).toBe('')
    expect(formatCitationQuoteSnippet('短引文')).toBe('短引文')
    expect(formatCitationQuoteSnippet('a'.repeat(24))).toBe('a'.repeat(24))
    expect(formatCitationQuoteSnippet('a'.repeat(25))).toBe(`${'a'.repeat(24)}…`)
    expect(formatCitationQuoteSnippet('开头'.repeat(13))).toBe(`${'开头'.repeat(12)}…`)
  })

  it('builds the added-to-assistant toast in both languages', () => {
    expect(formatCitationAddedToast('短引文', zh)).toBe('已添加到助手输入框（短引文）')
    expect(formatCitationAddedToast('short quote', en)).toBe('Added to the assistant (short quote)')
    expect(formatCitationAddedToast('a'.repeat(25), zh))
      .toBe(`已添加到助手输入框（${'a'.repeat(24)}…）`)
    expect(formatCitationAddedToast('b'.repeat(30), en))
      .toBe(`Added to the assistant (${'b'.repeat(24)}…)`)
  })
})

describe('draft-editor review dimension selection', () => {
  it('defaults every canonical review dimension to selected in a fresh record', () => {
    const dims = createDefaultReviewDimensions()
    expect(dims).toEqual({
      continuity: true,
      logic: true,
      character: true,
      foreshadow: true,
    })
    expect(Object.keys(dims)).toEqual([...REVIEW_DIMENSION_KEYS])
    expect(createDefaultReviewDimensions()).not.toBe(dims)
  })

  it('toggles without mutating the previous selection', () => {
    const initial = createDefaultReviewDimensions()
    const toggled = toggleReviewDimension(initial, 'logic')
    expect(toggled).toEqual({
      continuity: true,
      logic: false,
      character: true,
      foreshadow: true,
    })
    expect(initial.logic).toBe(true)
    expect(toggleReviewDimension(toggled, 'logic')).toEqual(initial)
  })

  it('returns selected keys in the canonical shared order regardless of record insertion order', () => {
    expect(selectedReviewDimensionKeys(createDefaultReviewDimensions())).toEqual([...REVIEW_DIMENSION_KEYS])
    expect(selectedReviewDimensionKeys({
      foreshadow: true,
      character: true,
      logic: false,
      continuity: true,
    })).toEqual(['continuity', 'character', 'foreshadow'])
    expect(selectedReviewDimensionKeys({
      continuity: false,
      logic: false,
      character: false,
      foreshadow: false,
    })).toEqual([])
  })
})

describe('draft-editor review prompt', () => {
  const base = { chapterNumber: 3, chapterTitle: '初遇', draftId: 7 }

  it('builds the Chinese review handoff prompt with the selected focus', () => {
    expect(buildReviewPrompt({
      ...base,
      selectedDimensions: ['continuity', 'foreshadow'],
      locale: 'zh-CN',
      text: zh,
    })).toBe(
      '请审查第 3 章《初遇》的草稿（draft_id: 7）。先读取最新草稿、本章蓝图与已定稿的连续性事实，再逐项审查；重点检查维度：剧情连贯性、前后章节串联。每条问题引用原文，最后调用 submit_chapter_review 提交审稿报告。',
    )
  })

  it('builds the English review handoff prompt with the selected focus', () => {
    expect(buildReviewPrompt({
      ...base,
      selectedDimensions: ['logic'],
      locale: 'en-US',
      text: en,
    })).toBe(
      'Review the draft of Chapter 3 "初遇" (draft_id: 7). Read the latest draft, this chapter\'s blueprint, and finalized continuity facts first and then review it. Review focus: Story logic. Quote the draft for each issue, and finish with submit_chapter_review.',
    )
  })

  it('falls back to untitled copy and all-dimensions focus when nothing is selected', () => {
    expect(buildReviewPrompt({
      chapterNumber: 5,
      draftId: 11,
      selectedDimensions: [],
      locale: 'zh-CN',
      text: zh,
    })).toContain('请审查第 5 章《未命名》的草稿（draft_id: 11）')
    expect(buildReviewPrompt({
      chapterNumber: 5,
      draftId: 11,
      selectedDimensions: [],
      locale: 'zh-CN',
      text: zh,
    })).toContain('再逐项审查；重点检查维度：全部维度。')
    expect(buildReviewPrompt({
      chapterNumber: 5,
      draftId: 11,
      selectedDimensions: [],
      locale: 'en-US',
      text: en,
    })).toContain('Review the draft of Chapter 5 "Untitled" (draft_id: 11).')
    expect(buildReviewPrompt({
      chapterNumber: 5,
      draftId: 11,
      selectedDimensions: [],
      locale: 'en-US',
      text: en,
    })).toContain('review it. Review focus: all dimensions. Quote the draft')
  })
})
