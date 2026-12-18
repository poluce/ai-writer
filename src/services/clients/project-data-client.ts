/**
 * project-data 领域 IPC 客户端。
 *
 * 渲染层只依赖本目录的领域函数；channel 名、参数与返回值由 shared/ipc-channels 类型契约约束。
 * WithSession 函数接收调用方冻结的项目会话；基础函数走 ipc-client 的当前会话校验。
 */
import { ipc } from '../ipc-client'
import type { AllInvokeChannels } from '../../shared/ipc-channels'
import type { ProjectSessionContext } from '../../shared/ipc-channels'

export function dbClose(...args: AllInvokeChannels['db:close']['args']): Promise<AllInvokeChannels['db:close']['return']> {
  return ipc.invoke('db:close', ...args)
}
export function dbCloseWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['db:close']['args']): Promise<AllInvokeChannels['db:close']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'db:close', ...args)
}

export function dbContinuityReadSource(...args: AllInvokeChannels['db:continuity-read-source']['args']): Promise<AllInvokeChannels['db:continuity-read-source']['return']> {
  return ipc.invoke('db:continuity-read-source', ...args)
}
export function dbContinuityReadSourceWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['db:continuity-read-source']['args']): Promise<AllInvokeChannels['db:continuity-read-source']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'db:continuity-read-source', ...args)
}

export function dbContinuitySaveFinalized(...args: AllInvokeChannels['db:continuity-save-finalized']['args']): Promise<AllInvokeChannels['db:continuity-save-finalized']['return']> {
  return ipc.invoke('db:continuity-save-finalized', ...args)
}
export function dbContinuitySaveFinalizedWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['db:continuity-save-finalized']['args']): Promise<AllInvokeChannels['db:continuity-save-finalized']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'db:continuity-save-finalized', ...args)
}

export function dbProjectClearGeneratedData(...args: AllInvokeChannels['db:project-clear-generated-data']['args']): Promise<AllInvokeChannels['db:project-clear-generated-data']['return']> {
  return ipc.invoke('db:project-clear-generated-data', ...args)
}
export function dbProjectClearGeneratedDataWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['db:project-clear-generated-data']['args']): Promise<AllInvokeChannels['db:project-clear-generated-data']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'db:project-clear-generated-data', ...args)
}

export function dbProjectCoreGet(...args: AllInvokeChannels['db:project-core-get']['args']): Promise<AllInvokeChannels['db:project-core-get']['return']> {
  return ipc.invoke('db:project-core-get', ...args)
}
export function dbProjectCoreGetWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['db:project-core-get']['args']): Promise<AllInvokeChannels['db:project-core-get']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'db:project-core-get', ...args)
}

export function dbProjectCoreUpdate(...args: AllInvokeChannels['db:project-core-update']['args']): Promise<AllInvokeChannels['db:project-core-update']['return']> {
  return ipc.invoke('db:project-core-update', ...args)
}
export function dbProjectCoreUpdateWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['db:project-core-update']['args']): Promise<AllInvokeChannels['db:project-core-update']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'db:project-core-update', ...args)
}
