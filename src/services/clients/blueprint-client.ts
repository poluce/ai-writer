/**
 * blueprint 领域 IPC 客户端。
 *
 * 渲染层只依赖本目录的领域函数；channel 名、参数与返回值由 shared/ipc-channels 类型契约约束。
 * WithSession 函数接收调用方冻结的项目会话；基础函数走 ipc-client 的当前会话校验。
 */
import { ipc } from '../ipc-client'
import type { AllInvokeChannels } from '../../shared/ipc-channels'
import type { ProjectSessionContext } from '../../shared/ipc-channels'

export function dbBlueprintCharacterSyncComplete(...args: AllInvokeChannels['db:blueprint-character-sync-complete']['args']): Promise<AllInvokeChannels['db:blueprint-character-sync-complete']['return']> {
  return ipc.invoke('db:blueprint-character-sync-complete', ...args)
}
export function dbBlueprintCharacterSyncCompleteWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['db:blueprint-character-sync-complete']['args']): Promise<AllInvokeChannels['db:blueprint-character-sync-complete']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'db:blueprint-character-sync-complete', ...args)
}

export function dbBlueprintCharacterSyncGet(...args: AllInvokeChannels['db:blueprint-character-sync-get']['args']): Promise<AllInvokeChannels['db:blueprint-character-sync-get']['return']> {
  return ipc.invoke('db:blueprint-character-sync-get', ...args)
}
export function dbBlueprintCharacterSyncGetWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['db:blueprint-character-sync-get']['args']): Promise<AllInvokeChannels['db:blueprint-character-sync-get']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'db:blueprint-character-sync-get', ...args)
}

export function dbBlueprintCharacterSyncListPending(...args: AllInvokeChannels['db:blueprint-character-sync-list-pending']['args']): Promise<AllInvokeChannels['db:blueprint-character-sync-list-pending']['return']> {
  return ipc.invoke('db:blueprint-character-sync-list-pending', ...args)
}
export function dbBlueprintCharacterSyncListPendingWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['db:blueprint-character-sync-list-pending']['args']): Promise<AllInvokeChannels['db:blueprint-character-sync-list-pending']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'db:blueprint-character-sync-list-pending', ...args)
}

export function dbBlueprintClearAll(...args: AllInvokeChannels['db:blueprint-clear-all']['args']): Promise<AllInvokeChannels['db:blueprint-clear-all']['return']> {
  return ipc.invoke('db:blueprint-clear-all', ...args)
}
export function dbBlueprintClearAllWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['db:blueprint-clear-all']['args']): Promise<AllInvokeChannels['db:blueprint-clear-all']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'db:blueprint-clear-all', ...args)
}

export function dbBlueprintCommitRange(...args: AllInvokeChannels['db:blueprint-commit-range']['args']): Promise<AllInvokeChannels['db:blueprint-commit-range']['return']> {
  return ipc.invoke('db:blueprint-commit-range', ...args)
}
export function dbBlueprintCommitRangeWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['db:blueprint-commit-range']['args']): Promise<AllInvokeChannels['db:blueprint-commit-range']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'db:blueprint-commit-range', ...args)
}

export function dbBlueprintDelete(...args: AllInvokeChannels['db:blueprint-delete']['args']): Promise<AllInvokeChannels['db:blueprint-delete']['return']> {
  return ipc.invoke('db:blueprint-delete', ...args)
}
export function dbBlueprintDeleteWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['db:blueprint-delete']['args']): Promise<AllInvokeChannels['db:blueprint-delete']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'db:blueprint-delete', ...args)
}

export function dbBlueprintGet(...args: AllInvokeChannels['db:blueprint-get']['args']): Promise<AllInvokeChannels['db:blueprint-get']['return']> {
  return ipc.invoke('db:blueprint-get', ...args)
}
export function dbBlueprintGetWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['db:blueprint-get']['args']): Promise<AllInvokeChannels['db:blueprint-get']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'db:blueprint-get', ...args)
}

export function dbBlueprintGetAll(...args: AllInvokeChannels['db:blueprint-get-all']['args']): Promise<AllInvokeChannels['db:blueprint-get-all']['return']> {
  return ipc.invoke('db:blueprint-get-all', ...args)
}
export function dbBlueprintGetAllWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['db:blueprint-get-all']['args']): Promise<AllInvokeChannels['db:blueprint-get-all']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'db:blueprint-get-all', ...args)
}

export function dbBlueprintUpdateNotes(...args: AllInvokeChannels['db:blueprint-update-notes']['args']): Promise<AllInvokeChannels['db:blueprint-update-notes']['return']> {
  return ipc.invoke('db:blueprint-update-notes', ...args)
}
export function dbBlueprintUpdateNotesWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['db:blueprint-update-notes']['args']): Promise<AllInvokeChannels['db:blueprint-update-notes']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'db:blueprint-update-notes', ...args)
}

export function dbBlueprintUpsert(...args: AllInvokeChannels['db:blueprint-upsert']['args']): Promise<AllInvokeChannels['db:blueprint-upsert']['return']> {
  return ipc.invoke('db:blueprint-upsert', ...args)
}
export function dbBlueprintUpsertWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['db:blueprint-upsert']['args']): Promise<AllInvokeChannels['db:blueprint-upsert']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'db:blueprint-upsert', ...args)
}

export function dbBlueprintUpsertMany(...args: AllInvokeChannels['db:blueprint-upsert-many']['args']): Promise<AllInvokeChannels['db:blueprint-upsert-many']['return']> {
  return ipc.invoke('db:blueprint-upsert-many', ...args)
}
export function dbBlueprintUpsertManyWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['db:blueprint-upsert-many']['args']): Promise<AllInvokeChannels['db:blueprint-upsert-many']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'db:blueprint-upsert-many', ...args)
}
