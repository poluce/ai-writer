/**
 * project 领域 IPC 客户端。
 *
 * 渲染层只依赖本目录的领域函数；channel 名、参数与返回值由 shared/ipc-channels 类型契约约束。
 * WithSession 函数接收调用方冻结的项目会话；基础函数走 ipc-client 的当前会话校验。
 */
import { ipc } from '../ipc-client'
import type { AllInvokeChannels } from '../../shared/ipc-channels'
import type { ProjectSessionContext } from '../../shared/ipc-channels'

export function projectCreate(...args: AllInvokeChannels['project:create']['args']): Promise<AllInvokeChannels['project:create']['return']> {
  return ipc.invoke('project:create', ...args)
}
export function projectCreateWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['project:create']['args']): Promise<AllInvokeChannels['project:create']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'project:create', ...args)
}

export function projectDelete(...args: AllInvokeChannels['project:delete']['args']): Promise<AllInvokeChannels['project:delete']['return']> {
  return ipc.invoke('project:delete', ...args)
}
export function projectDeleteWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['project:delete']['args']): Promise<AllInvokeChannels['project:delete']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'project:delete', ...args)
}

export function projectGetRuntimeContext(...args: AllInvokeChannels['project:get-runtime-context']['args']): Promise<AllInvokeChannels['project:get-runtime-context']['return']> {
  return ipc.invoke('project:get-runtime-context', ...args)
}
export function projectGetRuntimeContextWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['project:get-runtime-context']['args']): Promise<AllInvokeChannels['project:get-runtime-context']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'project:get-runtime-context', ...args)
}

export function projectOpen(...args: AllInvokeChannels['project:open']['args']): Promise<AllInvokeChannels['project:open']['return']> {
  return ipc.invoke('project:open', ...args)
}
export function projectOpenWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['project:open']['args']): Promise<AllInvokeChannels['project:open']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'project:open', ...args)
}

export function projectRecentList(...args: AllInvokeChannels['project:recent-list']['args']): Promise<AllInvokeChannels['project:recent-list']['return']> {
  return ipc.invoke('project:recent-list', ...args)
}
export function projectRecentListWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['project:recent-list']['args']): Promise<AllInvokeChannels['project:recent-list']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'project:recent-list', ...args)
}

export function projectRecentRemove(...args: AllInvokeChannels['project:recent-remove']['args']): Promise<AllInvokeChannels['project:recent-remove']['return']> {
  return ipc.invoke('project:recent-remove', ...args)
}
export function projectRecentRemoveWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['project:recent-remove']['args']): Promise<AllInvokeChannels['project:recent-remove']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'project:recent-remove', ...args)
}

export function projectSave(...args: AllInvokeChannels['project:save']['args']): Promise<AllInvokeChannels['project:save']['return']> {
  return ipc.invoke('project:save', ...args)
}
export function projectSaveWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['project:save']['args']): Promise<AllInvokeChannels['project:save']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'project:save', ...args)
}

export function projectSmokeOpenConfirm(...args: AllInvokeChannels['project:smoke-open-confirm']['args']): Promise<AllInvokeChannels['project:smoke-open-confirm']['return']> {
  return ipc.invoke('project:smoke-open-confirm', ...args)
}
export function projectSmokeOpenConfirmWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['project:smoke-open-confirm']['args']): Promise<AllInvokeChannels['project:smoke-open-confirm']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'project:smoke-open-confirm', ...args)
}

export function projectSmokeOpenRequest(...args: AllInvokeChannels['project:smoke-open-request']['args']): Promise<AllInvokeChannels['project:smoke-open-request']['return']> {
  return ipc.invoke('project:smoke-open-request', ...args)
}
export function projectSmokeOpenRequestWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['project:smoke-open-request']['args']): Promise<AllInvokeChannels['project:smoke-open-request']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'project:smoke-open-request', ...args)
}
