/**
 * post-process 领域 IPC 客户端：后处理流水线记录的读取与步骤状态提交。
 */
import { ipc } from '../ipc-client'
import type { AllInvokeChannels, ProjectSessionContext } from '../../shared/ipc-channels'

export function dbPostProcessCreateRun(...args: AllInvokeChannels['db:post-process-create-run']['args']): Promise<AllInvokeChannels['db:post-process-create-run']['return']> {
  return ipc.invoke('db:post-process-create-run', ...args)
}
export function dbPostProcessCreateRunWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['db:post-process-create-run']['args']): Promise<AllInvokeChannels['db:post-process-create-run']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'db:post-process-create-run', ...args)
}

export function dbPostProcessGetLatestRun(...args: AllInvokeChannels['db:post-process-get-latest-run']['args']): Promise<AllInvokeChannels['db:post-process-get-latest-run']['return']> {
  return ipc.invoke('db:post-process-get-latest-run', ...args)
}
export function dbPostProcessGetLatestRunWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['db:post-process-get-latest-run']['args']): Promise<AllInvokeChannels['db:post-process-get-latest-run']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'db:post-process-get-latest-run', ...args)
}

export function dbPostProcessGetSteps(...args: AllInvokeChannels['db:post-process-get-steps']['args']): Promise<AllInvokeChannels['db:post-process-get-steps']['return']> {
  return ipc.invoke('db:post-process-get-steps', ...args)
}
export function dbPostProcessGetStepsWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['db:post-process-get-steps']['args']): Promise<AllInvokeChannels['db:post-process-get-steps']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'db:post-process-get-steps', ...args)
}

export function dbPostProcessMarkStepOk(...args: AllInvokeChannels['db:post-process-mark-step-ok']['args']): Promise<AllInvokeChannels['db:post-process-mark-step-ok']['return']> {
  return ipc.invoke('db:post-process-mark-step-ok', ...args)
}
export function dbPostProcessMarkStepOkWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['db:post-process-mark-step-ok']['args']): Promise<AllInvokeChannels['db:post-process-mark-step-ok']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'db:post-process-mark-step-ok', ...args)
}

export function dbPostProcessMarkStepFailed(...args: AllInvokeChannels['db:post-process-mark-step-failed']['args']): Promise<AllInvokeChannels['db:post-process-mark-step-failed']['return']> {
  return ipc.invoke('db:post-process-mark-step-failed', ...args)
}
export function dbPostProcessMarkStepFailedWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['db:post-process-mark-step-failed']['args']): Promise<AllInvokeChannels['db:post-process-mark-step-failed']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'db:post-process-mark-step-failed', ...args)
}

export function dbPostProcessIsAllPassed(...args: AllInvokeChannels['db:post-process-is-all-passed']['args']): Promise<AllInvokeChannels['db:post-process-is-all-passed']['return']> {
  return ipc.invoke('db:post-process-is-all-passed', ...args)
}
export function dbPostProcessIsAllPassedWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['db:post-process-is-all-passed']['args']): Promise<AllInvokeChannels['db:post-process-is-all-passed']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'db:post-process-is-all-passed', ...args)
}
