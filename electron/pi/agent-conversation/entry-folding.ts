import type { PersistedAgentMessage } from '../../../src/shared/agent-conversation-archive'
import { extractAuthorMessageText } from '../../../src/services/agent/l1-context'
import type { PiSessionEntry } from '../agent-session-store'

/**
 * 将底层原始 Entry 事件列表折叠转换为符合前端展示的气泡消息结构。
 * 严格保持时间升序（最早消息在前，最新消息在后）。
 *
 * 纯函数：不读取/写入任何持久化状态，也不修改入参数组；仅缺少时间戳的坏数据会回退到
 * 当前时间。durable 条目先由 `durableEntriesToLegacyEntries` 还原成旧条目形状再交给这里。
 */
export function foldEntriesToMessages(entries: readonly PiSessionEntry[]): PersistedAgentMessage[] {
  // 必须严格按序列号/时间戳升序排序，杜绝底层倒序扫描带来的错位
  const sortedEntries = [...entries].sort((a, b) => {
    if (typeof a.seq === 'number' && typeof b.seq === 'number' && a.seq !== b.seq) {
      return a.seq - b.seq
    }
    return (a.timestamp || 0) - (b.timestamp || 0)
  })

  const foldedMessages: PersistedAgentMessage[] = []
  let currentAssistant: PersistedAgentMessage | null = null
  const toolResultsById = new Map<string, { text: string; isError?: boolean; details?: unknown }>()

  // 1. 收集所有 toolResult / tool 回执
  for (const it of sortedEntries) {
    if (it.type !== 'message') continue
    const m = it.message as unknown as Record<string, unknown>
    if (m.role === 'toolResult' || m.role === 'tool') {
      const toolCallId = String(m.toolCallId ?? '')
      let resultText = ''
      const content = m.content
      if (Array.isArray(content)) {
        for (const p of content) {
          if (p && typeof p === 'object' && 'text' in p && typeof p.text === 'string') {
            resultText += p.text
          }
        }
      } else if (typeof content === 'string') {
        resultText = content
      }
      toolResultsById.set(toolCallId, {
        text: resultText,
        isError: Boolean(m.isError),
        details: m.details,
      })
    }
  }

  // 2. 遍历消息条目还原 user 与 assistant
  for (const it of sortedEntries) {
    if (it.type !== 'message') continue
    const m = it.message as unknown as Record<string, unknown>
    const role = m.role
    const ts = it.timestamp || (typeof m.timestamp === 'number' ? m.timestamp : Date.now())
    const eid = it.id

    if (role === 'user') {
      currentAssistant = null
      let userText = ''
      const content = m.content
      if (Array.isArray(content)) {
        for (const p of content) {
          if (p && typeof p === 'object' && 'text' in p && typeof p.text === 'string') {
            userText += p.text
          }
        }
      } else if (typeof content === 'string') {
        userText = content
      }
      // 存档里是带 <system_context> 的完整消息；聊天记录只展示作者原文。
      foldedMessages.push({
        id: eid,
        role: 'user',
        content: extractAuthorMessageText(userText),
        createdAt: ts,
      })
    } else if (role === 'assistant') {
      let assistantText = ''
      const toolCalls: Record<string, unknown>[] = []
      const content = m.content
      if (Array.isArray(content)) {
        for (const p of content) {
          if (!p || typeof p !== 'object') continue
          const part = p as Record<string, unknown>
          if (part.type === 'text' && typeof part.text === 'string') {
            assistantText += part.text
          } else if (part.type === 'toolCall') {
            const tcid = String(part.id ?? '')
            const tname = String(part.name ?? '')
            const targs = part.arguments as Record<string, unknown>
            const res = toolResultsById.get(tcid)
            toolCalls.push({
              id: tcid,
              toolName: tname,
              arguments: targs ?? {},
              status: res?.isError ? 'failed' : 'completed',
              result: res?.text,
              details: res?.details,
              error: res?.isError ? res.text : undefined,
              source: tname.startsWith('mcp__') ? 'mcp' : 'builtin',
            })
          }
        }
      } else if (typeof content === 'string') {
        assistantText = content
      }

      // 如果上一条也是同一个回合的 assistant 消息，合并文本与工具调用
      if (currentAssistant && foldedMessages.length > 0 && foldedMessages[foldedMessages.length - 1] === currentAssistant) {
        if (assistantText) {
          currentAssistant.content = currentAssistant.content
            ? `${currentAssistant.content}\n\n${assistantText}`
            : assistantText
        }
        if (toolCalls.length > 0) {
          const prevCalls = (currentAssistant.toolCalls as Record<string, unknown>[]) || []
          currentAssistant.toolCalls = [...prevCalls, ...toolCalls]
        }
      } else {
        currentAssistant = {
          id: eid,
          role: 'assistant',
          content: assistantText,
          createdAt: ts,
          ...(toolCalls.length > 0 ? { toolCalls } : {}),
        }
        foldedMessages.push(currentAssistant)
      }
    }
  }

  // 折叠顺序即初始排序（seq 优先，其次时间戳）：durable 条目的提交顺序是权威顺序，
  // 消息自带的 timestamp 可能因提供方时钟/测试桩略早于实际落盘时刻，不能再按 createdAt 重排。
  return foldedMessages
}
