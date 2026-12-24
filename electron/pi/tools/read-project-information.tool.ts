import type { AgentTool } from '@earendil-works/pi-agent-core'
import { Type } from 'typebox'

import { ProjectCoreRepository } from '../../repositories/project-core-repository'
import {
  PROJECT_INFORMATION_RESOURCE,
  snapshotProjectInformation,
  UpdateLedgerRepository,
} from '../../repositories/update-ledger-repository'
import {
  formatProjectInformationDiff,
  formatProjectInformationText,
} from '../../services/project-information-text'
import {
  writingLanguageText,
  type WritingLanguage,
} from '../../../src/shared/writing-language'

const Schema = Type.Object({
  since_revision: Type.Optional(Type.Number({
    description: 'Optional previous revision. When present, return a field diff against that stored snapshot. Omit for a full read.',
  })),
})

interface ReadProjectInformationDetails {
  revision: number
  mode: 'full' | 'diff' | 'fallback'
}

export function createReadProjectInformationTool(
  language: WritingLanguage,
): AgentTool<typeof Schema, ReadProjectInformationDetails> {
  const text = (zhCN: string, enUS: string) => writingLanguageText(language, zhCN, enUS)
  const description = language === 'en-US'
    ? 'Read the current project facts: name, genre, readers, chapter scale, structure, point of view, story-settings text, writing rules, writing style, and story architecture (premise, worldbuilding, outline). Defaults to the full text. Pass since_revision to read only the field diff from that revision. The result always includes the current revision.'
    : '读取当前项目事实：名称、类型、读者、章节规模、结构、视角、作品设定正文、写作要求、文风，以及故事架构的前提、世界观与大纲。默认返回全文。传入 since_revision 时返回相对该修订号的字段差异。结果始终带当前修订号。'

  return {
    name: 'read_project_information',
    label: 'Read Project Information',
    description,
    parameters: Schema,
    execute: async (_id, params) => {
      const core = ProjectCoreRepository.get()
      if (!core) {
        throw new Error(text(
          '项目信息未初始化：ProjectCoreRepository.get() 没有返回项目核心记录。项目数据库可能未打开，或项目记录不存在。',
          'Project information is not initialized: ProjectCoreRepository.get() returned no project core. The project database may be closed, or the project record is missing.',
        ))
      }

      UpdateLedgerRepository.ensureInitialized()
      const currentRevision = UpdateLedgerRepository.getRevision(PROJECT_INFORMATION_RESOURCE).revision
      const currentSnapshot = snapshotProjectInformation(core)
      const fullText = formatProjectInformationText(core, language, currentRevision)
      const sinceRevision = params.since_revision

      if (sinceRevision === undefined) {
        return {
          content: [{ type: 'text', text: fullText }],
          details: { revision: currentRevision, mode: 'full' },
        }
      }

      if (!Number.isInteger(sinceRevision) || sinceRevision < 1) {
        throw new Error(text(
          `since_revision 必须是大于等于 1 的整数，收到的是 ${String(sinceRevision)}。当前修订号是 ${currentRevision}。`,
          `since_revision must be an integer >= 1; received ${String(sinceRevision)}. The current revision is ${currentRevision}.`,
        ))
      }

      if (sinceRevision === currentRevision) {
        return {
          content: [{
            type: 'text',
            text: text(
              `项目信息修订 ${currentRevision} 无更新。\n\n${fullText}`,
              `Project information revision ${currentRevision} has no updates.\n\n${fullText}`,
            ),
          }],
          details: { revision: currentRevision, mode: 'diff' },
        }
      }

      const previous = UpdateLedgerRepository.getProjectInformationSnapshot(sinceRevision)
      if (!previous) {
        return {
          content: [{
            type: 'text',
            text: text(
              `找不到修订 ${sinceRevision} 的项目信息快照（可能已被裁掉或从未保存），已退回全文。当前修订号是 ${currentRevision}。\n\n${fullText}`,
              `No project-information snapshot exists for revision ${sinceRevision} (it may have been pruned or never stored). Falling back to the full text. The current revision is ${currentRevision}.\n\n${fullText}`,
            ),
          }],
          details: { revision: currentRevision, mode: 'fallback' },
        }
      }

      try {
        const diff = formatProjectInformationDiff(
          previous,
          currentSnapshot,
          language,
          sinceRevision,
          currentRevision,
        )
        return {
          content: [{ type: 'text', text: `${diff}\n\n${text('当前修订号', 'Current revision')}: ${currentRevision}` }],
          details: { revision: currentRevision, mode: 'diff' },
        }
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error)
        return {
          content: [{
            type: 'text',
            text: text(
              `无法还原修订 ${sinceRevision} 到 ${currentRevision} 的差异：${reason}。已退回全文。\n\n${fullText}`,
              `Could not reconstruct the diff from revision ${sinceRevision} to ${currentRevision}: ${reason}. Falling back to the full text.\n\n${fullText}`,
            ),
          }],
          details: { revision: currentRevision, mode: 'fallback' },
        }
      }
    },
  }
}
