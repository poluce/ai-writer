import type { AgentTool } from '@earendil-works/pi-agent-core'
import { Type } from 'typebox'

import { StringEnum } from './string-enum'
import {
  availableGenerationModelIds,
  listAssistantModelCatalog,
  setAssistantModel,
  type SetAssistantModelFailure,
} from '../assistant-model-routing'
import { joinAvailableValues } from './tool-outcome'
import type { RendererActionSink } from '../renderer-action'
import {
  writingLanguageText,
  type WritingLanguage,
} from '../../../src/shared/writing-language'
import { ASSISTANT_TYPES } from '../../../src/shared/agent-conversation-archive'

export const MANAGE_ASSISTANT_MODEL_ACTIONS = ['list', 'set'] as const

export type ManageAssistantModelAction = typeof MANAGE_ASSISTANT_MODEL_ACTIONS[number]

const Schema = Type.Object({
  action: Type.Optional(StringEnum(MANAGE_ASSISTANT_MODEL_ACTIONS, {
    description: 'Operation: "list" (show configured models and each assistant\'s current model, default) or "set" (assign a model to one assistant).',
  })),
  assistant: Type.Optional(StringEnum(ASSISTANT_TYPES, {
    description: 'Target assistant for set: "general" (lead assistant), "architect", "blueprint", "writer", or "review". Architect and blueprint share the planning model.',
  })),
  model_id: Type.Optional(Type.String({
    description: 'Model profile id or modelName from the list action. Required for set.',
  })),
})

export function isManageAssistantModelsWrite(params: Record<string, unknown>): boolean {
  return String(params.action ?? 'list').toLowerCase().trim() === 'set'
}

function assistantLabel(assistant: string, language: WritingLanguage): string {
  if (assistant === 'architect') return writingLanguageText(language, '架构助手', 'Architecture Assistant')
  if (assistant === 'blueprint') return writingLanguageText(language, '细纲助手', 'Chapter Brief Assistant')
  if (assistant === 'writer') return writingLanguageText(language, '写作助手', 'Writing Assistant')
  if (assistant === 'review') return writingLanguageText(language, '审稿助手', 'Review Assistant')
  return writingLanguageText(language, '主助手', 'Lead Assistant')
}

function formatSetFailure(failure: SetAssistantModelFailure, language: WritingLanguage): string {
  const available = (ids: readonly string[]) => joinAvailableValues(ids, language)
  switch (failure.code) {
    case 'unknown_assistant':
      return writingLanguageText(
        language,
        `未知助手「${failure.assistant}」。可用助手：${ASSISTANT_TYPES.join('、')}。`,
        `Unknown assistant "${failure.assistant}". Available assistants: ${ASSISTANT_TYPES.join(', ')}.`,
      )
    case 'empty_model_id':
      return writingLanguageText(
        language,
        `model_id 为空。当前可用模型：${available(availableGenerationModelIds())}。`,
        `model_id is empty. Available models: ${available(availableGenerationModelIds())}.`,
      )
    case 'no_models':
      return writingLanguageText(
        language,
        'models.json 里没有配置任何模型档案。',
        'No model profiles are configured in models.json.',
      )
    case 'model_not_found':
      return writingLanguageText(
        language,
        `找不到模型「${failure.modelId}」。当前可用模型：${available(failure.availableModelIds)}。`,
        `Model "${failure.modelId}" was not found. Available models: ${available(failure.availableModelIds)}.`,
      )
    case 'embedding_only':
      return writingLanguageText(
        language,
        `模型「${failure.modelId}」只能用于向量检索。当前可用生成模型：${available(failure.availableModelIds)}。`,
        `Model "${failure.modelId}" is embedding-only. Available generation models: ${available(failure.availableModelIds)}.`,
      )
    case 'config_unreadable':
      return writingLanguageText(
        language,
        `全局配置无法读取，未覆盖原文件：${failure.reason}`,
        `Global config is unreadable and was not overwritten: ${failure.reason}`,
      )
    case 'config_write_failed':
      return writingLanguageText(
        language,
        `写入全局配置失败：${failure.reason}`,
        `Could not write global config: ${failure.reason}`,
      )
    case 'routing_unreadable':
      return writingLanguageText(
        language,
        `写入后无法读回助手「${failure.assistant}」的模型路由。`,
        `Assistant "${failure.assistant}" routing could not be read back after writing.`,
      )
  }
}

function formatCatalog(language: WritingLanguage): string {
  const catalog = listAssistantModelCatalog()
  const modelLines = catalog.models.length === 0
    ? writingLanguageText(language, '（没有可用的生成模型）', '(No generation models are configured)')
    : catalog.models.map((model) => {
      const channel = model.channelName ? ` / ${model.channelName}` : ''
      return `- ${model.id} | ${model.name} | ${model.modelName} | ${model.provider}${channel}`
    }).join('\n')

  const assistantLines = catalog.assistants.map((entry) => {
    const resolved = entry.resolvedModelId
      ? `${entry.resolvedModelId}${entry.resolvedModelName ? ` (${entry.resolvedModelName})` : ''}`
      : writingLanguageText(language, '未解析到模型', 'no resolved model')
    const source = entry.followsDefault
      ? writingLanguageText(language, '跟随全局默认', 'follows global default')
      : writingLanguageText(language, `已指定 ${entry.configuredModelId}`, `assigned ${entry.configuredModelId}`)
    return `- ${entry.assistant} / ${assistantLabel(entry.assistant, language)} / ${entry.taskKey}: ${resolved}; ${source}`
  }).join('\n')

  return writingLanguageText(
    language,
    `全局默认模型：${catalog.defaultModelId ?? '未设置'}\n可用生成模型：\n${modelLines}\n各助手当前模型：\n${assistantLines}\n架构助手与细纲助手共用 planning 环节模型。`,
    `Global default model: ${catalog.defaultModelId ?? 'unset'}\nAvailable generation models:\n${modelLines}\nCurrent assistant models:\n${assistantLines}\nArchitecture and Chapter Brief assistants share the planning model.`,
  )
}

export function createManageAssistantModelsTool(
  language: WritingLanguage,
  rendererAction?: RendererActionSink,
): AgentTool<typeof Schema, unknown> {
  const text = (zhCN: string, enUS: string) => writingLanguageText(language, zhCN, enUS)
  return {
    name: 'manage_assistant_models',
    label: language === 'en-US' ? 'Manage Assistant Models' : '管理助手模型',
    description: text(
      '查看或更换各助手使用的生成模型。list 列出可用模型、全局默认模型和主助手/架构/细纲/写作/审稿当前实际使用的模型；set 把指定助手换成某个模型。架构助手与细纲助手共用规划模型。下属助手因服务不可用失败时，先 list 再 set，然后重新委派。set 需要用户确认。',
      'Inspect or change the generation model used by each assistant. list shows available models, the global default, and the model currently resolved for the lead, architecture, brief, writing, and review assistants. set assigns a model to one assistant. Architecture and brief assistants share the planning model. If a subordinate fails because its provider is unavailable, list the models, set a working one, then delegate again. set requires user confirmation.',
    ),
    parameters: Schema,
    isWriteOperation: isManageAssistantModelsWrite,
    execute: async (_id, params) => {
      const action = (params.action ?? 'list') as ManageAssistantModelAction
      if (action === 'list') {
        return {
          content: [{ type: 'text', text: formatCatalog(language) }],
          details: listAssistantModelCatalog(),
        }
      }

      if (action !== 'set') {
        throw new Error(text(
          `未知操作：${String(action)}。可用操作：${MANAGE_ASSISTANT_MODEL_ACTIONS.join(', ')}。`,
          `Unknown action: ${String(action)}. Available actions: ${MANAGE_ASSISTANT_MODEL_ACTIONS.join(', ')}.`,
        ))
      }

      if (!params.assistant) {
        throw new Error(text(
          `缺少 assistant 参数。可用助手：${ASSISTANT_TYPES.join('、')}。`,
          `The assistant argument is required. Available assistants: ${ASSISTANT_TYPES.join(', ')}.`,
        ))
      }
      if (!params.model_id?.trim()) {
        throw new Error(text(
          `缺少 model_id 参数。当前可用模型：${joinAvailableValues(availableGenerationModelIds(), language)}。`,
          `The model_id argument is required. Available models: ${joinAvailableValues(availableGenerationModelIds(), language)}.`,
        ))
      }

      const result = setAssistantModel(params.assistant, params.model_id)
      if (!result.ok) {
        throw new Error(formatSetFailure(result.failure, language))
      }

      if (rendererAction) {
        await rendererAction({ type: 'refresh_model_routing' })
      }

      const shared = result.sharedAssistants.length > 0
        ? text(
          `同时生效的助手：${result.sharedAssistants.join('、')}。`,
          `Also applied to: ${result.sharedAssistants.join(', ')}.`,
        )
        : ''

      return {
        content: [{
          type: 'text',
          text: text(
            `${assistantLabel(params.assistant, language)}已改用模型 ${result.snapshot.resolvedModelId}（${result.snapshot.resolvedModelName ?? result.snapshot.resolvedModelId}）。${shared}`,
            `${assistantLabel(params.assistant, language)} now uses model ${result.snapshot.resolvedModelId} (${result.snapshot.resolvedModelName ?? result.snapshot.resolvedModelId}). ${shared}`.trim(),
          ),
        }],
        details: result,
      }
    },
  }
}
