import type { AgentTool } from '@earendil-works/pi-agent-core'
import { Type } from 'typebox'

import { StringEnum } from './string-enum'
import { ProjectCoreRepository } from '../../repositories/project-core-repository'
import type { RendererActionSink } from '../renderer-action'
import {
  writingLanguageText,
  type WritingLanguage,
} from '../../../src/shared/writing-language'

const Action = StringEnum(['read', 'update'] as const, {
  description: 'Operation mode: "read" to inspect existing documents (default), "update" to fill or modify documents',
})

const Section = StringEnum(['all', 'premise', 'worldbuilding', 'synopsis'] as const, {
  description: 'Architecture section: "premise", "worldbuilding", or "synopsis". Defaults to "all" for read',
})

const Schema = Type.Object({
  action: Type.Optional(Action),
  section: Type.Optional(Section),
  content: Type.Optional(Type.String({ description: 'Full-text markdown content to fill into the designated section specified by the "section" parameter' })),
  old_text: Type.Optional(Type.String({ description: 'Targeted snippet replacement: exact original excerpt to replace (for modifying just one paragraph in a long outline or worldbuilding document without rewriting everything)' })),
  new_text: Type.Optional(Type.String({ description: 'Targeted snippet replacement: replacement excerpt' })),
  premise: Type.Optional(Type.String({ description: 'Story premise content: Logline, central conflict chain, protagonist advantage hook, and core suspense' })),
  worldbuilding: Type.Optional(Type.String({ description: 'Worldbuilding content: core setting rules, power/social hierarchy, resource conflicts, and hidden mysteries' })),
  synopsis: Type.Optional(Type.String({ description: 'Plot outline content: whole-novel synopsis, volume-by-volume breakdown, and major story milestones' })),
})

const SECTION_ALIASES: Record<string, 'all' | 'premise' | 'worldbuilding' | 'synopsis'> = {
  all: 'all',
  premise: 'premise',
  worldbuilding: 'worldbuilding',
  synopsis: 'synopsis',
  '全部': 'all',
  '所有': 'all',
  '故事前提': 'premise',
  '前提概要': 'premise',
  '前提': 'premise',
  '世界观': 'worldbuilding',
  '设定': 'worldbuilding',
  '环境': 'worldbuilding',
  '情节大纲': 'synopsis',
  '大纲': 'synopsis',
  '情节': 'synopsis',
  '核心架构': 'synopsis',
}

const SECTION_LABELS: Record<string, readonly [string, string]> = {
  premise: ['故事前提', 'Story Premise'],
  worldbuilding: ['世界观', 'Worldbuilding'],
  synopsis: ['全书情节大纲', 'Plot Outline'],
}

export const STORY_ARCHITECTURE_SECTIONS = ['premise', 'worldbuilding', 'synopsis'] as const
export type StoryArchitectureSection = typeof STORY_ARCHITECTURE_SECTIONS[number]

export interface StoryArchitectureToolOptions {
  /** 当前助手允许写入的板块。省略时三个板块都可写，供主助手使用。 */
  writableSections?: readonly StoryArchitectureSection[]
}

function writableSectionList(
  options: StoryArchitectureToolOptions,
): readonly StoryArchitectureSection[] {
  return options.writableSections ?? STORY_ARCHITECTURE_SECTIONS
}

function writableSectionLabels(
  sections: readonly StoryArchitectureSection[],
  text: (zhCN: string, enUS: string) => string,
): string {
  return sections.map(section => text(SECTION_LABELS[section][0], SECTION_LABELS[section][1])).join(text('、', ', '))
}

/** 判定某次 story_architecture 调用是否为写入操作（单一真实事实源）。 */
export function isStoryArchitectureWrite(params: Record<string, unknown>): boolean {
  const rawAction = String(params.action ?? '').toLowerCase().trim()
  const isExplicitUpdate = rawAction === 'update' || rawAction === '修改' || rawAction === '更新' || rawAction === '填充'
  const isExplicitRead = rawAction === 'read' || rawAction === '读取' || rawAction === '查看'

  const hasUpdatePayload = Boolean(
    params.content
    || params.premise
    || params.worldbuilding
    || params.synopsis
    || (params.old_text && params.new_text),
  )

  return isExplicitUpdate || (!isExplicitRead && hasUpdatePayload)
}

export function createStoryArchitectureTool(
  language: WritingLanguage,
  rendererAction: RendererActionSink,
  options: StoryArchitectureToolOptions = {},
): AgentTool<typeof Schema, { action: string; sections?: string[] }> {
  const text = (zhCN: string, enUS: string) => writingLanguageText(language, zhCN, enUS)
  const writableSections = writableSectionList(options)
  const writableLabel = writableSectionLabels(writableSections, text)
  const canWriteSynopsis = writableSections.includes('synopsis')
  const canWriteArchitecture = writableSections.includes('premise') || writableSections.includes('worldbuilding')
  const description = language === 'en-US'
    ? canWriteSynopsis && canWriteArchitecture
      ? 'Read or update the story architecture documents: story premise (premise), worldbuilding (worldbuilding), and whole-book plot outline (synopsis). Discuss the content with the author first, then fill the designated document directly. Write Markdown headings only in the project writing language; do not append translated titles in another language. Read existing documents with action: "read" before modifying them; use old_text/new_text to change one excerpt without rewriting everything. Use manage_characters for character cards.'
      : canWriteSynopsis
        ? 'Read the story premise, worldbuilding, and whole-book plot outline. You may update only the plot outline (synopsis). Premise and worldbuilding belong to the Architecture Assistant. Discuss the outline with the author first, then write it with this tool. Read the current outline with action: "read" before modifying it; use old_text/new_text to change one excerpt without rewriting everything.'
        : 'Read the story premise, worldbuilding, and whole-book plot outline. You may update only the story premise (premise) and worldbuilding (worldbuilding). The plot outline (synopsis) belongs to the Brief Assistant. Discuss architecture with the author first, then write the confirmed sections. Read existing documents with action: "read" before modifying them; use old_text/new_text to change one excerpt without rewriting everything. Use manage_characters for character cards.'
    : canWriteSynopsis && canWriteArchitecture
      ? '读取或修改故事架构三大核心文档：故事前提（premise）、世界观（worldbuilding）、全书情节大纲（synopsis）。与作者讨论确定后，可直接将生成的文档填充到指定架构部分。Markdown 标题只使用项目写作语言，不要附加英文或其他语言的译名。修改已有文档前先用 action: "read" 读取现状；只需改一段时用 old_text/new_text 局部替换，避免整篇重写。角色资料请用 manage_characters。'
      : canWriteSynopsis
        ? '读取故事前提、世界观与全书情节大纲。你只能修改全书情节大纲（synopsis）；故事前提和世界观由架构助手负责。与作者讨论确定后，用本工具写入大纲。修改前先用 action: "read" 读取现状；只需改一段时用 old_text/new_text 局部替换。'
        : '读取故事前提、世界观与全书情节大纲。你只能修改故事前提（premise）和世界观（worldbuilding）；全书情节大纲由细纲助手负责。与作者讨论确定后，用本工具写入已确认的架构部分。修改前先用 action: "read" 读取现状；只需改一段时用 old_text/new_text 局部替换。角色资料请用 manage_characters。'

  const refuseUnwritableSection = (section: StoryArchitectureSection): never => {
    const sectionName = text(SECTION_LABELS[section][0], SECTION_LABELS[section][1])
    throw new Error(text(
      `当前助手不能修改【${sectionName}】。可修改的部分：${writableLabel}。`,
      `This assistant cannot update [${sectionName}]. Writable sections: ${writableLabel}.`,
    ))
  }

  const assertWritableSection = (section: StoryArchitectureSection): void => {
    if (!writableSections.includes(section)) refuseUnwritableSection(section)
  }

  return {
    name: 'story_architecture',
    label: 'Story Architecture',
    description,
    parameters: Schema,
    isWriteOperation: isStoryArchitectureWrite,
    execute: async (_id, params) => {
      const core = ProjectCoreRepository.get()
      if (!core) {
        throw new Error(text(
          '项目架构未初始化或未打开项目：ProjectCoreRepository.get() 没有返回项目核心记录。',
          'Project architecture is not initialized or project is not open: ProjectCoreRepository.get() returned no project core.',
        ))
      }

      const isUpdate = isStoryArchitectureWrite(params as Record<string, unknown>)

      if (!isUpdate) {
        // ========== 读取逻辑 ==========
        const rawSection = params.section ?? 'all'
        const requested = SECTION_ALIASES[rawSection] ?? 'all'
        const wanted: Array<'premise' | 'worldbuilding' | 'synopsis'> = requested === 'all'
          ? ['premise', 'worldbuilding', 'synopsis']
          : [requested]

        const blocks: Array<{ key: 'premise' | 'worldbuilding' | 'synopsis'; content: string }> = []
        for (const key of wanted) {
          const content = key === 'premise'
            ? core.premise
            : key === 'worldbuilding'
              ? core.worldbuilding
              : core.synopsis
          if (content && content.trim()) {
            blocks.push({ key, content: content.trim() })
          }
        }

        if (blocks.length === 0) {
          return {
            content: [{
              type: 'text',
              text: requested === 'all'
                ? text(
                    '故事架构为空，暂无故事前提、世界观与情节大纲。可与作者探讨后通过本工具直接填充生成。',
                    'The architecture is empty: no premise, worldbuilding, or plot outline yet. You can discuss with the author and fill them in directly.',
                  )
                : text(
                    `${SECTION_LABELS[requested][0]}尚未填写。`,
                    `${SECTION_LABELS[requested][1]} has not been written yet.`,
                  ),
            }],
            details: { action: 'read', sections: [] },
          }
        }

        const formatted = blocks.map(({ key, content }) => {
          const label = text(SECTION_LABELS[key][0], SECTION_LABELS[key][1])
          return `## ${label}\n\n${content}`
        }).join('\n\n---\n\n')

        return {
          content: [{ type: 'text', text: formatted }],
          details: { action: 'read', sections: blocks.map(b => b.key) },
        }
      }

      // ========== 局部片段精准替换逻辑 ==========
      if (params.old_text && params.new_text) {
        const rawSection = params.section ?? (writableSections.length === 1 ? writableSections[0] : 'synopsis')
        const targetSection = SECTION_ALIASES[rawSection] ?? (writableSections.length === 1 ? writableSections[0] : 'synopsis')
        if (targetSection === 'all') {
          throw new Error(text(
            '局部替换时请指定具体故事架构模块（premise / worldbuilding / synopsis）。',
            'Please specify a concrete section for targeted replacement.',
          ))
        }
        assertWritableSection(targetSection)
        const currentVal = String(core[targetSection] ?? '')
        if (!currentVal.includes(params.old_text)) {
          const sectionName = text(SECTION_LABELS[targetSection][0], SECTION_LABELS[targetSection][1])
          throw new Error(text(
            `在故事架构【${sectionName}】中未找到指定的待替换原文片段。请先读取该模块核对当前原文。`,
            `The specified excerpt was not found in story architecture [${sectionName}]. Please read the document first to verify current text.`,
          ))
        }

        const updatedVal = currentVal.replace(params.old_text, params.new_text)
        ProjectCoreRepository.update({ [targetSection]: updatedVal })
        rendererAction({ type: 'refresh_architecture', section: targetSection })

        const sectionName = text(SECTION_LABELS[targetSection][0], SECTION_LABELS[targetSection][1])
        return {
          content: [{
            type: 'text',
            text: text(
              `已在故事架构【${sectionName}】中成功完成局部段落替换（替换片段：原 ${params.old_text.length} 字 → 新 ${params.new_text.length} 字，其余全篇完整保留未动）。`,
              `Successfully replaced targeted paragraph in story architecture [${sectionName}] (${params.old_text.length} -> ${params.new_text.length} chars, rest of content preserved verbatim).`,
            ),
          }],
          details: { action: 'update', sections: [targetSection] },
        }
      }

      // ========== 整体章节写入 / 填充逻辑 ==========
      const updates: Partial<{ premise: string; worldbuilding: string; synopsis: string }> = {}

      if (params.premise !== undefined) {
        assertWritableSection('premise')
        updates.premise = params.premise
      }
      if (params.worldbuilding !== undefined) {
        assertWritableSection('worldbuilding')
        updates.worldbuilding = params.worldbuilding
      }
      if (params.synopsis !== undefined) {
        assertWritableSection('synopsis')
        updates.synopsis = params.synopsis
      }

      if (params.content !== undefined) {
        const rawSection = params.section ?? (writableSections.length === 1 ? writableSections[0] : undefined)
        const targetSection = rawSection ? SECTION_ALIASES[rawSection] : undefined
        if (!targetSection || targetSection === 'all') {
          throw new Error(text(
            '更新故事架构时请指定具体部分（premise / worldbuilding / synopsis）',
            'Please specify a concrete section when updating architecture',
          ))
        }
        assertWritableSection(targetSection)
        updates[targetSection] = params.content
      }

      const updatedKeys = Object.keys(updates) as Array<'premise' | 'worldbuilding' | 'synopsis'>
      if (updatedKeys.length === 0) {
        throw new Error(text(
          '未提供需要填充或更新的架构内容。',
          'No architecture content was provided for update.',
        ))
      }

      ProjectCoreRepository.update(updates)

      for (const sectionKey of updatedKeys) {
        rendererAction({ type: 'refresh_architecture', section: sectionKey })
      }

      const summaries = updatedKeys.map(k => {
        const label = text(SECTION_LABELS[k][0], SECTION_LABELS[k][1])
        const prevLen = (core[k] ?? '').trim().length
        const newLen = (updates[k] ?? '').trim().length
        if (prevLen > 0) {
          return text(
            `${label}（修改：原 ${prevLen} 字 → 现 ${newLen} 字）`,
            `${label} (updated: ${prevLen} -> ${newLen} chars)`,
          )
        }
        return text(
          `${label}（新增 ${newLen} 字）`,
          `${label} (added ${newLen} chars)`,
        )
      })

      return {
        content: [{
          type: 'text',
          text: text(
            `已成功保存故事架构：${summaries.join('；')}`,
            `Successfully saved story architecture: ${summaries.join('; ')}`,
          ),
        }],
        details: { action: 'update', sections: updatedKeys },
      }
    },
  }
}
