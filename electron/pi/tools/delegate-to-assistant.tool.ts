import type { AgentTool } from '@earendil-works/pi-agent-core'
import { Type } from 'typebox'

import { StringEnum } from './string-enum'
import { writingLanguageText, type WritingLanguage } from '../../../src/shared/writing-language'
import {
  REVIEW_DIMENSION_KEYS,
  normalizeReviewDimensions,
  type ReviewDimensionKey,
} from '../../../src/shared/review-dimensions'
import type { RendererActionSink } from '../renderer-action'
import { availableGenerationModelIds, findConfiguredModel } from '../assistant-model-routing'
import { joinAvailableValues } from './tool-outcome'

export type DelegatableAssistantType = 'architect' | 'blueprint' | 'writer' | 'review'

export type AssistantDelegateHandler = (params: {
  target: DelegatableAssistantType
  task: string
  chapter_number?: number
  instructions?: string
  review_dimensions?: ReviewDimensionKey[]
  model_id?: string
}) => Promise<{
  success: boolean
  result?: string
  conversationId?: string
  reviewId?: number
  queued?: boolean
  error?: string
}>

const AssistantEnum = StringEnum([
  'architect',
  'blueprint',
  'writer',
  'review',
] as const, {
  description: '目标助手："architect"（架构助手，专职世界观/核心设定/故事前提与战力体系）、"blueprint"（细纲助手，专职故事大纲、单章细纲/场景节拍/出场人物与章末悬念）、"writer"（写作助手，专职章节正文起草/扩写/润色/改稿及同步人物与伏笔进度）或 "review"（审稿助手，专职章节草稿质量审查、前后文矛盾与伏笔排查、章节目标验收与审稿报告出具）',
})

const Schema = Type.Object({
  assistant: AssistantEnum,
  task: Type.String({
    description: '分配给目标助手的核心指令或推演目标（例如：撰写第5章正文、扩写打斗场景、审查草稿、规划细纲、扩充魔道宗门体系）。传递核心意图即可，严禁在此复制草稿正文、大纲或世界观设定；所有助手共享底层数据库，目标助手会自动调用其专属工具读取最新事实。',
  }),
  chapter_number: Type.Optional(Type.Integer({
    minimum: 1,
    description: '目标章节号（可选）。当任务针对具体章节时提供（例如撰写第N章正文、审查第N章草稿、规划第N章细纲）。目标助手将以此指针直接查取草稿、蓝图与连续性事实。',
  })),
  instructions: Type.Optional(Type.String({
    description: '作者提出的额外特殊要求、重点侧重维度或风格约束（可选，例如"重点关注打斗节奏"、"排查玉佩设定的前后矛盾"）。仅传递指示与关注点，严禁复制大段前文背景。',
  })),
  review_dimensions: Type.Optional(Type.Array(StringEnum(REVIEW_DIMENSION_KEYS), {
    description: '委派审稿（assistant="review"）时，作者要求优先、深入检查的维度，与主界面「AI 审稿」弹窗的勾选一致：continuity=剧情连贯性（与前文、前章是否矛盾）、logic=剧情合理性（因果、动机、常识）、character=角色状态（能力、位置、情感一致性）、foreshadow=前后章节串联（伏笔、悬念连贯）。省略时按全部维度审查；只列部分维度表示优先深查这几项，未列出的维度仍需覆盖。其它助手忽略此参数。',
  })),
  model_id: Type.Optional(Type.String({
    description: '本次委派使用的模型档案 id 或 modelName。省略时沿用该助手当前配置的模型。若要让后续委派继续使用新模型，先调用 manage_assistant_models 的 set。',
  })),
})

export function createDelegateToAssistantTool(
  language: WritingLanguage,
  handler: AssistantDelegateHandler,
  rendererAction?: RendererActionSink,
): AgentTool<typeof Schema> {
  const isEn = language === 'en-US'
  return {
    name: 'delegate_to_assistant',
    label: isEn ? 'Delegate to Assistant' : '委派助手任务',
    description: writingLanguageText(
      language,
      '向专门领域助手（架构助手、章节细纲助手、写作助手或审稿助手）派发任务。任务送出后立即返回，不等待对方完成。所有助手共享项目权威数据库并自带专属读取工具。委派写作或审稿任务前，系统会自动保存作者当前打开的单章草稿；保存失败会中止委派。委派时遵守【指针传递】原则：仅需指定目标助手、核心任务、目标章节（chapter_number，如适用）以及作者的关注重点（instructions）。委派审稿时，作者点名要重点检查的维度用 review_dimensions 传递（与主界面「AI 审稿」弹窗的勾选一致），不要塞进 instructions。可用 model_id 指定本次委派使用的模型；若要让该助手之后继续使用新模型，先调用 manage_assistant_models 的 set。严禁在此复制大段正文或设定，目标助手会以专业角色自行调用工具精准调取事实并深入推演。',
      'Dispatch a dedicated task to the Architecture Assistant, Chapter Brief Assistant, Writing Assistant, or Review Assistant. The tool returns as soon as the task is handed off and does not wait for that assistant to finish. All assistants share the project authoritative database and possess dedicated tools. Before a writing or review delegation, the system automatically saves the author\'s currently open chapter draft; if saving fails the delegation is aborted. Follow the "Pass Pointers, Not Payloads" principle: supply only the target assistant, core task, chapter_number (if applicable), and author focus instructions. For review delegations, pass the dimensions the author wants prioritized via review_dimensions (same options as the AI review dialog in the main workspace) instead of stuffing them into instructions. Pass model_id to run this delegation on a specific model. To keep using that model afterwards, call manage_assistant_models with action set. Never copy draft text or settings into the parameters; the target assistant will query the database directly using its own tools.',
    ),
    parameters: Schema,
    isWriteOperation: () => true,
    execute: async (_callId, params) => {
      const target = params.assistant
      const targetLabel = target === 'architect'
        ? (isEn ? 'Architecture Assistant' : '架构助手')
        : target === 'blueprint'
          ? (isEn ? 'Chapter Brief Assistant' : '细纲助手')
          : target === 'writer'
            ? (isEn ? 'Writing Assistant' : '写作助手')
            : (isEn ? 'Review Assistant' : '审稿助手')

      // 维度只对审稿有意义；其它助手带上该参数只会变成噪音，直接丢弃。
      const reviewDimensions = target === 'review'
        ? normalizeReviewDimensions(params.review_dimensions)
        : []

      const requestedModelId = params.model_id?.trim()
      if (requestedModelId) {
        const profile = findConfiguredModel(requestedModelId)
        if (!profile) {
          throw new Error(isEn
            ? `Model "${requestedModelId}" was not found. Available models: ${joinAvailableValues(availableGenerationModelIds(), language)}.`
            : `找不到模型「${requestedModelId}」。当前可用模型：${joinAvailableValues(availableGenerationModelIds(), language)}。`)
        }
      }

      // 写作/审稿委派前先请渲染层保存作者屏幕上未保存的草稿；保存失败就中止委派，
      // 避免目标助手读到数据库旧稿却把修改/报告绑在新版本上。
      let savedDraftSummary = ''
      if ((target === 'review' || target === 'writer') && rendererAction) {
        const saveResult = await rendererAction({
          type: 'save_draft_for_ai',
          ...(params.chapter_number === undefined ? {} : { chapterNumber: params.chapter_number }),
        })
        if (saveResult && !saveResult.ok) {
          throw new Error(isEn
            ? `Could not save the current draft before ${target === 'review' ? 'review' : 'writing'}: ${saveResult.error}`
            : `${target === 'review' ? '审稿' : '写作'}前保存当前草稿失败：${saveResult.error}`)
        }
        savedDraftSummary = saveResult?.ok ? saveResult.summary : ''
      }

      const response = await handler({
        target,
        task: params.task,
        chapter_number: params.chapter_number,
        instructions: params.instructions,
        ...(reviewDimensions.length > 0 ? { review_dimensions: reviewDimensions } : {}),
        ...(requestedModelId ? { model_id: requestedModelId } : {}),
      })

      if (!response.success || !response.conversationId) {
        throw new Error(
          response.error
            || (isEn
              ? `Failed to dispatch the task to ${targetLabel}${params.chapter_number ? ` for chapter ${params.chapter_number}` : ''}: the assistant conversation was not created and no error message was returned.`
              : `向${targetLabel}派发任务失败${params.chapter_number ? `（第 ${params.chapter_number} 章）` : ''}：没有建立目标助手会话，也没有返回错误原因。`),
        )
      }

      const queuedNote = response.queued
        ? writingLanguageText(language, '对方当前正忙，任务已排队，轮到后会开始执行。', ' The assistant is busy; the task is queued and will start when its current turn finishes.')
        : ''

      return {
        content: [{
          type: 'text',
          text: writingLanguageText(
            language,
            `已向${targetLabel}派发任务。对方已收到来自项目助手的任务委派，正在其会话中执行。对方完成后必须调用 report_to_lead 向你回报；对方如果没有调用这个工具，你一定收不到完成消息。不要等待或复述其尚未完成的结果；请告知作者到对应助手面板查看进度。${queuedNote}`,
            `Dispatched the task to the ${targetLabel}. That assistant has received the delegation and is working in its own conversation. After finishing, it must call report_to_lead to report back to you; if it does not call that tool, you will definitely not receive the completion message. Do not wait for or restate an unfinished result; tell the author to follow progress in that assistant panel.${queuedNote}`,
          ),
        }],
        details: {
          assistant: target,
          conversationId: response.conversationId,
          dispatched: true,
          ...(response.queued ? { queued: true } : {}),
          ...(reviewDimensions.length === 0 ? {} : { reviewDimensions }),
          ...(savedDraftSummary ? { savedDraft: savedDraftSummary } : {}),
        },
      }
    },
  }
}
