/**
 * narrative 领域 IPC 客户端。
 *
 * 渲染层只依赖本目录的领域函数；channel 名、参数与返回值由 shared/ipc-channels 类型契约约束。
 * WithSession 函数接收调用方冻结的项目会话；基础函数走 ipc-client 的当前会话校验。
 */
import { ipc } from '../ipc-client'
import type { AllInvokeChannels } from '../../shared/ipc-channels'
import type { ProjectSessionContext } from '../../shared/ipc-channels'

export function dbNarrativeThreadEventConfirm(...args: AllInvokeChannels['db:narrative-thread-event-confirm']['args']): Promise<AllInvokeChannels['db:narrative-thread-event-confirm']['return']> {
  return ipc.invoke('db:narrative-thread-event-confirm', ...args)
}
export function dbNarrativeThreadEventConfirmWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['db:narrative-thread-event-confirm']['args']): Promise<AllInvokeChannels['db:narrative-thread-event-confirm']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'db:narrative-thread-event-confirm', ...args)
}

export function dbNarrativeThreadList(...args: AllInvokeChannels['db:narrative-thread-list']['args']): Promise<AllInvokeChannels['db:narrative-thread-list']['return']> {
  return ipc.invoke('db:narrative-thread-list', ...args)
}
export function dbNarrativeThreadListWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['db:narrative-thread-list']['args']): Promise<AllInvokeChannels['db:narrative-thread-list']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'db:narrative-thread-list', ...args)
}

export function dbNarrativeThreadPlanCreate(...args: AllInvokeChannels['db:narrative-thread-plan-create']['args']): Promise<AllInvokeChannels['db:narrative-thread-plan-create']['return']> {
  return ipc.invoke('db:narrative-thread-plan-create', ...args)
}
export function dbNarrativeThreadPlanCreateWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['db:narrative-thread-plan-create']['args']): Promise<AllInvokeChannels['db:narrative-thread-plan-create']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'db:narrative-thread-plan-create', ...args)
}

export function dbNarrativeThreadPlanDelete(...args: AllInvokeChannels['db:narrative-thread-plan-delete']['args']): Promise<AllInvokeChannels['db:narrative-thread-plan-delete']['return']> {
  return ipc.invoke('db:narrative-thread-plan-delete', ...args)
}
export function dbNarrativeThreadPlanDeleteWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['db:narrative-thread-plan-delete']['args']): Promise<AllInvokeChannels['db:narrative-thread-plan-delete']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'db:narrative-thread-plan-delete', ...args)
}

export function dbNarrativeThreadPlanUpdate(...args: AllInvokeChannels['db:narrative-thread-plan-update']['args']): Promise<AllInvokeChannels['db:narrative-thread-plan-update']['return']> {
  return ipc.invoke('db:narrative-thread-plan-update', ...args)
}
export function dbNarrativeThreadPlanUpdateWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['db:narrative-thread-plan-update']['args']): Promise<AllInvokeChannels['db:narrative-thread-plan-update']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'db:narrative-thread-plan-update', ...args)
}

export function dbPlotTreeClear(...args: AllInvokeChannels['db:plot-tree-clear']['args']): Promise<AllInvokeChannels['db:plot-tree-clear']['return']> {
  return ipc.invoke('db:plot-tree-clear', ...args)
}
export function dbPlotTreeClearWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['db:plot-tree-clear']['args']): Promise<AllInvokeChannels['db:plot-tree-clear']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'db:plot-tree-clear', ...args)
}

export function dbPlotTreeRead(...args: AllInvokeChannels['db:plot-tree-read']['args']): Promise<AllInvokeChannels['db:plot-tree-read']['return']> {
  return ipc.invoke('db:plot-tree-read', ...args)
}
export function dbPlotTreeReadWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['db:plot-tree-read']['args']): Promise<AllInvokeChannels['db:plot-tree-read']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'db:plot-tree-read', ...args)
}

export function dbPlotTreeSave(...args: AllInvokeChannels['db:plot-tree-save']['args']): Promise<AllInvokeChannels['db:plot-tree-save']['return']> {
  return ipc.invoke('db:plot-tree-save', ...args)
}
export function dbPlotTreeSaveWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['db:plot-tree-save']['args']): Promise<AllInvokeChannels['db:plot-tree-save']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'db:plot-tree-save', ...args)
}
