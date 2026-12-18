/**
 * blueprint 领域 IPC 客户端。
 *
 * 渲染层只依赖本目录的领域函数；channel 名、参数与返回值由 shared/ipc-channels 类型契约约束。
 * WithSession 函数接收调用方冻结的项目会话；基础函数走 ipc-client 的当前会话校验。
 */
import { ipc } from '../ipc-client'
import type { AllInvokeChannels } from '../../shared/ipc-channels'
import type { ProjectSessionContext } from '../../shared/ipc-channels'

export function dbBlueprintClearAllWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['db:blueprint-clear-all']['args']): Promise<AllInvokeChannels['db:blueprint-clear-all']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'db:blueprint-clear-all', ...args)
}

export function dbBlueprintDeleteWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['db:blueprint-delete']['args']): Promise<AllInvokeChannels['db:blueprint-delete']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'db:blueprint-delete', ...args)
}

export function dbBlueprintGetWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['db:blueprint-get']['args']): Promise<AllInvokeChannels['db:blueprint-get']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'db:blueprint-get', ...args)
}

export function dbBlueprintGetAllWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['db:blueprint-get-all']['args']): Promise<AllInvokeChannels['db:blueprint-get-all']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'db:blueprint-get-all', ...args)
}

export function dbBlueprintUpdateNotesWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['db:blueprint-update-notes']['args']): Promise<AllInvokeChannels['db:blueprint-update-notes']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'db:blueprint-update-notes', ...args)
}

export function dbBlueprintUpsertWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['db:blueprint-upsert']['args']): Promise<AllInvokeChannels['db:blueprint-upsert']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'db:blueprint-upsert', ...args)
}

export function dbBlueprintUpsertManyWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['db:blueprint-upsert-many']['args']): Promise<AllInvokeChannels['db:blueprint-upsert-many']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'db:blueprint-upsert-many', ...args)
}
