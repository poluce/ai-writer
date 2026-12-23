import type { ProjectSessionContext } from '../../shared/ipc-channels'
import {
  sameProjectPathKey,
  sameProjectSessionContext,
} from '../../shared/project-session-context'
import { readActiveProjectSession } from '../active-project'
import { workflowResourceClaimsConflict } from '../../shared/workflow-resource-claims'
import type { WorkflowDefinition, WorkflowRun } from './workflow-contracts'
import type { Locale } from '../../i18n/types'

export function isCurrentWorkflowSession(
  projectPath: string,
  projectSession: ProjectSessionContext,
): boolean {
  if (!sameProjectPathKey(projectSession.projectPath, projectPath)) return false
  return sameProjectSessionContext(
    projectSession,
    readActiveProjectSession(),
  )
}

export function normalizeGenerationModelId(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined
}

export function findResourceConflict(
  activeRuns: readonly WorkflowRun[],
  definition: Pick<WorkflowDefinition, 'projectPath' | 'resourceKeys' | 'readResourceKeys'>,
): WorkflowRun | null {
  return activeRuns.find(run => (
    sameProjectPathKey(run.projectPath, definition.projectPath)
    && workflowResourceClaimsConflict(run, definition)
  )) ?? null
}

export function uiText(locale: Locale, zhCNText: string, enUSText: string): string {
  return locale === 'en-US' ? enUSText : zhCNText
}

export function computeCompat(
  activeRuns: WorkflowRun[],
  waitingRuns: Record<string, { waitingForConfirm: boolean; waitingAfterStepIndex: number }>,
) {
  const currentRun = activeRuns.length > 0 ? activeRuns[0] : null
  const firstRunId = currentRun?.id ?? ''
  const firstWaiting = waitingRuns[firstRunId]
  return {
    currentRun,
    waitingForConfirm: firstWaiting?.waitingForConfirm ?? false,
    waitingAfterStepIndex: firstWaiting?.waitingAfterStepIndex ?? -1,
  }
}

export function prependRunHistory(history: WorkflowRun[], run: WorkflowRun): WorkflowRun[] {
  return [run, ...history.filter(previous => previous.id !== run.id)].slice(0, 50)
}

export function errorCodeFromUnknown(error: unknown): string | undefined {
  if (typeof error !== 'object' || error === null) return undefined
  const code = (error as { code?: unknown }).code
  return typeof code === 'string' && code.trim().length > 0 ? code : undefined
}
