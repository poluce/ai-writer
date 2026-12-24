import type { AgentTool } from '@earendil-works/pi-agent-core'
import { Type } from 'typebox'

import { writingLanguageText, type WritingLanguage } from '../../../src/shared/writing-language'

export type ReportToLeadHandler = (message: string) => Promise<{
  success: boolean
  queued?: boolean
  error?: string
}>

const Schema = Type.Object({
  message: Type.String({
    description: '发给主助手的消息：进展、完成结果、需要主助手知道的事项。不要粘贴整章正文或整份审稿清单。',
  }),
})

export function createReportToLeadTool(
  language: WritingLanguage,
  handler?: ReportToLeadHandler,
): AgentTool<typeof Schema> {
  const isEn = language === 'en-US'
  return {
    name: 'report_to_lead',
    label: isEn ? 'Report to Lead Assistant' : '回报主助手',
    description: writingLanguageText(
      language,
      '随时都可以调用本工具给主助手发消息，不必等待新的委派。主助手用 delegate_to_assistant 给你发任务；你要让主助手收到消息，必须调用本工具。只在本会话里写文字回复，主助手收不到。任务完成后也必须用本工具回报。message 写清要告诉主助手的事；不要粘贴整章正文或整份审稿清单。',
      'You may call this tool at any time to message the lead assistant; you do not need a new delegation. The lead assistant sends you tasks with delegate_to_assistant. If the lead assistant must receive your message, you must call this tool. A text reply in this conversation alone does not reach the lead assistant. After finishing a delegated task, you must also report with this tool. Put what the lead assistant needs to know in message; do not paste a whole chapter or a full review checklist.',
    ),
    parameters: Schema,
    isWriteOperation: () => false,
    execute: async (_callId, params) => {
      const message = params.message.trim()
      if (!message) {
        throw new Error(isEn
          ? 'The report message is empty. The lead assistant will not receive this message.'
          : '回报内容为空。主助手不会收到这条消息。')
      }
      if (!handler) {
        throw new Error(isEn
          ? 'This conversation has no lead-assistant report channel. The lead assistant will not receive this message.'
          : '当前会话没有通向主助手的回报通道。主助手不会收到这条消息。')
      }

      const response = await handler(message)
      if (!response.success) {
        throw new Error(
          response.error
            || (isEn
              ? 'The report was not delivered. The lead assistant will not receive this message.'
              : '回报没有送达。主助手不会收到这条消息。'),
        )
      }

      const queuedNote = response.queued
        ? writingLanguageText(language, '主助手当前正忙，这条回报已排队，轮到后会开始处理。', ' The lead assistant is busy; the report is queued and will be handled when its current turn finishes.')
        : ''

      return {
        content: [{
          type: 'text',
          text: writingLanguageText(
            language,
            `已把消息发给主助手。${queuedNote}`,
            `Sent the message to the lead assistant.${queuedNote}`,
          ),
        }],
        details: {
          delivered: true,
          ...(response.queued ? { queued: true } : {}),
        },
      }
    },
  }
}
