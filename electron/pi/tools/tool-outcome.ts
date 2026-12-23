export interface ToolTextResult {
  content: Array<{ type: 'text'; text: string }>
  details: unknown
  isError?: boolean
}

export function toolTextOf(result: unknown): string {
  if (!result || typeof result !== 'object' || !('content' in result)) return ''
  const content = (result as { content?: unknown }).content
  if (!Array.isArray(content)) return ''
  return content
    .map(item => (item && typeof item === 'object' && 'text' in item && typeof item.text === 'string' ? item.text : ''))
    .join('\n')
    .trim()
}

export function toolFailure(
  message: string,
  details: Record<string, unknown> = {},
): ToolTextResult {
  return {
    content: [{ type: 'text', text: message }],
    details: { ok: false, ...details },
    isError: true,
  }
}

export function completeToolResult(
  result: unknown,
  fallback: string,
): ToolTextResult {
  const text = toolTextOf(result)
  if (text) {
    return result as ToolTextResult
  }
  return {
    content: [{ type: 'text', text: fallback }],
    details: {
      ok: false,
      empty: true,
      ...(result && typeof result === 'object' && 'details' in result
        ? { previous: (result as { details?: unknown }).details }
        : {}),
    },
  }
}

export function caughtErrorText(error: unknown, language: 'zh-CN' | 'en-US' = 'zh-CN'): string {
  if (error instanceof Error && error.message.trim()) return error.message.trim()
  const text = String(error ?? '').trim()
  if (text && text !== '[object Object]') return text
  return language === 'en-US' ? 'no error message was returned' : '没有返回具体错误信息'
}

export function describeUnexpectedToolValue(value: unknown): string {
  if (value === undefined) return 'undefined'
  if (value === null) return 'null'
  if (typeof value === 'object' && value && 'errorCode' in value) {
    return String((value as { errorCode: unknown }).errorCode)
  }
  if (typeof value === 'object' && value && 'error' in value && (value as { error?: unknown }).error) {
    return String((value as { error: unknown }).error)
  }
  return typeof value
}

export function isKnowledgeBaseUnavailable(value: unknown): boolean {
  return Boolean(
    value
    && typeof value === 'object'
    && 'errorCode' in value
    && (value as { errorCode?: unknown }).errorCode === 'KNOWLEDGE_BASE_NATIVE_UNAVAILABLE',
  )
}

export function joinAvailableValues(
  values: ReadonlyArray<string | number>,
  language: 'zh-CN' | 'en-US' = 'zh-CN',
): string {
  if (values.length === 0) return language === 'en-US' ? 'none' : '无'
  return values.join(language === 'en-US' ? ', ' : '、')
}

export function missingOpenProjectMessage(language: 'zh-CN' | 'en-US'): string {
  return language === 'en-US'
    ? 'No novel project is currently open: capturePiProjectContext() returned no project session.'
    : '未打开小说项目：capturePiProjectContext() 没有返回当前项目会话。'
}

export function missingProjectDatabaseMessage(language: 'zh-CN' | 'en-US'): string {
  return language === 'en-US'
    ? 'Project database is not initialized: isProjectDatabaseOpen() is false.'
    : '项目数据库未初始化：isProjectDatabaseOpen() 为 false。'
}

export function describeToolFailure(
  toolName: string,
  error: unknown,
  language: 'zh-CN' | 'en-US',
): ToolTextResult {
  const message = caughtErrorText(error, language)
  const text = language === 'en-US'
    ? `${toolName} failed: ${message}`
    : `${toolName} 调用失败：${message}`
  return toolFailure(text, { toolName, error: message })
}
