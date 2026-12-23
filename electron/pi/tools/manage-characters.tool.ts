import type { AgentTool } from '@earendil-works/pi-agent-core'

import { isProjectDatabaseOpen } from '../../database-lifecycle'
import { writingLanguageText, type WritingLanguage } from '../../../src/shared/writing-language'
import { capturePiProjectContext } from '../project-context'
import type { RendererActionSink } from '../renderer-action'
import {
  isManageCharactersWrite,
  resolveManageCharactersAction,
} from './manage-characters/actions'
import type { LanguageText } from './manage-characters/context'
import { dispatchManageCharactersAction } from './manage-characters/dispatch'
import {
  describeManageCharactersTool,
  MANAGE_CHARACTERS_TOOL_LABEL,
  MANAGE_CHARACTERS_TOOL_NAME,
} from './manage-characters/metadata'
import { ManageCharactersSchema } from './manage-characters/schema'

export {
  CHARACTER_ACTIONS,
  isManageCharactersWrite,
} from './manage-characters/actions'

export interface ManageCharactersToolOptions {
  /** 审稿助手等只读角色：只允许查询，写入动作在工具层直接拒绝。 */
  readOnly?: boolean
}

/**
 * Thin `manage_characters` registration entry.
 *
 * Guards and registration metadata live here; action-specific validation,
 * repository commits and presentation are split into `./manage-characters/*`.
 */
export function createManageCharactersTool(
  language: WritingLanguage,
  rendererAction: RendererActionSink,
  options: ManageCharactersToolOptions = {},
): AgentTool<typeof ManageCharactersSchema> {
  const isEn = language === 'en-US'
  const text: LanguageText = (zhCN, enUS) => writingLanguageText(language, zhCN, enUS)

  return {
    name: MANAGE_CHARACTERS_TOOL_NAME,
    label: MANAGE_CHARACTERS_TOOL_LABEL,
    description: describeManageCharactersTool(Boolean(options.readOnly), isEn),
    parameters: ManageCharactersSchema,
    isWriteOperation: isManageCharactersWrite,
    execute: async (_id, params) => {
      if (options.readOnly && isManageCharactersWrite(params)) {
        throw new Error(text(
          `本助手为只读审稿角色，不能执行写动作 ${String(params.action ?? '')}。`,
          `This assistant is read-only for review and cannot run write action ${String(params.action ?? '')}.`,
        ))
      }

      if (!capturePiProjectContext()) {
        throw new Error(text(
          '未打开小说项目：capturePiProjectContext() 没有返回当前项目会话。',
          'No novel project is currently open: capturePiProjectContext() returned no project session.',
        ))
      }
      if (!isProjectDatabaseOpen()) {
        throw new Error(text(
          '项目数据库未初始化：isProjectDatabaseOpen() 为 false。',
          'Project database is not initialized: isProjectDatabaseOpen() is false.',
        ))
      }

      const action = resolveManageCharactersAction(params)
      return dispatchManageCharactersAction(action, params, { text, isEn, rendererAction })
    },
  }
}
