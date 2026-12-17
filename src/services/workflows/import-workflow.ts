/** Persisted, resumable author-manuscript import workflow. */
import type { ProjectSessionContext } from '../../shared/ipc-channels'
import {
  assertImportRunEffectReceiptMetadata,
  type ImportRunSnapshot,
  type ImportRunStage,
  type ImportRunExecutionLease,
} from '../../shared/import-run'
import type { FinalizedDraftImportReceipt } from '../../shared/finalized-draft-import'
import { sameProjectSessionContext, projectSessionContextFromProject } from '../../shared/project-session-context'
import { ipc } from '../ipc-client'
import { useProjectStore } from '../../stores/project-store'
import { workflowResourceKey, type StepCallbacks, type WorkflowContext, type WorkflowDefinition, type WorkflowStep } from '../../stores/workflow-store'
import {
  AuthorManuscriptImportOrchestrator,
  type AuthorManuscriptImportOrchestratorDependencies,
} from './author-manuscript-import-orchestrator'
import {
  IMPORT_CHAPTER_PAGE_SIZE,
  type BaseLeaseBatchDependencies,
} from './lease-batch-orchestrator'
import { refreshImportDerivedFileTreeBestEffort } from './import-derived-refresh'
import { FINALIZATION_SHARED_WRITE_RESOURCE_KINDS } from '../../shared/workflow-resource-claims'

export interface ImportWorkflowParams {
  projectPath: string
  projectSession: ProjectSessionContext
  run: ImportRunSnapshot
  /** One frozen renderer execution identity for every step in this workflow. */
  executionOwner: string
  /** Durable manifest chapter numbers; required for author-manuscript writes. */
  authorChapterNumbers?: readonly number[]
}

function textForLocale(locale: ImportRunSnapshot['locale'], zhCNText: string, enUSText: string): string {
  return locale === 'en-US' ? enUSText : zhCNText
}

function required<T>(result: { success: boolean; error?: string } & T, fallback: string): T {
  if (!result.success) throw new Error(result.error || fallback)
  return result
}

function incompleteAuthorManifestError(run: ImportRunSnapshot): Error {
  return new Error(textForLocale(
    run.locale,
    '作者原稿的持久化章节清单不完整，无法安全启动导入。',
    'The persisted author-manuscript chapter manifest is incomplete, so the import cannot start safely.',
  ))
}

function normalizeAuthorChapterNumbers(
  run: ImportRunSnapshot,
  values: readonly number[] | undefined,
): readonly number[] {
  const chapterNumbers = [...new Set(values ?? [])].sort((left, right) => left - right)
  if (
    chapterNumbers.length !== run.totalChapters
    || chapterNumbers.some(number => !Number.isSafeInteger(number) || number < 1)
  ) {
    throw incompleteAuthorManifestError(run)
  }
  return Object.freeze(chapterNumbers)
}

export async function loadAuthorImportChapterNumbers(
  run: ImportRunSnapshot,
  projectSession: ProjectSessionContext,
  projectPath: string,
): Promise<readonly number[]> {
  const chapterNumbers: number[] = []
  let afterChapterNumber = 0
  let hasMore = true
  while (hasMore) {
    const page = await ipc.invokeWithProjectSession(
      projectSession,
      'db:import-run-list-chapters',
      run.id,
      afterChapterNumber,
      IMPORT_CHAPTER_PAGE_SIZE,
      projectPath,
    )
    if (page.length === 0) {
      hasMore = false
      continue
    }
    chapterNumbers.push(...page.map(chapter => chapter.number))
    const nextAfterChapterNumber = page[page.length - 1]!.number
    if (nextAfterChapterNumber <= afterChapterNumber) throw incompleteAuthorManifestError(run)
    afterChapterNumber = nextAfterChapterNumber
  }
  return normalizeAuthorChapterNumbers(run, chapterNumbers)
}

function commonDependencies(
  context: WorkflowContext,
  callbacks: StepCallbacks,
): BaseLeaseBatchDependencies {
  const session = context.projectSession
  const projectPath = context.projectPath
  return {
    getRun: runId => ipc.invokeWithProjectSession(session, 'db:import-run-get', runId, projectPath),
    startOrResume: async (runId, owner) => {
      const start = required(
        await ipc.invokeWithProjectSession(session, 'db:import-run-start-resume', runId, owner, projectPath),
        'Could not start or resume the import run.',
      ).start!
      context.data.importRunExecution = start.execution
      return start
    },
    renewExecution: async (runId, execution) => {
      const renewed = required(
        await ipc.invokeWithProjectSession(
          session, 'db:import-run-renew-execution', runId, execution, projectPath,
        ),
        'Could not renew the import execution lease.',
      ).execution!
      context.data.importRunExecution = renewed
      return renewed
    },
    getEffectReceipt: (runId, stage, checkpoint) => ipc.invokeWithProjectSession(
      session,
      'db:import-run-effect-receipt-get',
      runId,
      stage,
      checkpoint,
      projectPath,
    ),
    prepareEffectReceipt: async (request, execution) => required(
      await ipc.invokeWithProjectSession(
        session,
        'db:import-run-effect-receipt-prepare',
        request,
        execution,
        projectPath,
      ),
      'Could not freeze generated import output.',
    ).receipt!,
    commitEffectReceipt: async (runId, stage, checkpoint, execution) => required(
      await ipc.invokeWithProjectSession(
        session,
        'db:import-run-effect-receipt-commit',
        runId,
        stage,
        checkpoint,
        execution,
        projectPath,
      ),
      'Could not commit the generated import output.',
    ).result!,
    replayCommittedEffect: async (receipt, run) => {
      // Re-read through the main-process repository so replay receives the
      // same canonical rehash and schema checks as get/commit, then reject any
      // renderer-side object that differs from that durable receipt.
      const durableReceipt = await ipc.invokeWithProjectSession(
        session,
        'db:import-run-effect-receipt-get',
        run.id,
        receipt.stage,
        receipt.batchId,
        projectPath,
      )
      if (!durableReceipt || JSON.stringify(durableReceipt) !== JSON.stringify(receipt)) {
        throw new Error('Committed import effect receipt does not match durable storage.')
      }
      assertImportRunEffectReceiptMetadata(durableReceipt, run)
      if (durableReceipt.state !== 'committed') throw new Error('Prepared import effects cannot be replayed.')
      if (durableReceipt.kind === 'author-finalized-batch') {
        const authorReceipt = durableReceipt.effectReceipt as FinalizedDraftImportReceipt | undefined
        if (
          !authorReceipt
          || authorReceipt.operationId !== `author-import:${run.id}`
          || authorReceipt.drafts.length !== run.totalChapters
        ) throw new Error('Committed author-manuscript receipt is incomplete.')
        return
      }
      throw new Error('Unsupported import effect receipt kind.')
    },
    listChapters: (runId, after, limit) => ipc.invokeWithProjectSession(
      session, 'db:import-run-list-chapters', runId, after, limit, projectPath,
    ),
    refresh: async run => {
      callbacks.log(textForLocale(run.locale, '正在刷新项目数据...', 'Refreshing project data...'))
      await refreshImportDerivedFileTreeBestEffort(
        () => useProjectStore.getState().refreshFileTree(projectPath, undefined, session),
        callbacks,
        (zhCNText, enUSText) => textForLocale(run.locale, zhCNText, enUSText),
      )
      const [{ useCharacterStore }, { useDraftStore }] = await Promise.all([
        import('../../stores/character-store'),
        import('../../stores/draft-store'),
      ])
      await useCharacterStore.getState().loadCharacters(projectPath, session)
      await useDraftStore.getState().loadAllDrafts(projectPath, session)
    },
    completeBatch: async (runId, stage, checkpoint, execution) => {
      const result = required(
        await ipc.invokeWithProjectSession(
          session, 'db:import-run-complete-batch', runId, stage, checkpoint, execution, projectPath,
        ),
        'Could not save the import checkpoint.',
      )
      return { cancelApplied: result.cancelApplied ?? false, run: result.run! }
    },
    advanceStage: async (runId, completedStage, nextStage, execution) => required(
      await ipc.invokeWithProjectSession(
        session, 'db:import-run-advance-stage', runId, completedStage, nextStage, execution, projectPath,
      ),
      'Could not advance the import checkpoint.',
    ).run!,
    fail: async (runId, stage, error, execution) => required(
      await ipc.invokeWithProjectSession(
        session, 'db:import-run-fail', runId, stage, error, execution, projectPath,
      ),
      'Could not save the import failure.',
    ).run!,
    cancelAtBoundary: async (runId, execution) => required(
      await ipc.invokeWithProjectSession(
        session, 'db:import-run-cancel-at-boundary', runId, execution, projectPath,
      ),
      'Could not save import cancellation.',
    ).run!,
    complete: async (runId, execution) => required(
      await ipc.invokeWithProjectSession(session, 'db:import-run-complete', runId, execution, projectPath),
      'Could not complete the import run.',
    ).run!,
  }
}

function authorProductionDependencies(
  context: WorkflowContext,
  callbacks: StepCallbacks,
): AuthorManuscriptImportOrchestratorDependencies {
  const session = context.projectSession
  const projectPath = context.projectPath
  return {
    ...commonDependencies(context, callbacks),
    commitAuthorManuscript: async (run, commit) => {
      if (!run.authorityFingerprint || !run.manifestFingerprint) {
        throw new Error(textForLocale(
          run.locale,
          '作者原稿导入缺少权威状态指纹',
          'The author-manuscript import is missing its authority fingerprint.',
        ))
      }
      await commit({
        operationId: `author-import:${run.id}`,
        runId: run.id,
        authorityFingerprint: run.authorityFingerprint,
        manifestFingerprint: run.manifestFingerprint,
      })
    },
    getAuthorCommitReceipt: async runId => {
      const receipt = await ipc.invokeWithProjectSession(
        session,
        'db:import-run-effect-receipt-get',
        runId,
        'author-commit',
        'done',
        projectPath,
      )
      if (!receipt) return null
      if (receipt.state !== 'committed' || receipt.kind !== 'author-finalized-batch') {
        throw new Error('Author-manuscript finalization has not been durably committed.')
      }
      return receipt.effectReceipt as FinalizedDraftImportReceipt
    },
    publishAuthorChapter: async (chapter, draft, run) => {
      const { retryFinalizationPublication } = await import('../finalization-client')
      const result = await retryFinalizationPublication(draft.finalizationId, session)
      if (!result.success || result.publicationStatus !== 'published') {
        throw new Error(result.error || textForLocale(
          run.locale,
          `第 ${chapter.number} 章实体正文发布失败`,
          `Chapter ${chapter.number} could not be published to the manuscript directory.`,
        ))
      }
      callbacks.log(textForLocale(
        run.locale,
        `第 ${chapter.number} 章实体正文已发布`,
        `Chapter ${chapter.number} was published to the manuscript directory.`,
      ))
    },
    postprocessAuthorChapter: async (chapter, draft, run) => {
      const current = useProjectStore.getState().currentProject
      if (!current || !sameProjectSessionContext(session, projectSessionContextFromProject(current))) {
        throw new Error(textForLocale(
          run.locale,
          '当前项目已切换，无法更新原稿连续性事实',
          'The project changed before manuscript continuity could be updated.',
        ))
      }
      const { RunFinalizePostProcessCommand } = await import('./commands/finalize-chapter.command')
      const status = await new RunFinalizePostProcessCommand({
        project: current,
        chapterNumber: chapter.number,
        chapterTitle: chapter.title,
        draftContent: chapter.content,
        draftId: draft.draftId,
        finalizedSource: {
          draftId: draft.draftId,
          finalizationId: draft.finalizationId,
          chapterNumber: chapter.number,
          contentHash: draft.contentHash,
        },
        sourceLabel: textForLocale(
          run.locale,
          `第${chapter.number}章作者原稿定稿`,
          `Author manuscript Chapter ${chapter.number} finalization`,
        ),
        stopOnFailure: true,
        onlyFailed: true,
      }).execute({ step: {} as never, context, callbacks })
      if (!status.allCriticalPassed) {
        throw new Error(textForLocale(
          run.locale,
          `第 ${chapter.number} 章连续性后处理未完成`,
          `Continuity post-processing did not complete for Chapter ${chapter.number}.`,
        ))
      }
    },
  }
}

function authorImportStep(
  run: ImportRunSnapshot,
  executionOwner: string,
  stage: Exclude<ImportRunStage, 'completed'>,
  name: [string, string],
  description: [string, string],
) {
  return {
    name: textForLocale(run.locale, ...name),
    description: textForLocale(run.locale, ...description),
    executor: async (_step: WorkflowStep, context: WorkflowContext, callbacks: StepCallbacks) => {
      await new AuthorManuscriptImportOrchestrator(authorProductionDependencies(context, callbacks))
        .executeStage(run.id, stage, executionOwner, context, callbacks)
    },
  }
}

function createDurableCancelHooks(
  params: ImportWorkflowParams,
  session: ProjectSessionContext,
): Pick<WorkflowDefinition, 'onCancelRequested' | 'onCancelledAtBoundary'> {
  return {
    onCancelRequested: async context => {
      const execution = context.data.importRunExecution as ImportRunExecutionLease | undefined
      if (!execution) return
      const result = await ipc.invokeWithProjectSession(
        session,
        'db:import-run-request-cancel',
        params.run.id,
        execution,
        params.projectPath,
      )
      if (!result.success) throw new Error(result.error || textForLocale(
        params.run.locale,
        '无法保存导入取消请求',
        'Could not persist the import cancellation request.',
      ))
    },
    onCancelledAtBoundary: async context => {
      const durableRun = await ipc.invokeWithProjectSession(
        session, 'db:import-run-get', params.run.id, params.projectPath,
      )
      if (!durableRun || durableRun.status === 'cancelled') return
      const execution = context.data.importRunExecution as ImportRunExecutionLease | undefined
      if (!execution) return
      const renewed = required(
        await ipc.invokeWithProjectSession(
          session,
          'db:import-run-renew-execution',
          params.run.id,
          execution,
          params.projectPath,
        ),
        textForLocale(params.run.locale, '无法续租导入取消边界', 'Could not renew the import cancellation boundary.'),
      ).execution!
      context.data.importRunExecution = renewed
      const result = await ipc.invokeWithProjectSession(
        session,
        'db:import-run-cancel-at-boundary',
        params.run.id,
        renewed,
        params.projectPath,
      )
      if (!result.success) throw new Error(result.error || textForLocale(
        params.run.locale,
        '无法完成导入取消',
        'Could not finalize import cancellation.',
      ))
    },
  }
}

export function createAuthorManuscriptImportWorkflow(params: ImportWorkflowParams): WorkflowDefinition {
  const project = useProjectStore.getState().currentProject
  if (!project || !sameProjectSessionContext(params.projectSession, projectSessionContextFromProject(project))) {
    throw new Error(textForLocale(
      params.run.locale,
      '当前项目已切换，无法启动导入工作流',
      'The project changed, so the import workflow cannot start.',
    ))
  }
  const session = Object.freeze({ ...params.projectSession })
  const count = params.run.totalChapters
  const chapterCountEn = `${count} ${count === 1 ? 'chapter' : 'chapters'}`
  const contextReadResourceKeys = [
    workflowResourceKey('novel-config'),
    workflowResourceKey('architecture'),
    workflowResourceKey('blueprints'),
  ]
  const authorChapterNumbers = normalizeAuthorChapterNumbers(
    params.run,
    params.authorChapterNumbers,
  )
  return {
    runId: params.run.id,
    type: 'novel_import',
    title: textForLocale(
      params.run.locale,
      `导入作者原稿（${count} 章）`,
      `Import author manuscript (${chapterCountEn})`,
    ),
    projectPath: params.projectPath,
    projectSession: session,
    uiLocale: params.run.locale,
    resourceKeys: [
      ...authorChapterNumbers.map(chapterNumber => workflowResourceKey('chapter', chapterNumber)),
      ...FINALIZATION_SHARED_WRITE_RESOURCE_KINDS.map(kind => workflowResourceKey(kind)),
    ],
    readResourceKeys: contextReadResourceKeys,
    ...createDurableCancelHooks(params, session),
    steps: [
      authorImportStep(params.run, params.executionOwner, 'author-commit',
        ['提交权威定稿快照', 'Commit authoritative finalized snapshots'],
        ['以单个 SQLite 事务提交不可变定稿与发布 outbox', 'Atomically commit immutable finalized snapshots and publication outbox records.']),
      authorImportStep(params.run, params.executionOwner, 'author-publish',
        ['发布实体正文', 'Publish manuscript files'],
        ['按持久检查点发布正文文件；失败后可安全重试', 'Publish manuscript files with durable checkpoints and safe retries.']),
      authorImportStep(params.run, params.executionOwner, 'author-postprocess',
        ['更新连续性事实', 'Update continuity facts'],
        ['从权威定稿更新章节事实与角色状态', 'Update chapter facts and character state from authoritative finalized text.']),
      authorImportStep(params.run, params.executionOwner, 'refresh',
        ['刷新项目状态', 'Refresh project state'],
        ['刷新正文树、角色卡与定稿状态', 'Refresh the manuscript tree, character cards, and finalized status.']),
    ],
    onComplete: {
      mode: 'silent',
      message: textForLocale(
        params.run.locale,
        '作者原稿已作为权威定稿导入，可以从下一章继续创作。',
        'The manuscript is now authoritative finalized text. You can continue from the next chapter.',
      ),
    },
  }
}
