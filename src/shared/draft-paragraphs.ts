/**
 * 草稿段落拆分与定位。
 *
 * 与审稿原文视图一致：每个非空行是一段；``` 围栏行本身不计入段落。
 * 段落序号对外使用从 1 开始的编号。
 */

const CODE_FENCE = '```'

export interface DraftParagraph {
  /** 从 1 开始的段落序号。 */
  index: number
  /** 文档中的 1-based 行号，供编辑器滚动。 */
  lineNumber: number
  text: string
}

export function splitDraftParagraphs(content: string): DraftParagraph[] {
  const paragraphs: DraftParagraph[] = []
  let inCode = false
  let index = 0
  const lines = content.split(/\r?\n/)
  for (let lineIndex = 0; lineIndex < lines.length; lineIndex += 1) {
    const rawLine = lines[lineIndex] ?? ''
    const trimmed = rawLine.trim()
    if (!trimmed) continue
    if (trimmed.startsWith(CODE_FENCE)) {
      inCode = !inCode
      continue
    }
    index += 1
    paragraphs.push({
      index,
      lineNumber: lineIndex + 1,
      text: inCode ? rawLine.replace(/\s+$/, '') : trimmed,
    })
  }
  return paragraphs
}

export type DraftParagraphLocateFailure =
  | { code: 'quote_not_found'; quote: string }
  | { code: 'quote_not_unique'; quote: string; occurrences: Array<{ paragraphIndex: number; excerpt: string }> }
  | { code: 'paragraph_out_of_range'; paragraphIndex: number; paragraphCount: number }
  | { code: 'quote_not_in_paragraph'; quote: string; paragraphIndex: number }
  | { code: 'missing_locator' }

export type DraftParagraphLocateResult =
  | { ok: true; paragraph: DraftParagraph }
  | { ok: false; failure: DraftParagraphLocateFailure }

function collectQuoteOccurrences(content: string, quote: string): number[] {
  const offsets: number[] = []
  if (!quote) return offsets
  let from = 0
  while (from <= content.length) {
    const found = content.indexOf(quote, from)
    if (found < 0) break
    offsets.push(found)
    from = found + Math.max(quote.length, 1)
  }
  return offsets
}

function paragraphIndexAtOffset(content: string, offset: number, paragraphs: readonly DraftParagraph[]): number | null {
  const lines = content.split(/\r?\n/)
  let cursor = 0
  for (let lineIndex = 0; lineIndex < lines.length; lineIndex += 1) {
    const line = lines[lineIndex] ?? ''
    const lineEnd = cursor + line.length
    if (offset >= cursor && offset <= lineEnd) {
      const paragraph = paragraphs.find(item => item.lineNumber === lineIndex + 1)
      return paragraph?.index ?? null
    }
    cursor = lineEnd + 1
  }
  return paragraphs.at(-1)?.index ?? null
}

function excerptAround(content: string, offset: number, quote: string): string {
  const start = Math.max(0, offset - 12)
  const end = Math.min(content.length, offset + quote.length + 12)
  return content.slice(start, end).replace(/\s+/g, ' ').trim()
}

export function locateDraftParagraph(
  content: string,
  locator: { quote?: string; paragraphIndex?: number },
): DraftParagraphLocateResult {
  const paragraphs = splitDraftParagraphs(content)
  const quote = locator.quote?.trim() ?? ''
  const paragraphIndex = locator.paragraphIndex

  if (!quote && paragraphIndex === undefined) {
    return { ok: false, failure: { code: 'missing_locator' } }
  }

  if (paragraphIndex !== undefined) {
    if (!Number.isInteger(paragraphIndex) || paragraphIndex < 1 || paragraphIndex > paragraphs.length) {
      return {
        ok: false,
        failure: {
          code: 'paragraph_out_of_range',
          paragraphIndex,
          paragraphCount: paragraphs.length,
        },
      }
    }
  }

  if (quote) {
    const offsets = collectQuoteOccurrences(content, quote)
    if (offsets.length === 0) {
      return { ok: false, failure: { code: 'quote_not_found', quote } }
    }
    if (offsets.length > 1) {
      return {
        ok: false,
        failure: {
          code: 'quote_not_unique',
          quote,
          occurrences: offsets.map((offset) => {
            const index = paragraphIndexAtOffset(content, offset, paragraphs) ?? 0
            return { paragraphIndex: index, excerpt: excerptAround(content, offset, quote) }
          }),
        },
      }
    }
    const matchedIndex = paragraphIndexAtOffset(content, offsets[0] ?? 0, paragraphs)
    const matched = paragraphs.find(item => item.index === matchedIndex)
    if (!matched) {
      return { ok: false, failure: { code: 'quote_not_found', quote } }
    }
    if (paragraphIndex !== undefined && matched.index !== paragraphIndex) {
      return { ok: false, failure: { code: 'quote_not_in_paragraph', quote, paragraphIndex } }
    }
    return { ok: true, paragraph: matched }
  }

  const paragraph = paragraphs.find(item => item.index === paragraphIndex)
  if (!paragraph) {
    return {
      ok: false,
      failure: {
        code: 'paragraph_out_of_range',
        paragraphIndex: paragraphIndex ?? 0,
        paragraphCount: paragraphs.length,
      },
    }
  }
  return { ok: true, paragraph }
}

export function formatDraftParagraphLocateFailure(
  failure: DraftParagraphLocateFailure,
  language: 'zh-CN' | 'en-US',
): string {
  const zh = language !== 'en-US'
  switch (failure.code) {
    case 'missing_locator':
      return zh
        ? '标注草稿段落时必须提供 quote 或 paragraph_index。'
        : 'Annotating a draft paragraph requires quote or paragraph_index.'
    case 'quote_not_found':
      return zh
        ? `草稿中找不到这段原文：「${failure.quote}」。`
        : `The draft does not contain this quote: "${failure.quote}".`
    case 'quote_not_unique': {
      const places = failure.occurrences
        .map(item => zh
          ? `第 ${item.paragraphIndex} 段「${item.excerpt}」`
          : `paragraph ${item.paragraphIndex} "${item.excerpt}"`)
        .join(zh ? '；' : '; ')
      return zh
        ? `这段原文在草稿中出现了 ${failure.occurrences.length} 次，无法唯一确定：「${failure.quote}」。出现位置：${places}。`
        : `This quote appears ${failure.occurrences.length} times in the draft and is not unique: "${failure.quote}". Occurrences: ${places}.`
    }
    case 'paragraph_out_of_range':
      return zh
        ? `段落序号 ${failure.paragraphIndex} 超出范围。本章草稿共有 ${failure.paragraphCount} 段。`
        : `Paragraph index ${failure.paragraphIndex} is out of range. This chapter draft has ${failure.paragraphCount} paragraph(s).`
    case 'quote_not_in_paragraph':
      return zh
        ? `原文「${failure.quote}」不在第 ${failure.paragraphIndex} 段内。`
        : `The quote "${failure.quote}" is not inside paragraph ${failure.paragraphIndex}.`
  }
}
