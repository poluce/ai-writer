import { describe, expect, it } from 'vitest'

import {
  formatDraftParagraphLocateFailure,
  locateDraftParagraph,
  splitDraftParagraphs,
} from '../../../../src/shared/draft-paragraphs'

describe('草稿段落拆分与定位', () => {
  it('每个非空行算一段，空行不计入序号', () => {
    const paragraphs = splitDraftParagraphs('第一段\n\n第二段\n第三段')
    expect(paragraphs.map(item => item.text)).toEqual(['第一段', '第二段', '第三段'])
    expect(paragraphs.map(item => item.index)).toEqual([1, 2, 3])
  })

  it('用唯一原文摘录定位到对应段落', () => {
    const result = locateDraftParagraph('风停了。\n他推开门。\n灯还亮着。', { quote: '他推开门。' })
    expect(result).toEqual({
      ok: true,
      paragraph: expect.objectContaining({ index: 2, text: '他推开门。' }),
    })
  })

  it('原文找不到时给出具体原因', () => {
    const result = locateDraftParagraph('只有这一段。', { quote: '没有这句话' })
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(formatDraftParagraphLocateFailure(result.failure, 'zh-CN')).toContain('找不到这段原文')
  })

  it('原文重复出现时列出重复位置', () => {
    const result = locateDraftParagraph('他走了。\n她留下。\n他走了。', { quote: '他走了。' })
    expect(result.ok).toBe(false)
    if (result.ok) return
    const message = formatDraftParagraphLocateFailure(result.failure, 'zh-CN')
    expect(message).toContain('出现了 2 次')
    expect(message).toContain('第 1 段')
    expect(message).toContain('第 3 段')
  })

  it('段落序号超出范围时说明本章共有多少段', () => {
    const result = locateDraftParagraph('一段\n二段', { paragraphIndex: 5 })
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(formatDraftParagraphLocateFailure(result.failure, 'zh-CN')).toContain('共有 2 段')
  })

  it('同时给出摘录和序号时，摘录必须落在该段内', () => {
    const result = locateDraftParagraph('一段\n二段', { quote: '一段', paragraphIndex: 2 })
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(formatDraftParagraphLocateFailure(result.failure, 'zh-CN')).toContain('不在第 2 段内')
  })
})
