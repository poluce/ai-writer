import { workflowResourceKey, type WorkflowDefinition } from '../../stores/workflow-store'
import type { DraftMeta } from '../../services/draft-index'

import type { DraftStatus } from '../../shared/draft-status'
import type { ProjectSessionContext } from '../../shared/ipc-channels'
import { sameProjectPathKey } from '../../shared/project-session-context'
import { FINALIZATION_SHARED_WRITE_RESOURCE_KINDS } from '../../shared/workflow-resource-claims'
import { localize } from '../../i18n/core'
import type { Locale } from '../../i18n/types'
import { getI18nState } from '../ui/i18n'
import { dbBlueprintGetWithSession } from '../../services/clients/blueprint-client'
import { dbDraftGetFinalizedWithSession, dbDraftGetFullWithSession, dbDraftGetMetaWithSession, dbDraftListWithSession } from '../../services/clients/draft-client'
import { dbContinuityReadSourceWithSession } from '../../services/clients/project-data-client'


export type { DraftStatus, DraftMeta }

export interface ChapterInfo {
  projectPath: string
  chapterNumber: number
  title: string
  role: string
  purpose: string
  characters: string[]
  keyEvents: string
  suspenseHook?: string
  userGuidance?: string
  wordsTarget?: number
  knowledgeQueryHint?: string
}

export interface FrozenDraftSourceIdentity {
  readonly id: number
  readonly chapterNumber: number
  readonly version: number
  readonly status: DraftStatus
  readonly contentRevision: number
}

export interface FinalizeOnlyParams {
  projectPath: string
  chapterNumber: number
  chapterTitle: string
  draftPath: string
  draftContent: string
  snapshot?: import('../../services/finalization-snapshot').FinalizationSnapshot
}

export interface FinalizeRetryParams {
  projectPath: string
  chapterNumber: number
  chapterTitle: string
  /** 继续同一次定稿中尚未完成的后处理，不重新提交正文。 */
  retryPostProcess: {
    stepKey?: string
  }
}

const CHAPTER_CONTEXT_READ_RESOURCE_KEYS = Object.freeze([
  workflowResourceKey('novel-config'),
  workflowResourceKey('architecture'),
  workflowResourceKey('blueprints'),
])

const FINALIZE_SHARED_WRITE_RESOURCE_KEYS = Object.freeze([
  ...FINALIZATION_SHARED_WRITE_RESOURCE_KINDS.map(kind => workflowResourceKey(kind)),
])

function finalizeWriteResourceKeys(chapterNumber: number): readonly string[] {
  return Object.freeze([
    workflowResourceKey('chapter', chapterNumber),
    ...FINALIZE_SHARED_WRITE_RESOURCE_KEYS,
  ])
}

function workflowProjectSession(
  projectPath: string,
  sourceProjectSession: ProjectSessionContext,
  uiLocale: Locale = chapterWorkflowLocale(),
): ProjectSessionContext {
  if (!sameProjectPathKey(sourceProjectSession.projectPath, projectPath)) {
    throw new Error(localize(
      uiLocale,
      '工作流项目会话与目标路径不匹配',
      'Workflow project session does not match the target path',
    ))
  }
  return Object.freeze({ ...sourceProjectSession })
}

function chapterWorkflowLocale(locale?: Locale): Locale {
  return locale ?? getI18nState().locale
}

export async function parseDraftMeta(
  filePath: string,
  expectedProjectPath: string,
  projectSession: ProjectSessionContext,
): Promise<DraftMeta | null> {
  if (!sameProjectPathKey(projectSession.projectPath, expectedProjectPath)) {
    throw new Error('读取草稿元数据时项目会话与目标路径不匹配')
  }

  // 优先处理 vela://draft/{id} 纯数字 ID 格式（DB 化后的标准路径）
  const idMatch = filePath.match(/^vela:\/\/(?:draft|manuscript)\/(\d+)$/)
  if (idMatch) {
    const draftId = parseInt(idMatch[1])
    const dbMeta = await dbDraftGetMetaWithSession(projectSession, draftId, expectedProjectPath)
    if (!dbMeta) return null
    return {
      ...dbMeta,
      status: dbMeta.status as DraftStatus,
      source: dbMeta.source as 'write' | 'rewrite',
      fileName: `draft_v${dbMeta.version}.md`,
      filePath: `vela://draft/${dbMeta.id}`,
    } as unknown as DraftMeta
  }

  // 兼容旧格式 draft_v(\d+).md 和 vela://draft/ch{N}/v{V}
  const versionMatch = filePath.match(/v(\d+)(?:\.md)?$/)
  if (!versionMatch) return null
  const version = parseInt(versionMatch[1])

  const chMatch = filePath.match(/ch(\d+)/)
  if (!chMatch) return null
  const chapterNumber = parseInt(chMatch[1])

  const drafts = await dbDraftListWithSession(projectSession, chapterNumber, expectedProjectPath)
  const d = drafts.find((draft) => draft.version === version)
  return d ? (d as unknown as DraftMeta) : null
}

export function createFinalizeWorkflow(
  params: FinalizeOnlyParams | FinalizeRetryParams,
  sourceProjectSession: ProjectSessionContext,
): WorkflowDefinition {
  const uiLocale = chapterWorkflowLocale()
  const text = (zhCNText: string, enUSText: string) => localize(uiLocale, zhCNText, enUSText)
  const { projectPath, chapterNumber, chapterTitle } = params
  const projectSession = workflowProjectSession(projectPath, sourceProjectSession, uiLocale)
  const retry = 'retryPostProcess' in params ? params.retryPostProcess : undefined
  const common = {
    // 同一章的再次定稿（包括正文已定稿后继续未完成的后处理）复用同一个运行标识，
    // 因此在任务面板中只保留一条定稿记录，而不是另起一条修复记录。
    runId: `finalize-${projectSession.projectId}-chapter-${chapterNumber}`,
    type: 'chapter_finalize' as const,
    projectPath,
    projectSession,
    uiLocale,
    resourceKeys: finalizeWriteResourceKeys(chapterNumber),
    readResourceKeys: CHAPTER_CONTEXT_READ_RESOURCE_KEYS,
    title: text(
      `定稿 — 第${chapterNumber}章 ${chapterTitle}`,
      `Finalize — Chapter ${chapterNumber} ${chapterTitle}`,
    ),
  }

  if (retry) {
    return {
      ...common,
      steps: [
        {
          name: text('完成后处理', 'Finish post-processing'),
          description: text(
            '继续定稿中未完成的章节要点、连续性事实和角色状态生成',
            'Finish the remaining chapter notes, continuity facts, and character state work from the finalized manuscript',
          ),
          executor: async (_step, context, callbacks) => {
            const { useProjectStore } = await import('../../stores/project-store')
            const { projectSessionContextFromProject, sameProjectSessionContext } = await import('../../shared/project-session-context')
            const { requireWorkflowProjectSession } = await import('../../services/workflows/workflow-project-session')
            const projectSession = requireWorkflowProjectSession(context)
            const project = useProjectStore.getState().currentProject
            if (!project || !sameProjectSessionContext(projectSession, projectSessionContextFromProject(project))) {
              throw new Error(text(
                '当前项目已切换，继续定稿已停止',
                'The project changed, so the finalization could not continue.',
              ))
            }

            const draftMeta = await dbDraftGetFinalizedWithSession(projectSession, chapterNumber, projectPath)
            if (!draftMeta) throw new Error(text(
              `第 ${chapterNumber} 章的定稿记录未获取到`,
              `The finalized record for Chapter ${chapterNumber} could not be found.`,
            ))
            const full = await dbDraftGetFullWithSession(projectSession, draftMeta.id, projectPath)
            if (!full) throw new Error(text(
              `正文提取失败: ID=${draftMeta.id}`,
              `Could not read finalized manuscript content: ID=${draftMeta.id}`,
            ))
            const finalizedSource = await dbContinuityReadSourceWithSession(projectSession, draftMeta.id, projectPath)
            if (
              finalizedSource.status !== 'valid'
              || finalizedSource.snapshot.content !== full.content
            ) throw new Error(text(
              '定稿正文来源收据已失效',
              'The finalized manuscript source receipt is stale.',
            ))

            let resolvedChapterTitle = text(`第${chapterNumber}章`, `Chapter ${chapterNumber}`)
            let chapterEntities: string[] = []
            try {
              const bp = await dbBlueprintGetWithSession(projectSession, chapterNumber, projectPath)
              if (bp?.title) resolvedChapterTitle = bp.title
              if (Array.isArray(bp?.characters)) chapterEntities = bp.characters
            } catch { /* 蓝图读取失败时使用默认标题 */ }

            const { RunFinalizePostProcessCommand } = await import('./commands/finalize-chapter.command')
            await new RunFinalizePostProcessCommand({
              project,
              chapterNumber,
              chapterTitle: resolvedChapterTitle,
              draftContent: full.content,
              draftId: draftMeta.id,
              finalizedSource: finalizedSource.snapshot.source,
              sourceLabel: text(
                `第${chapterNumber}章定稿`,
                `Chapter ${chapterNumber} finalized manuscript`,
              ),
              onlyFailed: true,
              stepKey: retry.stepKey,
              chapterEntities,
            }).execute({ step: {}, context, callbacks })

            const { globalEventBus } = await import('../../shared/event-bus')
            globalEventBus.emit('REFRESH_RESOURCE', {
              resources: ['fileTree', 'characterCards', 'drafts'],
              projectPath,
              projectSession,
            })
          },
        },
      ],
      onComplete: {
        mode: 'open',
        message: text(
          `第${chapterNumber}章定稿已完成`,
          `Chapter ${chapterNumber} finalization completed`,
        ),
      },
    }
  }

  const commitParams = params as FinalizeOnlyParams
  const chapterInfo: ChapterInfo = {
    projectPath: commitParams.projectPath,
    chapterNumber: commitParams.chapterNumber,
    title: commitParams.chapterTitle,
    role: '',
    purpose: '',
    characters: [],
    keyEvents: '',
  }
  return {
    ...common,
    steps: [
      {
        name: text('定稿', 'Finalize chapter'),
        description: text(
          '提交定稿到数据库并生成章节要点、连续性事实和角色状态',
          'Commit the finalized chapter and update chapter notes, continuity facts, and character states',
        ),
        executor: async (step, context, callbacks) => {
          const { FinalizeChapterCommand } = await import('./commands/finalize-chapter.command')
          const cmd = new FinalizeChapterCommand({
            draftPath: commitParams.draftPath,
            draftContent: commitParams.draftContent,
            chapterNumber: commitParams.chapterNumber,
            chapterInfo,
            snapshot: commitParams.snapshot,
          })
          return cmd.execute({ step, context, callbacks })
        },
      },
    ],
    // 定稿界面结算只由携带 immutable snapshot 的 FINALIZE_COMPLETE 完成；不要在
    // workflow onComplete 中重新读 DB 并打开/覆盖旧 tab。
    onComplete: {
      mode: 'silent',
      message: text(
        `第${commitParams.chapterNumber}章已定稿。`,
        `Chapter ${commitParams.chapterNumber} finalized.`,
      ),
    },
  }
}
