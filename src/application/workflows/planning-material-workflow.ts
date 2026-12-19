import type { ProjectSessionContext } from '../../shared/ipc-channels'
import { projectSessionContextFromProject, sameProjectSessionContext } from '../../shared/project-session-context'
import { localize } from '../../i18n/core'
import type { Locale } from '../../i18n/types'
import { getI18nState } from '../ui/i18n'
import { useProjectStore } from '../../stores/project-store'
import { workflowResourceKey, type WorkflowDefinition } from '../../stores/workflow-store'
import type { PlanningMaterial } from '../../services/knowledge-service'

export interface PlanningMaterialWorkflowParams {
  projectSession: ProjectSessionContext
  materials: readonly PlanningMaterial[]
}

export interface PlanningMaterialCharacterWorkflowParams extends PlanningMaterialWorkflowParams {
  generationModelId: string
}

export function createPlanningMaterialCharacterExtractionWorkflow(
  params: PlanningMaterialCharacterWorkflowParams,
  uiLocale: Locale = getI18nState().locale,
): WorkflowDefinition {
  const text = (zhCNText: string, enUSText: string) => localize(uiLocale, zhCNText, enUSText)
  if (!sameProjectSessionContext(
    params.projectSession,
    projectSessionContextFromProject(useProjectStore.getState().currentProject),
  )) throw new Error(text(
    '当前项目已切换，无法提取角色卡',
    'The project changed, so character cards cannot be extracted.',
  ))
  const generationModelId = params.generationModelId.trim()
  if (!generationModelId) throw new Error(text(
    '缺少已确认的生成模型',
    'No confirmed generation model is available.',
  ))
  const projectSession = Object.freeze({ ...params.projectSession })
  const materials = params.materials.map(material => Object.freeze({ ...material }))

  return {
    type: 'post_process',
    title: text('从创作资料提取角色卡', 'Extract character cards from planning material'),
    projectPath: projectSession.projectPath,
    projectSession,
    generationModelId,
    uiLocale,
    resourceKeys: [workflowResourceKey('character-roster')],
    steps: [
      {
        name: text('生成待确认角色卡', 'Generate character-card candidates'),
        description: text('只生成资料中的明确事实，确认前不写入角色名单', 'Generate only explicit facts without changing the roster before confirmation'),
        executor: async (step, context, callbacks) => {
          const { ExtractPlanningMaterialCharactersCommand } = await import('./commands/planning-material.command')
          return new ExtractPlanningMaterialCharactersCommand(materials).execute({ step, context, callbacks })
        },
      },
      {
        name: text('确认并导入角色卡', 'Confirm and import character cards'),
        description: text('把已确认候选原子合并到角色名单，并保留作者手工字段', 'Atomically merge confirmed candidates while preserving author-edited fields'),
        executor: async (step, context, callbacks) => {
          const { CommitPlanningMaterialCharactersCommand } = await import('./commands/planning-material.command')
          await new CommitPlanningMaterialCharactersCommand().execute({ step, context, callbacks })
        },
      },
    ],
    onComplete: {
      mode: 'silent',
      message: text('创作资料角色卡已导入', 'Character cards from the planning material were imported'),
    },
  }
}
