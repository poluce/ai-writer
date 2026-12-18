/**
 * recovery 领域 IPC 客户端。
 *
 * 渲染层只依赖本目录的领域函数；channel 名、参数与返回值由 shared/ipc-channels 类型契约约束。
 * WithSession 函数接收调用方冻结的项目会话；基础函数走 ipc-client 的当前会话校验。
 */
import { ipc } from '../ipc-client'
import type { AllInvokeChannels } from '../../shared/ipc-channels'
import type { ProjectSessionContext } from '../../shared/ipc-channels'

export function dbRecoveryCandidateList(...args: AllInvokeChannels['db:recovery-candidate-list']['args']): Promise<AllInvokeChannels['db:recovery-candidate-list']['return']> {
  return ipc.invoke('db:recovery-candidate-list', ...args)
}
export function dbRecoveryCandidateListWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['db:recovery-candidate-list']['args']): Promise<AllInvokeChannels['db:recovery-candidate-list']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'db:recovery-candidate-list', ...args)
}

export function dbRecoveryCandidateResolve(...args: AllInvokeChannels['db:recovery-candidate-resolve']['args']): Promise<AllInvokeChannels['db:recovery-candidate-resolve']['return']> {
  return ipc.invoke('db:recovery-candidate-resolve', ...args)
}
export function dbRecoveryCandidateResolveWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['db:recovery-candidate-resolve']['args']): Promise<AllInvokeChannels['db:recovery-candidate-resolve']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'db:recovery-candidate-resolve', ...args)
}

export function dbRecoveryCandidateUpdate(...args: AllInvokeChannels['db:recovery-candidate-update']['args']): Promise<AllInvokeChannels['db:recovery-candidate-update']['return']> {
  return ipc.invoke('db:recovery-candidate-update', ...args)
}
export function dbRecoveryCandidateUpdateWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['db:recovery-candidate-update']['args']): Promise<AllInvokeChannels['db:recovery-candidate-update']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'db:recovery-candidate-update', ...args)
}
