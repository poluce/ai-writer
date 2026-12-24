import type { AgentTool } from '@earendil-works/pi-agent-core'
import { Type } from 'typebox'

import { StringEnum } from './string-enum'
import type { RendererActionSink } from '../renderer-action'
import {
  writingLanguageText,
  type WritingLanguage,
} from '../../../src/shared/writing-language'
import {
  formatUnknownUiTarget,
  isDestructiveUiTarget,
  isUiTargetId,
  listUiTargetIds,
} from '../../../src/shared/ui-targets'
import { requestRendererReceipt } from './renderer-receipt'

const Action = StringEnum(['list', 'open', 'click'] as const, {
  description: 'list current operable targets, or open/click one stable target id.',
})

const Schema = Type.Object({
  action: Action,
  target: Type.Optional(Type.String({
    description: 'Stable UI target id such as rail.settings, settings.mcp, project.world-map, or novel-config.writingStyle. Required for open and click.',
  })),
})

export function isOperateAppDestructive(params: Record<string, unknown>): boolean {
  const action = String(params.action ?? '').toLowerCase().trim()
  if (action !== 'open' && action !== 'click') return false
  return isDestructiveUiTarget(String(params.target ?? ''))
}

export function createOperateAppTool(
  language: WritingLanguage,
  rendererAction: RendererActionSink,
): AgentTool<typeof Schema> {
  const text = (zhCN: string, enUS: string) => writingLanguageText(language, zhCN, enUS)
  const description = language === 'en-US'
    ? 'Operate the Vela interface the user can already click: list stable targets, or open/click a target such as the left rail, project tree, settings sections, bottom panel, assistant switcher, story-settings table of contents, new-project dialog, or export dialog. This only changes what the user sees. Domain writes still go through domain tools. Destructive targets (delete project, clear generated data, quit) require confirmation.'
    : '操作作者本来就能点击的软件界面：列出稳定目标，或打开/点击左侧栏、项目树、设置分类、底部面板、助手切换、作品设定目录、新建项目或导出对话框。本工具只改变作者看到的界面；领域写入仍走领域工具。删除项目、清除生成内容、退出应用等破坏性目标需要确认。'

  return {
    name: 'operate_app',
    label: 'Operate App',
    description,
    parameters: Schema,
    isWriteOperation: isOperateAppDestructive,
    execute: async (_id, params) => {
      const action = params.action
      if (action === 'list') {
        const receipt = await requestRendererReceipt(rendererAction, { type: 'operate_app', action: 'list' }, language)
        if (!receipt.ok) throw new Error(receipt.error)
        return {
          content: [{ type: 'text', text: receipt.summary }],
          details: { action: 'list', targets: listUiTargetIds() },
        }
      }

      const target = params.target?.trim() ?? ''
      if (!target) {
        throw new Error(text(
          'action 为 open 或 click 时必须提供 target。',
          'target is required when action is "open" or "click".',
        ))
      }
      if (!isUiTargetId(target)) {
        throw new Error(formatUnknownUiTarget(target, language))
      }

      const receipt = await requestRendererReceipt(
        rendererAction,
        { type: 'operate_app', action, target },
        language,
      )
      if (!receipt.ok) throw new Error(receipt.error)
      return {
        content: [{ type: 'text', text: receipt.summary }],
        details: { action, target },
      }
    },
  }
}
