/**
 * data 领域 IPC 频道/类型契约。
 *
 * 由 src/shared/ipc-channels.ts 聚合导出，保持 channel 名、参数与返回值类型不变。
 */
import type { AuthoritativeChapterSequence } from '../authoritative-chapter-sequence'
import type { BlueprintData } from '../blueprint'
import type { CharacterRosterCommitReceipt, CharacterRosterCommitRequest, CharacterRosterSnapshot } from '../character-roster'
import type { ConsistencyExemption } from '../consistency-preflight'
import type { BlueprintCharacterSyncOperation, BlueprintRangeCommitReceipt, BlueprintRangeCommitRequest } from '../contracts/blueprint-commit'
import type { CharacterData } from '../contracts/character'
import type { DraftFull, DraftMeta, ExpectedDraftSource } from '../contracts/draft'
import type { FinalizedDraftExportAuthorityReceipt, FinalizedDraftExportSnapshot } from '../contracts/finalization'
import type { PostProcessRunData, PostProcessStepData } from '../contracts/post-process'
import type { ProjectCoreData, ProjectCoreSynopsisCommitRequest } from '../contracts/project-core'
import type { ReviewFull, ReviewMeta } from '../contracts/review'
import type { RevisionFull, RevisionMeta } from '../contracts/revision'
import type { AppPromptLoadReceipt, AppPromptTemplate, ProjectClearOptions, ProjectClearScope } from '../domain-data'
import type { DraftAnnotation } from '../draft-annotation'
import type { DraftSourceDependency } from '../draft-source-dependency'
import type { FinalizedContinuityProjection, FinalizedSourceReadResult, SaveFinalizedCharacterStateCandidatesRequest, SaveFinalizedContinuityRequest } from '../finalized-continuity'
import type { NarrativeThreadChapterContext, NarrativeThreadEvent, NarrativeThreadEventInput, NarrativeThreadPlanInput, NarrativeThreadPlanRecord, NarrativeThreadView } from '../narrative-thread'
import type { PlotTreeSnapshot, PlotTreeSourceBundle } from '../plot-tree'
import type { RecoveryCandidate, RecoveryCandidateRecordInput } from '../recovery-candidate'
import type { WritingLanguage } from '../writing-language'
import type { SourceDraftGuardErrorCode } from './project'

export interface AppDataChannels {
  'prompt:load-global': { args: []; return: AppPromptLoadReceipt }
  'prompt:save-global': { args: [template: AppPromptTemplate]; return: { success: boolean; error?: string } }
  'prompt:delete-global': { args: [key: string, writingLanguage: WritingLanguage]; return: { success: boolean; error?: string } }
  /**
   * 用户级技能目录（应用数据边界，不带项目会话）。
   *
   * 主进程用 Pi 的加载器扫描，连带返回规范校验的诊断。
   */
  'skills:load-user-catalog': {
    args: []
    return: import('../writing-skill-catalog').WritingSkillCatalog
  }
  /**
   * 用户级 + 当前项目级技能目录。
   *
   * 属于项目会话范围：渲染层必须带冻结的完整租约，主进程先认证项目身份、
   * 再把项目技能根钉在项目内。
   */
  'skills:load-catalog': {
    args: [expectedProjectPath: string]
    return: import('../writing-skill-catalog').WritingSkillCatalog
  }
  'skills:inspect-github': {
    args: [sourceUrl: string]
    return: { success: boolean; inspection?: import('../writing-skills').RemoteWritingSkillInspection; error?: string }
  }
  'skills:install-github': {
    args: [sourceUrl: string]
    return: { success: boolean; skill?: import('../writing-skills').InstalledWritingSkill; error?: string }
  }
  'skills:uninstall-user': {
    args: [name: string]
    return: { success: boolean; error?: string }
  }
  'app:append-diagnostic-log': {
    args: [record: import('../fail-log').DiagnosticLogRecord]
    return: { success: boolean }
  }
}

export interface DatabaseChannels {
  'db:close': { args: [expectedProjectPath: string]; return: { success: boolean } }

  // 1. project_core
  'db:project-core-get': {
    args: [expectedProjectPath: string]
    return: ProjectCoreData | null
  }
  'db:project-core-update': {
    args: [data: Partial<ProjectCoreData>, expectedProjectPath: string]
    return: { success: boolean; error?: string }
  }
  'db:project-core-synopsis-commit': {
    args: [request: ProjectCoreSynopsisCommitRequest, expectedProjectPath: string]
    return: { success: boolean; error?: string }
  }
  'db:project-clear-generated-data': { args: [options: ProjectClearOptions, expectedProjectPath: string]; return: { success: boolean; cleared?: ProjectClearScope[]; physicalFilesDeleted?: number; error?: string } }
  // 2. blueprints
  'db:blueprint-get-all': { args: [expectedProjectPath: string]; return: BlueprintData[] }
  'db:blueprint-get': { args: [chapterNumber: number, expectedProjectPath: string]; return: BlueprintData | null }
  'db:blueprint-upsert': { args: [data: BlueprintData, expectedProjectPath: string]; return: { success: boolean; error?: string } }
  'db:blueprint-upsert-many': { args: [items: BlueprintData[], expectedProjectPath: string]; return: { success: boolean; error?: string } }
  'db:blueprint-commit-range': {
    args: [request: BlueprintRangeCommitRequest, expectedProjectPath: string]
    return: { success: boolean; receipt?: BlueprintRangeCommitReceipt; error?: string }
  }
  'db:blueprint-character-sync-list-pending': {
    args: [expectedProjectPath: string]
    return: BlueprintCharacterSyncOperation[]
  }
  'db:blueprint-character-sync-get': {
    args: [operationId: string, expectedProjectPath: string]
    return: BlueprintCharacterSyncOperation | null
  }
  'db:blueprint-character-sync-complete': {
    args: [
      operationId: string,
      expectedProjectPath: string,
    ]
    return: { success: boolean; operation?: BlueprintCharacterSyncOperation; error?: string }
  }
  'db:blueprint-update-notes': { args: [chapterNumber: number, notes: string, expectedProjectPath: string]; return: { success: boolean; updated?: boolean; error?: string } }
  'db:blueprint-delete': { args: [chapterNumber: number, expectedProjectPath: string]; return: { success: boolean; error?: string } }
  'db:blueprint-clear-all': { args: [expectedProjectPath: string]; return: { success: boolean; error?: string } }

  // 3. characters
  'db:character-get-all': { args: [expectedProjectPath: string]; return: CharacterData[] }
  /**
   * 结构化角色名单的唯一提交 seam。角色条目仍持久化于 characters 表；
   * 返回的快照经过主进程事务内 read-back 验证。
   */
  'db:character-roster-read': {
    args: [expectedProjectPath: string]
    return: CharacterRosterSnapshot
  }
  'db:character-roster-commit': {
    args: [request: CharacterRosterCommitRequest, expectedProjectPath: string]
    return: { success: boolean; receipt?: CharacterRosterCommitReceipt; error?: string }
  }

  // 4. drafts
  'db:draft-create': { args: [params: { chapterNumber: number; version: number; source: 'write' | 'rewrite'; content: string; wordCount: number; sourceDependencies?: DraftSourceDependency[] }, expectedProjectPath: string]; return: { success: boolean; id?: number; error?: string } }
  'db:draft-list': { args: [chapterNumber: number, expectedProjectPath: string]; return: DraftMeta[] }
  'db:draft-list-all': { args: [expectedProjectPath: string]; return: DraftMeta[] }
  'db:draft-get-meta': { args: [id: number, expectedProjectPath: string]; return: DraftMeta | null }
  'db:draft-get-full': { args: [id: number, expectedProjectPath: string]; return: DraftFull | null }
  'db:draft-get-latest': { args: [chapterNumber: number, expectedProjectPath: string]; return: DraftMeta | null }
  'db:draft-get-finalized': { args: [chapterNumber: number, expectedProjectPath: string]; return: DraftMeta | null }
  'db:draft-get-max-finalized-chapter': { args: [expectedProjectPath: string]; return: number }
  'db:draft-authority-sequence': { args: [expectedProjectPath: string]; return: AuthoritativeChapterSequence }
  'db:draft-export-snapshot': { args: [expectedProjectPath: string]; return: FinalizedDraftExportSnapshot[] }
  'db:draft-export-authority-current': {
    args: [receipt: FinalizedDraftExportAuthorityReceipt, expectedProjectPath: string]
    return: boolean
  }
  'db:continuity-save-finalized': {
    args: [request: SaveFinalizedContinuityRequest, expectedProjectPath: string]
    return: { success: boolean; error?: string }
  }
  'db:continuity-save-character-state-candidates': {
    args: [request: SaveFinalizedCharacterStateCandidatesRequest, expectedProjectPath: string]
    return: { success: boolean; error?: string }
  }
  'db:continuity-list-before': {
    args: [chapterNumber: number, expectedProjectPath: string]
    return: FinalizedContinuityProjection[]
  }
  'db:continuity-read-source': {
    args: [draftId: number, expectedProjectPath: string]
    return: FinalizedSourceReadResult
  }
  'db:consistency-exemption-list': { args: [expectedProjectPath: string]; return: ConsistencyExemption[] }
  'db:consistency-exemption-save': {
    args: [stableFactKey: string, reason: string, expectedProjectPath: string]
    return: { success: boolean; error?: string }
  }
  'db:consistency-exemption-revoke': {
    args: [stableFactKey: string, expectedProjectPath: string]
    return: { success: boolean; error?: string }
  }
  'db:narrative-thread-list': {
    args: [expectedProjectPath: string]
    return: NarrativeThreadView[]
  }
  'db:narrative-thread-list-relevant': {
    args: [context: NarrativeThreadChapterContext, expectedProjectPath: string]
    return: NarrativeThreadView[]
  }
  'db:narrative-thread-plan-create': {
    args: [input: NarrativeThreadPlanInput, expectedProjectPath: string]
    return: { success: boolean; plan?: NarrativeThreadPlanRecord; error?: string }
  }
  'db:narrative-thread-plan-update': {
    args: [id: number, input: NarrativeThreadPlanInput, expectedProjectPath: string]
    return: { success: boolean; plan?: NarrativeThreadPlanRecord; error?: string }
  }
  'db:narrative-thread-plan-delete': {
    args: [id: number, expectedProjectPath: string]
    return: { success: boolean; error?: string }
  }
  'db:narrative-thread-event-confirm': {
    args: [input: NarrativeThreadEventInput, expectedProjectPath: string]
    return: { success: boolean; event?: NarrativeThreadEvent; error?: string }
  }
  'db:plot-tree-read': {
    args: [expectedProjectPath: string]
    return: PlotTreeSourceBundle
  }
  'db:plot-tree-save': {
    args: [snapshot: PlotTreeSnapshot, expectedSourceRevision: string, expectedProjectPath: string]
    return: { success: boolean; snapshot?: PlotTreeSnapshot; errorCode?: 'sources-changed'; error?: string }
  }
  'db:plot-tree-clear': {
    args: [expectedProjectPath: string]
    return: { success: boolean; error?: string }
  }
  'db:draft-next-version': { args: [chapterNumber: number, expectedProjectPath: string]; return: number }
  'db:draft-update-status': { args: [id: number, status: string, wordCount: number | undefined, expectedProjectPath: string]; return: { success: boolean; error?: string } }
  'db:draft-update-content': { args: [id: number, content: string, wordCount: number, expectedProjectPath: string]; return: { success: boolean; error?: string } }
  'db:draft-list-annotations': { args: [draftId: number, expectedProjectPath: string]; return: DraftAnnotation[] }
  'db:draft-replace-annotations': { args: [draftId: number, annotations: DraftAnnotation[], expectedProjectPath: string]; return: { success: boolean; error?: string } }
  'db:draft-delete': {
    args: [id: number, expectedProjectPath: string]
    return: {
      success: boolean
      errorCode?: 'FINALIZED_DRAFT_DELETE_REQUIRED'
      error?: string
    }
  }
  'db:recovery-candidate-record': {
    args: [request: RecoveryCandidateRecordInput, expectedProjectPath: string]
    return: { success: boolean; candidate?: RecoveryCandidate; error?: string }
  }
  'db:recovery-candidate-list': {
    args: [expectedProjectPath: string]
    return: RecoveryCandidate[]
  }
  'db:recovery-candidate-update': {
    args: [candidateId: string, visibleText: string, expectedProjectPath: string]
    return: { success: boolean; candidate?: RecoveryCandidate; error?: string }
  }
  'db:recovery-candidate-resolve': {
    args: [candidateId: string, status: 'continued' | 'discarded', expectedProjectPath: string]
    return: { success: boolean; error?: string }
  }
  'db:finalization-link-knowledge-document': {
    args: [draftId: number, documentId: string, expectedProjectPath: string]
    return: { success: boolean; finalization?: { knowledgeDocumentId: string }; error?: string }
  }

  // 5. revisions
  'db:revision-replace-pending': { args: [params: { baseDraftId: number; revisionType: 'refine' | 'review-fix'; userPrompt?: string; reviewSourceId?: number; content: string; wordCount: number; expectedSource?: ExpectedDraftSource }, expectedProjectPath: string]; return: { success: boolean; id?: number; revisionIndex?: number; errorCode?: SourceDraftGuardErrorCode; error?: string } }
  'db:revision-list': { args: [baseDraftId: number, expectedProjectPath: string]; return: RevisionMeta[] }
  'db:revision-get-pending': { args: [baseDraftId: number, expectedProjectPath: string]; return: RevisionMeta[] }
  'db:revision-get-full': { args: [id: number, expectedProjectPath: string]; return: RevisionFull | null }
  'db:revision-merge': {
    args: [request: {
      revisionId: number
      targetDraftId: number
      expectedDraftContent: string
      mergedContent: string
      wordCount: number
    }, expectedProjectPath: string]
    return: {
      success: boolean
      receipt?: {
        revisionId: number
        targetDraftId: number
        status: 'revised'
        wordCount: number
        idempotent: boolean
      }
      error?: string
    }
  }

  // 6. reviews
  'db:review-create': { args: [params: { baseDraftId: number; reviewIndex?: number; content: string; expectedSource?: ExpectedDraftSource; kind?: 'review' | 'confirmation'; sourceReviewId?: number }, expectedProjectPath: string]; return: { success: boolean; id?: number; reviewIndex?: number; errorCode?: SourceDraftGuardErrorCode; error?: string } }
  'db:review-list': { args: [baseDraftId: number, expectedProjectPath: string]; return: ReviewMeta[] }
  'db:review-get-latest': { args: [baseDraftId: number, expectedProjectPath: string]; return: ReviewFull | null }
  'db:review-get-full': { args: [id: number, expectedProjectPath: string]; return: ReviewFull | null }
  'db:review-next-index': { args: [baseDraftId: number, expectedProjectPath: string]; return: number }
  'db:review-delete': {
    args: [reviewId: number, expectedProjectPath: string]
    return: {
      success: boolean
      errorCode?: 'REVIEW_NOT_FOUND' | 'REVIEW_IN_USE_BY_PENDING_REVISION'
      error?: string
    }
  }

  // 7. post_process
  'db:post-process-create-run': { args: [params: { triggerSourceType: string; triggerSourceId: string; sourceLabel: string; steps: Array<{ key: string; label: string; critical: boolean }> }, expectedProjectPath: string]; return: { success: boolean; id?: string; error?: string } }
  'db:post-process-get-latest-run': { args: [sourceType: string, sourceId: string, expectedProjectPath: string]; return: PostProcessRunData | null }
  'db:post-process-get-steps': { args: [runId: string, expectedProjectPath: string]; return: PostProcessStepData[] }
  'db:post-process-mark-step-ok': { args: [runId: string, stepKey: string, expectedProjectPath: string]; return: { success: boolean; error?: string } }
  'db:post-process-mark-step-failed': { args: [runId: string, stepKey: string, errorMsg: string, expectedProjectPath: string]; return: { success: boolean; error?: string } }
  'db:post-process-is-all-passed': { args: [sourceType: string, sourceId: string, expectedProjectPath: string]; return: boolean }

  // 沿用旧表
  'db:get-llm-stats': {
    args: [expectedProjectPath: string]
    return: {
      totalCalls: number
      successfulCalls: number
      failedCalls: number
      knownUsageCalls: number
      totalTokens: number | null
      totalPromptTokens: number | null
      totalCompletionTokens: number | null
    }
  }
  'db:get-llm-history': { args: [limit: number | undefined, expectedProjectPath: string]; return: unknown[] }
  /** 手动清空本项目的模型调用记录；返回删除条数。 */
  'db:llm-calls-clear': { args: [expectedProjectPath: string]; return: { success: boolean; deleted: number } }
  'db:save-summary-snapshot': { args: [chapterNumber: number, characterStates: string, expectedProjectPath: string]; return: { success: boolean } }
}
