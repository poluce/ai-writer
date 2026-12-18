import { useState } from 'react'
import { useLayoutStore } from '../../../stores/layout-store'
import { useLLMStore } from '../../../stores/llm-store'
import { useWorkflowStore } from '../../../stores/workflow-store'
import { generationFieldLabels, type GeneratableField } from '../../../shared/novel-config-generation'
import { resolveWritingLanguage } from '../../../shared/writing-language'
import type { ProjectData } from '../../../shared/ipc-channels'
import type { I18nLocale, I18nText } from '../../i18n/use-i18n'
import { toast } from '../../ui/Toast'
import {
  captureProjectSession,
  isProjectSessionPath,
} from '../../project-session-gate'
import { NOVEL_CONFIG_FIELD_IDS, type ProseFieldKey } from './novel-config-content'
import {
  buildFieldGenerationStep,
  buildFieldGenerationWorkflowContext,
} from './novel-config-generation'

export interface NovelConfigGenerationOptions {
  projectKey: string
  currentProject: ProjectData | null
  locale: I18nLocale
  text: I18nText
  setEditingField: (field: ProseFieldKey | null) => void
  setActiveSection: (id: string) => void
  markSaved: () => void
}

export interface NovelConfigGeneration {
  generatingField: GeneratableField | null
  handleFieldGenerate: (fieldKey: GeneratableField) => Promise<void>
}

/**
 * 单字段生成的动作生命周期：模型可用性检查、冻结会话、
 * 生成中状态、通知/日志以及成功后的保存状态回执。
 */
export function useNovelConfigGeneration({
  projectKey,
  currentProject,
  locale,
  text,
  setEditingField,
  setActiveSection,
  markSaved,
}: NovelConfigGenerationOptions): NovelConfigGeneration {
  const [generatingField, setGeneratingField] = useState<GeneratableField | null>(null)

  const handleFieldGenerate = async (fieldKey: GeneratableField) => {
    const projectSession = captureProjectSession(currentProject)
    if (!projectSession || !isProjectSessionPath(projectSession, projectKey)) return
    const effectiveModelId = useLLMStore.getState().resolveTaskModelId('outline')
    if (!effectiveModelId) {
      toast.warning(text('请先在「设置 → AI 生成模型」中配置默认模型', 'Configure an AI model in Settings first.'))
      useLayoutStore.getState().openSettings('llm')
      return
    }
    if (generatingField) return

    setEditingField(null)
    setActiveSection(NOVEL_CONFIG_FIELD_IDS[fieldKey])
    setGeneratingField(fieldKey)
    const [fieldNameZh, fieldNameEn] = generationFieldLabels(fieldKey)
    const fieldName = text(fieldNameZh, fieldNameEn)
    const addLog = useWorkflowStore.getState().addLog

    toast.info(text(`正在生成【${fieldName}】...`, `Generating "${fieldName}"...`))
    try {
      addLog('info', text(`正在生成【${fieldName}】...`, `Generating "${fieldName}"...`))
      const { GenerateFieldCommand } = await import('../../../application/workflows/commands/generate-field.command')
      const cmd = new GenerateFieldCommand(fieldKey)
      const context = buildFieldGenerationWorkflowContext({
        projectSession,
        writingLanguage: resolveWritingLanguage(currentProject?.novelConfig?.writingLanguage),
        uiLocale: locale,
        generationModelId: effectiveModelId,
      })
      await cmd.execute({
        step: buildFieldGenerationStep(fieldKey, fieldName),
        context,
        callbacks: {
          log: (msg: string) => addLog('info', msg),
          setProgress: () => {},
          appendText: () => {},
        },
      })
      markSaved()
      toast.success(text(`【${fieldName}】生成完成！`, `"${fieldName}" generated successfully!`))
      addLog('info', text(`【${fieldName}】已生成并保存`, `"${fieldName}" was generated and saved.`))
    } catch (e) {
      console.error('[NovelConfigEditor] 字段生成失败:', e)
      const errorMsg = e instanceof Error ? e.message : String(e)
      toast.error(text(`生成失败：${errorMsg}`, `Generation failed: ${errorMsg}`))
      addLog('error', text(`生成失败：${errorMsg}`, `Generation failed: ${errorMsg}`))
    } finally {
      setGeneratingField(null)
    }
  }

  return { generatingField, handleFieldGenerate }
}
