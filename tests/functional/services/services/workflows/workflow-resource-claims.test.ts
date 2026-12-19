import { afterEach, describe, expect, it, vi } from 'vitest'

import { workflowResourceClaimsConflict } from '../../../../../src/shared/workflow-resource-claims'
import { useProjectStore } from '../../../../../src/stores/project-store'
import { useWorkflowStore } from '../../../../../src/stores/workflow-store'
import { migrateLegacyCharacterRoster } from '../../../../../src/application/editor/character-roster-migration'
import {
  createFinalizeWorkflow,
  createRepairFinalizeWorkflow,
} from '../../../../../src/application/workflows/chapter-workflow'

vi.mock('../../../../../src/application/workflows/commands/legacy-character-roster-repair.command.ts', () => ({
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

})
