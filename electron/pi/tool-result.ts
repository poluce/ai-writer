/**
 * 工具观测结果的安全字符与字节上限。
 *
 * Pi 1.10 移除了 harness 自带的 `truncateHead`；这里保留相同的语义：
 * 双重控制（行数 + UTF-8 字节）、绝不把单行截半，并返回包含截断行数或
 * 字节数的元数据提示。
 */
export const TOOL_RESULT_MAX_CHARS = 100_000
export const TOOL_RESULT_MAX_BYTES = 200_000
export const TOOL_RESULT_MAX_LINES = 2_000

interface HeadTruncation {
  content: string
  truncated: boolean
  totalLines: number
  totalBytes: number
  outputLines: number
  outputBytes: number
}

function splitLines(text: string): string[] {
  if (text.length === 0) return []
  const lines = text.split('\n')
  if (text.endsWith('\n')) lines.pop()
  return lines
}

function truncateHead(
  content: string,
  options: { maxBytes: number; maxLines: number },
): HeadTruncation {
  const totalBytes = Buffer.byteLength(content, 'utf8')
  const lines = splitLines(content)
  const totalLines = lines.length
  if (totalLines <= options.maxLines && totalBytes <= options.maxBytes) {
    return {
      content,
      truncated: false,
      totalLines,
      totalBytes,
      outputLines: totalLines,
      outputBytes: totalBytes,
    }
  }
  const kept: string[] = []
  let outputBytes = 0
  for (const line of lines) {
    if (kept.length >= options.maxLines) break
    const lineBytes = Buffer.byteLength(line, 'utf8')
    const joinerBytes = kept.length === 0 ? 0 : 1
    if (outputBytes + joinerBytes + lineBytes > options.maxBytes) break
    kept.push(line)
    outputBytes += joinerBytes + lineBytes
  }
  return {
    content: kept.join('\n'),
    truncated: true,
    totalLines,
    totalBytes,
    outputLines: kept.length,
    outputBytes,
  }
}

export function truncateToolText(
  text: string,
  options?: { maxBytes?: number; maxLines?: number },
): string {
  const result = truncateHead(text, {
    maxBytes: options?.maxBytes ?? TOOL_RESULT_MAX_BYTES,
    maxLines: options?.maxLines ?? TOOL_RESULT_MAX_LINES,
  })
  if (!result.truncated) return result.content
  const truncatedCount = result.totalLines - result.outputLines
  return `${result.content}\n\n[… truncated ${truncatedCount > 0 ? `${truncatedCount} lines` : `${result.totalBytes - result.outputBytes} bytes`}]`
}

/** 把同一条工具结果里的文本块统一压到上限；非文本块原样保留。 */
export function truncateToolResultContent<T extends { type: string; text?: string }>(
  content: readonly T[],
): T[] {
  return content.map(block => (
    block.type === 'text' && typeof block.text === 'string'
      ? { ...block, text: truncateToolText(block.text) }
      : block
  ))
}
