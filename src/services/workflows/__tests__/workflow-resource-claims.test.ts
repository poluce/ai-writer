import { afterEach, describe, expect, it, vi } from 'vitest'

import { workflowResourceClaimsConflict } from '../../../shared/workflow-resource-claims'
import type { ImportRunSnapshot } from '../../../shared/import-run'
import { useProjectStore } from '../../../stores/project-store'
import { useWorkflowStore } from '../../../stores/workflow-store'
import { migrateLegacyCharacterRoster } from '../../character-roster-migration'
import {
  createFinalizeWorkflow,
  createRepairFinalizeWorkflow,
} from '../chapter-workflow'
import { createAuthorManuscriptImportWorkflow } from '../import-workflow'

vi.mock('../commands/legacy-character-roster-repair.command', () => ({
  RepairLegacyCharacterRosterCommand: class {
    async execute(): Promise<void> {}
  },
}))

const PROJECT_PATH = 'C:\\novels\\workflow-resource-claims'
const PROJECT_SESSION = Object.freeze({
  projectId: 'workflow-resource-claims',
  projectPath: PROJECT_PATH,
})

function setCurrentProject(): void {
  useProjectStore.setState({
    currentProject: {
      id: PROJECT_SESSION.projectId,
      name: 'Workflow resource claims',
      path: PROJECT_PATH,
      novelConfig: {
        totalChapters: 3,
        globalGuidance: '',
        genre: 'mystery',
      },
    } as never,
  })
}

function createFinalize(chapterNumber: number) {
  return createFinalizeWorkflow({
    projectPath: PROJECT_PATH,
    chapterNumber,
    chapterTitle: `Chapter ${chapterNumber}`,
    draftPath: `vela://draft/${chapterNumber}`,
    draftContent: `Draft ${chapterNumber}`,
  }, PROJECT_SESSION)
}

function createAuthorImportRun(totalChapters: number): ImportRunSnapshot {
  return {
    id: 'import-author-manuscript',
    purpose: 'author-manuscript',
    rootRunId: 'import-author-manuscript',
    effectNamespace: 'import:author-manuscript:import-author-manuscript',
    sourceDisplay: [{ displayName: 'novel.txt', mediaType: 'text/plain', size: 20 }],
    locale: 'en-US',
    stage: 'author-commit',
    status: 'running',
    completedBatches: {},
    lastError: '',
    resumable: true,
    cancelRequested: false,
    totalChapters,
    totalContentSize: 20,
    manifestChapterCount: totalChapters,
    manifestContentSize: 20,
    manifestWordCount: 20,
    completedChapters: 0,
    createdAt: '2026-01-01',
    updatedAt: '2026-01-01',
    authorityFingerprint: 'a'.repeat(64),
    manifestFingerprint: 'b'.repeat(64),
  }
}

function createAuthorImport(totalChapters: number, authorChapterNumbers?: readonly number[]) {
  return createAuthorManuscriptImportWorkflow({
    projectPath: PROJECT_PATH,
    projectSession: PROJECT_SESSION,
    run: createAuthorImportRun(totalChapters),
    executionOwner: 'resource-claim-test',
    authorChapterNumbers,
  })
}

afterEach(() => {
  useProjectStore.setState({ currentProject: null })
  useWorkflowStore.setState({
    activeRuns: [],
    history: [],
    globalLogs: [],
    waitingRuns: {},
    currentRun: null,
    waitingForConfirm: false,
    waitingAfterStepIndex: -1,
  })
})

describe('workflow factory resource claims', () => {
  it('serializes finalization and finalization repair against shared fact writers', () => {
    setCurrentProject()
    const firstFinalize = createFinalize(1)
    const secondFinalize = createFinalize(2)
    const repair = createRepairFinalizeWorkflow(1, PROJECT_PATH, PROJECT_SESSION)

    expect(firstFinalize.resourceKeys).toEqual(expect.arrayContaining([
      'character-roster',
      'continuity',
      'chapter-summary',
    ]))
    expect(workflowResourceClaimsConflict(firstFinalize, secondFinalize)).toBe(true)
    expect(workflowResourceClaimsConflict(firstFinalize, repair)).toBe(true)
  })

  it('serializes the explicit legacy roster repair against roster writers', async () => {
    setCurrentProject()
    await migrateLegacyCharacterRoster(PROJECT_PATH)

    const repair = useWorkflowStore.getState().history.find(run => run.type === 'post_process')
    expect(repair).toBeDefined()
    expect(repair?.resourceKeys ?? []).toContain('character-roster')
    expect(workflowResourceClaimsConflict(repair ?? {}, createFinalize(1))).toBe(true)
  })

  it('serializes author imports on finalized facts', () => {
    setCurrentProject()
    const authorImport = createAuthorImport(2, [2, 7])

    expect(authorImport.resourceKeys).toEqual([
      'chapter:2',
      'chapter:7',
      'character-roster',
      'continuity',
      'chapter-summary',
    ])
    expect(workflowResourceClaimsConflict(authorImport, createFinalize(3))).toBe(true)
  })
})
