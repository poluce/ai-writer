import { writingLanguageText, type WritingLanguage } from './writing-language'

/** 系统附加上下文的 XML 标签；用户消息与工具结果共用，避免模型把附加状态当成作者指令。 */
export const APP_CONTEXT_TAG = 'system_context'
/** 作者真实输入的 XML 标签。 */
export const USER_MESSAGE_TAG = 'user_message'

export function wrapSystemContext(body: string): string {
  return `<${APP_CONTEXT_TAG}>\n${body}\n</${APP_CONTEXT_TAG}>`
}

/** 去掉工具结果开头的 system_context，供界面展示真实失败原因。 */
export function stripLeadingSystemContext(text: string): string {
  const open = `<${APP_CONTEXT_TAG}>`
  const close = `</${APP_CONTEXT_TAG}>`
  const trimmed = text.trimStart()
  if (!trimmed.startsWith(open)) return text
  const end = trimmed.indexOf(close)
  if (end < 0) return text
  return trimmed.slice(end + close.length).replace(/^\s+/, '')
}

export function composeUserMessageWithAppContext(userText: string, envelope: string): string {
  return `${envelope}\n\n<${USER_MESSAGE_TAG}>\n${userText}\n</${USER_MESSAGE_TAG}>`
}

/**
 * 从持久化的 user 消息里还原作者原文。
 * 存档保存带 `<system_context>` 的完整消息；聊天记录只展示作者真正输入的内容。
 */
export function extractAuthorMessageText(content: string): string {
  const open = `<${USER_MESSAGE_TAG}>`
  const close = `</${USER_MESSAGE_TAG}>`
  const start = content.indexOf(open)
  const end = content.lastIndexOf(close)
  if (start === -1 || end <= start) return content
  const inner = content.slice(start + open.length, end)
  return inner.replace(/^\r?\n/, '').replace(/\r?\n$/, '')
}

/** 工具结果开头的更新块：有通知写通知，没有写「无」。包裹本身始终存在。 */
export function buildToolResultSystemContext(
  notices: string,
  language: WritingLanguage,
): string {
  const body = notices.trim()
    || writingLanguageText(language, '无', 'none')
  return wrapSystemContext(body)
}

type ToolTextBlock = { type?: string; text?: string }

/** 把 system_context 放到工具结果第一个文本块开头；没有文本块时在最前面补一块。 */
export function prependSystemContextToToolOutput(
  output: unknown,
  envelope: string,
): unknown {
  const prefix = `${envelope}\n\n`
  if (!Array.isArray(output)) {
    const body = typeof output === 'string' ? output : ''
    return [{ type: 'text', text: body ? `${prefix}${body}` : envelope }]
  }
  const blocks = output.map(block => (
    block && typeof block === 'object' ? { ...(block as ToolTextBlock) } : block
  ))
  const firstText = blocks.findIndex((block) => {
    const item = block as ToolTextBlock
    return item?.type === 'text' && typeof item.text === 'string'
  })
  if (firstText < 0) {
    return [{ type: 'text', text: envelope }, ...blocks]
  }
  const current = blocks[firstText] as ToolTextBlock
  blocks[firstText] = {
    type: 'text',
    text: current.text ? `${prefix}${current.text}` : envelope,
  }
  return blocks
}
