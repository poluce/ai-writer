/** 被委派会话上尚未结清的主助手回报通道；写在会话索引的 vela 值里，重启后仍能读回。 */
export const PENDING_LEAD_REPORT_VALUE = {
  namespace: 'vela',
  key: 'pending-lead-report',
} as const

export interface PendingLeadReport {
  leadConversationId: string
}

export function parsePendingLeadReport(value: unknown): PendingLeadReport | undefined {
  if (!value || typeof value !== 'object') return undefined
  const leadConversationId = (value as { leadConversationId?: unknown }).leadConversationId
  if (typeof leadConversationId !== 'string' || !leadConversationId.trim()) return undefined
  return { leadConversationId: leadConversationId.trim() }
}
