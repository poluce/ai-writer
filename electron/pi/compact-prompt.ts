import type { Message } from '@earendil-works/pi-ai'

/** 与 Pi Durable 内置压缩系统提示保持一致，再追加项目压缩设定。 */
export const COMPACTION_SYSTEM_PROMPT = `You are a context summarization assistant. Your task is to read a conversation between a user and an AI assistant, then produce a structured summary following the exact format specified.

Do NOT continue the conversation. Do NOT respond to any questions in the conversation. ONLY output the structured summary.`

const COMPACTION_USER_PROMPT = `The messages above are a conversation to summarize. Create a structured context checkpoint summary that another LLM will use to continue the work. If the conversation starts with an earlier summary, preserve its information and fold the newer messages into it.

Use this EXACT format:

## Goal
[What is the user trying to accomplish? Can be multiple items if the session covers different tasks.]

## Constraints & Preferences
- [Any constraints, preferences, or requirements mentioned by user]
- [Or "(none)" if none were mentioned]

## Progress
### Done
- [x] [Completed tasks/changes]

### In Progress
- [ ] [Current work]

### Blocked
- [Issues preventing progress, if any]

## Key Decisions
- **[Decision]**: [Brief rationale]

## Next Steps
1. [Ordered list of what should happen next]

## Critical Context
- [Any data, examples, or references needed to continue]
- [Or "(none)" if not applicable]

Keep each section concise. Preserve exact file paths, function names, and error messages.`

const TOOL_RESULT_MAX_CHARS = 2000

export function buildCompactionSystemPrompt(compactFileText: string): string {
  const extra = compactFileText.trim()
  if (!extra) return COMPACTION_SYSTEM_PROMPT
  return `${COMPACTION_SYSTEM_PROMPT}\n\n${extra}`
}

export function buildCompactionUserPrompt(messages: readonly Message[]): string {
  return `<conversation>\n${serializeConversationForCompaction(messages)}\n</conversation>\n\n${COMPACTION_USER_PROMPT}`
}

export function serializeConversationForCompaction(messages: readonly Message[]): string {
  const parts: string[] = []
  for (const message of messages) {
    if (message.role === 'user') {
      const text = contentText(message.content)
      if (text.length > 0) parts.push(`[User]: ${text}`)
      continue
    }
    if (message.role === 'assistant') {
      const text = message.content.flatMap(block => (block.type === 'text' ? [block.text] : []))
      const calls = message.content.flatMap(block => (
        block.type === 'toolCall'
          ? [`${block.name}(${Object.entries(block.arguments).map(([key, value]) => `${key}=${JSON.stringify(value)}`).join(', ')})`]
          : []
      ))
      if (text.length > 0) parts.push(`[Assistant]: ${text.join('\n')}`)
      if (calls.length > 0) parts.push(`[Assistant tool calls]: ${calls.join('; ')}`)
      continue
    }
    if (message.role === 'toolResult') {
      const text = contentText(message.content)
      if (text.length > 0) parts.push(`[Tool result]: ${truncate(text, TOOL_RESULT_MAX_CHARS)}`)
    }
  }
  return parts.join('\n\n')
}

export function compactionSummaryText(message: {
  stopReason?: string
  content?: ReadonlyArray<{ type: string; text?: string }>
}): string | null {
  if (message.stopReason === 'error' || message.stopReason === 'aborted' || message.stopReason === 'length') {
    return null
  }
  if (message.content?.some(block => block.type === 'toolCall')) return null
  const text = (message.content ?? [])
    .flatMap(block => (block.type === 'text' && block.text ? [block.text] : []))
    .join('\n')
    .trim()
  return text.length > 0 ? text : null
}

function contentText(content: unknown): string {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  return content
    .flatMap(block => (
      block && typeof block === 'object' && 'type' in block && block.type === 'text' && 'text' in block && typeof block.text === 'string'
        ? [block.text]
        : []
    ))
    .join('\n')
}

function truncate(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text
  return `${text.slice(0, maxChars)}\n\n[... ${text.length - maxChars} more characters truncated]`
}
