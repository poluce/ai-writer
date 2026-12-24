import path from 'node:path'

import type { AgentTool } from '@earendil-works/pi-agent-core'
import { Type } from 'typebox'

import { StringEnum } from './string-enum'
import { capturePiProjectContext } from '../project-context'
import { DraftRepository } from '../../repositories/draft-repository'
import { assertProjectFilePath } from '../../utils/project-context'
import {
  createSecureFileCapability,
  windowsSafeFileSystem,
} from '../../security/windows-safe-file-system'
import type { RendererActionSink } from '../renderer-action'
import type { BuiltinEditorTarget } from '../../../src/shared/agent-events'
import { requestRendererReceipt } from './renderer-receipt'
import {
  writingLanguageText,
  type WritingLanguage,
} from '../../../src/shared/writing-language'
import { caughtErrorText } from './tool-outcome'

/**
 * 数据库驱动的内置页面不需要文件路径；只有 file 目标才读取物理文件。
 * 内置页面的打开由渲染层完成，主进程不做多余的读盘。
 */
const TARGET_ALIASES: Record<string, BuiltinEditorTarget | 'file' | 'draft'> = {
  config: 'config',
  blueprints: 'blueprints',
  characters: 'characters',
  architecture: 'architecture',
  synopsis: 'synopsis',
  'world-map': 'world-map',
  'narrative-threads': 'narrative-threads',
  knowledge: 'knowledge',
  manuscripts: 'manuscripts',
  file: 'file',
  draft: 'draft',
  '小说配置': 'config',
  '配置': 'config',
  '作品设定': 'config',
  '章节蓝图': 'blueprints',
  '蓝图': 'blueprints',
  '章节细纲': 'blueprints',
  '角色管理': 'characters',
  '角色': 'characters',
  '人物': 'characters',
  '故事架构': 'architecture',
  '架构': 'architecture',
  '情节大纲': 'synopsis',
  '大纲': 'synopsis',
  '故事大纲': 'synopsis',
  '世界地图': 'world-map',
  '剧情线索': 'narrative-threads',
  '叙事线': 'narrative-threads',
  '知识库': 'knowledge',
  '正文章节': 'manuscripts',
  '文件': 'file',
  '草稿': 'draft',
  '章节': 'draft',
  '正文': 'draft',
}

const Target = StringEnum(
  ['config', 'blueprints', 'characters', 'architecture', 'synopsis', 'world-map', 'narrative-threads', 'knowledge', 'manuscripts', 'file', 'draft'] as const,
  { description: 'Target editor: "config", "blueprints", "characters", "architecture", "synopsis", "world-map", "narrative-threads", "knowledge", "manuscripts", "file", or "draft".' },
)

const Schema = Type.Object({
  target: Target,
  file_path: Type.Optional(Type.String({ description: '当 target 为 "file" 时必填，指定项目目录内文本文件的相对路径' })),
  chapter_number: Type.Optional(Type.Integer({ minimum: 1, description: '当 target 为 "draft" 时必填，指定要在主工作区打开的章节号' })),
})

const TARGET_LABELS: Record<BuiltinEditorTarget, readonly [string, string]> = {
  config: ['小说配置', 'Novel configuration'],
  blueprints: ['章节蓝图', 'Chapter blueprints'],
  characters: ['角色管理', 'Characters'],
  architecture: ['故事架构', 'Story architecture'],
  synopsis: ['情节大纲', 'Plot outline'],
  'world-map': ['世界地图', 'World map'],
  'narrative-threads': ['剧情线索', 'Plot threads'],
  knowledge: ['知识库', 'Knowledge base'],
  manuscripts: ['正文章节', 'Manuscripts'],
}

export function createOpenEditorTool(
  language: WritingLanguage,
  rendererAction: RendererActionSink,
): AgentTool<typeof Schema> {
  const text = (zhCN: string, enUS: string) => writingLanguageText(language, zhCN, enUS)
  const description = language === 'en-US'
    ? 'Open a page in the main workspace for the user: a chapter draft (target "draft" with chapter_number), a built-in page (config, blueprints, characters, architecture, synopsis, world-map, narrative-threads, knowledge, manuscripts), or a project file (target "file" requires file_path).'
    : '在主工作区为用户打开页面展示：章节正文草稿（target 为 "draft"，需给 chapter_number）、内置页面（小说配置 config、章节蓝图 blueprints、角色管理 characters、故事架构 architecture、情节大纲 synopsis、世界地图 world-map、剧情线索 narrative-threads、知识库 knowledge、正文章节 manuscripts），或项目内的文件（target 用 file，需给 file_path）。'

  return {
    name: 'open_editor',
    label: 'Open Editor',
    description,
    parameters: Schema,
    execute: async (_id, params) => {
      const rawTarget = params.target
      const target = TARGET_ALIASES[rawTarget] ?? (rawTarget as BuiltinEditorTarget | 'file' | 'draft')

      if (target === 'draft') {
        const chapterNumber = params.chapter_number
        if (!chapterNumber || chapterNumber < 1) {
          throw new Error(text(
            'target=draft 时必须提供大于 0 的 chapter_number。',
            'chapter_number is required when target is "draft".',
          ))
        }
        const draft = DraftRepository.getLatestByChapter(chapterNumber)
        if (!draft) {
          throw new Error(text(
            `找不到第 ${chapterNumber} 章的草稿。当前有草稿的章节：${[...new Set(DraftRepository.listAll().map(draft => draft.chapterNumber))].sort((a, b) => a - b).join('、') || '无'}。`,
            `No draft found for Chapter ${chapterNumber}. Chapters that currently have drafts: ${[...new Set(DraftRepository.listAll().map(draft => draft.chapterNumber))].sort((a, b) => a - b).join(', ') || 'none'}.`,
          ))
        }
        const receipt = await requestRendererReceipt(rendererAction, {
          type: 'open_editor',
          target: 'draft',
          chapterNumber,
          draftId: draft.id,
        }, language)
        if (!receipt.ok) throw new Error(receipt.error)
        return {
          content: [{ type: 'text', text: receipt.summary || text(
            `已在主工作区打开第 ${chapterNumber} 章草稿`,
            `Opened Chapter ${chapterNumber} draft in the main workspace`,
          ) }],
          details: { chapterNumber, draftId: draft.id },
        }
      }

      if (target !== 'file') {
        const label = TARGET_LABELS[target]
        const receipt = await requestRendererReceipt(
          rendererAction,
          { type: 'open_editor', target: 'builtin', editor: target },
          language,
        )
        if (!receipt.ok) throw new Error(receipt.error)
        return {
          content: [{ type: 'text', text: receipt.summary || text(
            `已打开「${label[0]}」页面`,
            `Opened the ${label[1]} page`,
          ) }],
          details: { name: text(label[0], label[1]), editor: target },
        }
      }

      const filePath = params.file_path
      if (!filePath) {
        throw new Error(text(
          'target=file 时必须提供 file_path',
          'file_path is required when target is "file"',
        ))
      }

      const projectPath = capturePiProjectContext()?.rootPath
      if (!projectPath) {
        throw new Error(text(
          '未打开小说项目：capturePiProjectContext() 没有返回当前项目会话。',
          'No novel project is currently open: capturePiProjectContext() returned no project session.',
        ))
      }

      const fullPath = path.resolve(projectPath, filePath)
      try {
        assertProjectFilePath(fullPath, projectPath, 'existing')
      } catch {
        throw new Error(text(
          `路径越界：「${filePath}」超出了项目目录范围。只能访问项目内的文件。`,
          `The path "${filePath}" is outside the project directory. Only project files can be opened.`,
        ))
      }

      let content: string
      try {
        const capability = createSecureFileCapability(projectPath, fullPath)
        content = await windowsSafeFileSystem.readText(capability)
      } catch (error) {
        throw new Error(text(
          `文件读取失败：「${filePath}」。${caughtErrorText(error, language)}`,
          `Could not read the file "${filePath}": ${caughtErrorText(error, language)}`,
        ))
      }

      const fileName = filePath.split(/[\\/]/).pop() ?? filePath
      const receipt = await requestRendererReceipt(
        rendererAction,
        { type: 'open_editor', target: 'file', filePath: fullPath, content, fileName },
        language,
      )
      if (!receipt.ok) throw new Error(receipt.error)

      return {
        content: [{ type: 'text', text: receipt.summary || text(
          `已在编辑器中打开：${fileName}`,
          `Opened in the editor: ${fileName}`,
        ) }],
        details: { name: fileName, path: fullPath },
      }
    },
  }
}
