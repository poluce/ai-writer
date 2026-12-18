import type { NovelConfig, ProjectSessionContext } from '../../../shared/ipc-channels'
import {
  isGenerationFieldEnabled,
  NOVEL_CONFIG_GENERATION_CHAIN,
  previousGenerationSteps,
  type GeneratableField,
} from '../../../shared/novel-config-generation'
import type { WritingLanguage } from '../../../shared/writing-language'
import type { WorkflowContext } from '../../../services/workflows/workflow-contracts'
import type { I18nLocale, I18nText } from '../../i18n/use-i18n'

export type FillGapsAction =
  | { kind: 'generate'; field: GeneratableField }
  | { kind: 'manual-reference' }
  | { kind: 'complete' }

/** 单字段生成的上下文提示：基础坐标 + 链条中该字段之前的已启用字段。 */
export function buildFieldGenerationContext(
  field: GeneratableField,
  config: NovelConfig,
  text: I18nText,
): string {
  const basics = [
    text('类型', 'Genre'),
    text('目标受众', 'Audience'),
    text('故事结构', 'Story structure'),
    text('叙事视角', 'Point of view'),
    text('篇幅', 'Length'),
  ]
  const previous = previousGenerationSteps(field, config)
    .map(step => text(step.labels[0], step.labels[1]))
  return [...basics, ...previous].join(' · ')
}

/** 「补齐设定」的纯决策：先补第一个启用且为空的字段，其次提示参考作品，最后提示已完整。 */
export function resolveFillGapsAction(config: NovelConfig): FillGapsAction {
  const next = NOVEL_CONFIG_GENERATION_CHAIN.find(
    step => isGenerationFieldEnabled(step.key, config) && !String(config[step.key] ?? '').trim(),
  )
  if (next) return { kind: 'generate', field: next.key }
  if (!String(config.referenceWorks ?? '').trim()) return { kind: 'manual-reference' }
  return { kind: 'complete' }
}

export function buildFieldGenerationStep(fieldKey: GeneratableField, fieldName: string) {
  return {
    id: `step-${fieldKey}`,
    commandId: 'generate-field',
    name: fieldName,
    params: {},
  }
}

export interface FieldGenerationWorkflowInput {
  projectSession: ProjectSessionContext
  writingLanguage: WritingLanguage
  uiLocale: I18nLocale
  generationModelId: string
  runId?: string
}

/** 把单字段生成动作序列化为工作流上下文；默认按时间戳生成 runId。 */
export function buildFieldGenerationWorkflowContext({
  projectSession,
  writingLanguage,
  uiLocale,
  generationModelId,
  runId = `field-${Date.now()}`,
}: FieldGenerationWorkflowInput): WorkflowContext {
  return {
    runId,
    projectPath: projectSession.projectPath,
    projectSession,
    writingLanguage,
    uiLocale,
    data: {},
    cancelled: false,
    generationModelId,
  }
}
