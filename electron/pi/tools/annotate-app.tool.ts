import type { AgentTool } from '@earendil-works/pi-agent-core'
import { Type } from 'typebox'

import { StringEnum } from './string-enum'
import type { RendererActionSink } from '../renderer-action'
import { capturePiProjectContext } from '../project-context'
import { DraftRepository } from '../../repositories/draft-repository'
import {
  writingLanguageText,
  type WritingLanguage,
} from '../../../src/shared/writing-language'
import {
  formatDraftParagraphLocateFailure,
  locateDraftParagraph,
} from '../../../src/shared/draft-paragraphs'
import { formatUnknownUiTarget, isUiTargetId } from '../../../src/shared/ui-targets'
import { requestRendererReceipt } from './renderer-receipt'

const Action = StringEnum(['show', 'clear', 'clear_all'] as const, {
  description: 'show an annotation, clear one annotation, or clear all annotations.',
})

const Schema = Type.Object({
  action: Action,
  target: Type.Optional(Type.String({
    description: 'Stable UI target id to annotate. Omit when annotating a chapter draft paragraph.',
  })),
  note: Type.Optional(Type.String({ description: 'Optional short note shown beside the target.' })),
  chapter_number: Type.Optional(Type.Integer({
    minimum: 1,
    description: 'When annotating a draft paragraph, the chapter whose draft should be opened first.',
  })),
  quote: Type.Optional(Type.String({
    description: 'Excerpt that must uniquely match in that chapter draft. Prefer this over paragraph_index.',
  })),
  paragraph_index: Type.Optional(Type.Integer({
    minimum: 1,
    description: '1-based paragraph index. Each non-empty line is one paragraph. If quote is also given, the quote must fall inside this paragraph.',
  })),
  annotation_id: Type.Optional(Type.String({ description: 'When action is clear, dismiss this annotation id. Omit to clear all.' })),
})

export function createAnnotateAppTool(
  language: WritingLanguage,
  rendererAction: RendererActionSink,
): AgentTool<typeof Schema> {
  const text = (zhCN: string, enUS: string) => writingLanguageText(language, zhCN, enUS)
  const description = language === 'en-US'
    ? 'Show a temporary floating annotation beside a stable UI target, or open a chapter draft and annotate a specific paragraph. Locate a paragraph primarily by a unique quote, or by 1-based paragraph index. This overlay does not edit draft prose or author notes. Use clear or clear_all to dismiss.'
    : '在稳定界面目标旁显示临时浮动标注；也可先打开指定章节草稿，再标注其中一段。定位段落优先使用必须唯一匹配的原文摘录，也可使用从 1 开始的段落序号。该标注不改正文，也不写入作者批注。用 clear 或 clear_all 关闭。'

  return {
    name: 'annotate_app',
    label: 'Annotate App',
    description,
    parameters: Schema,
    execute: async (_id, params) => {
      const action = params.action
      if (action === 'clear' || action === 'clear_all') {
        const receipt = await requestRendererReceipt(
          rendererAction,
          {
            type: 'annotate_app',
            action,
            annotationId: params.annotation_id,
          },
          language,
        )
        if (!receipt.ok) throw new Error(receipt.error)
        return {
          content: [{ type: 'text', text: receipt.summary }],
          details: { action },
        }
      }

      if (params.chapter_number) {
        if (!capturePiProjectContext()?.rootPath) {
          throw new Error(text(
            '未打开小说项目：capturePiProjectContext() 没有返回当前项目会话。',
            'No novel project is currently open: capturePiProjectContext() returned no project session.',
          ))
        }
        const draft = DraftRepository.getLatestByChapter(params.chapter_number)
        const full = draft ? DraftRepository.getFull(draft.id) : null
        if (!draft || !full) {
          const chapters = [...new Set(DraftRepository.listAll().map(item => item.chapterNumber))].sort((a, b) => a - b)
          throw new Error(text(
            `找不到第 ${params.chapter_number} 章的草稿。当前有草稿的章节：${chapters.join('、') || '无'}。`,
            `No draft found for Chapter ${params.chapter_number}. Chapters that currently have drafts: ${chapters.join(', ') || 'none'}.`,
          ))
        }
        const located = locateDraftParagraph(full.content ?? '', {
          quote: params.quote,
          paragraphIndex: params.paragraph_index,
        })
        if (!located.ok) {
          throw new Error(formatDraftParagraphLocateFailure(located.failure, language))
        }
        const receipt = await requestRendererReceipt(
          rendererAction,
          {
            type: 'annotate_app',
            action: 'show',
            note: params.note,
            chapterNumber: params.chapter_number,
            quote: params.quote,
            paragraphIndex: params.paragraph_index ?? located.paragraph.index,
            draftId: draft.id,
          },
          language,
        )
        if (!receipt.ok) throw new Error(receipt.error)
        return {
          content: [{ type: 'text', text: receipt.summary }],
          details: {
            action: 'show',
            chapterNumber: params.chapter_number,
            paragraphIndex: located.paragraph.index,
            draftId: draft.id,
          },
        }
      }

      const target = params.target?.trim() ?? ''
      if (!target) {
        throw new Error(text(
          '显示标注时必须提供 target，或提供 chapter_number 以标注草稿段落。',
          'Showing an annotation requires target, or chapter_number to annotate a draft paragraph.',
        ))
      }
      if (!isUiTargetId(target)) {
        throw new Error(formatUnknownUiTarget(target, language))
      }
      const receipt = await requestRendererReceipt(
        rendererAction,
        { type: 'annotate_app', action: 'show', target, note: params.note },
        language,
      )
      if (!receipt.ok) throw new Error(receipt.error)
      return {
        content: [{ type: 'text', text: receipt.summary }],
        details: { action: 'show', target },
      }
    },
  }
}
