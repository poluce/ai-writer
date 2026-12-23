import type { AgentTool } from '@earendil-works/pi-agent-core'
import { Type } from 'typebox'

import { knowledgeBaseLoader } from '../../services/knowledge-base-loader'
import { capturePiProjectContext } from '../project-context'
import { getEmbeddingConfig } from '../../services/embedding-config'
import {
  writingLanguageText,
  type WritingLanguage,
} from '../../../src/shared/writing-language'
import { describeUnexpectedToolValue, isKnowledgeBaseUnavailable } from './tool-outcome'

const Schema = Type.Object({
  query: Type.String(),
  top_k: Type.Optional(Type.Number()),
})

export function createSearchKnowledgeTool(
  language: WritingLanguage,
): AgentTool<typeof Schema, { total: number }> {
  const text = (zhCN: string, enUS: string) => writingLanguageText(language, zhCN, enUS)
  const description = language === 'en-US'
    ? 'Search the knowledge base semantically for reference material, worldbuilding notes, character backgrounds, and story material.'
    : '在知识库中进行语义搜索，查找与查询相关的参考资料、设定文档等。适用于查找世界观设定、角色背景、故事素材等。'

  return {
    name: 'search_knowledge',
    label: 'Search Knowledge',
    description,
    parameters: Schema,
    execute: async (_id, params) => {
      const query = params.query
      if (!query) {
        throw new Error(text(
          '缺少 query 参数',
          'The query argument is required',
        ))
      }
      const topK = params.top_k ?? 5

      const projectPath = capturePiProjectContext()?.rootPath
      if (!projectPath) {
        throw new Error(text(
          '未打开小说项目：capturePiProjectContext() 没有返回当前项目会话。',
          'No novel project is currently open: capturePiProjectContext() returned no project session.',
        ))
      }

      const embConfig = getEmbeddingConfig()
      const results = await knowledgeBaseLoader.run((kb) => {
        if (embConfig) {
          return kb.searchKnowledge(query, projectPath, embConfig.protocol, embConfig.model, topK)
        }
        return kb.searchKnowledgeFTS(query, projectPath, topK)
      })

      if (!Array.isArray(results)) {
        throw new Error(text(
          isKnowledgeBaseUnavailable(results)
            ? `知识库搜索失败：查询「${query}」时知识库原生模块不可用（KNOWLEDGE_BASE_NATIVE_UNAVAILABLE）。`
            : `知识库搜索失败：查询「${query}」没有返回结果列表，实际返回 ${describeUnexpectedToolValue(results)}。`,
          isKnowledgeBaseUnavailable(results)
            ? `Could not search the knowledge base for "${query}": the native knowledge-base module is unavailable (KNOWLEDGE_BASE_NATIVE_UNAVAILABLE).`
            : `Could not search the knowledge base for "${query}": expected a result list, got ${describeUnexpectedToolValue(results)}.`,
        ))
      }

      if (results.length === 0) {
        return {
          content: [{ type: 'text', text: text(
            '未找到相关结果。请尝试使用不同的关键词搜索，或尝试使用 read_architecture、manage_characters 等工具直接读取项目数据。',
            'No relevant results were found. Try different keywords, or use read_architecture or manage_characters to read project data directly.',
          ) }],
          details: { total: 0 },
        }
      }

      const formatted = results.map((r, i) => text(
        `### 结果 ${i + 1} (相似度: ${r.score.toFixed(2)})\n来源: ${r.fileName}\n\n${r.text}`,
        `### Result ${i + 1} (similarity: ${r.score.toFixed(2)})\nSource: ${r.fileName}\n\n${r.text}`,
      )).join('\n\n---\n\n')

      return {
        content: [{ type: 'text', text: text(
          `找到 ${results.length} 条相关结果：\n\n${formatted}`,
          `Found ${results.length} relevant results:\n\n${formatted}`,
        ) }],
        details: { total: results.length },
      }
    },
  }
}
