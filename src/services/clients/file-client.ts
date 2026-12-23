/**
 * file 领域 IPC 客户端。
 *
 * 渲染层只依赖本目录的领域函数；channel 名、参数与返回值由 shared/ipc-channels 类型契约约束。
 * WithSession 函数接收调用方冻结的项目会话；基础函数走 ipc-client 的当前会话校验。
 */
import { ipc } from '../ipc-client'
import type { AllInvokeChannels } from '../../shared/ipc-channels'
import type { ProjectSessionContext } from '../../shared/ipc-channels'

export function fsCheckExistsWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['fs:check-exists']['args']): Promise<AllInvokeChannels['fs:check-exists']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'fs:check-exists', ...args)
}

export function fsGrantMkdir(...args: AllInvokeChannels['fs:grant-mkdir']['args']): Promise<AllInvokeChannels['fs:grant-mkdir']['return']> {
  return ipc.invoke('fs:grant-mkdir', ...args)
}
export function fsGrantWriteFile(...args: AllInvokeChannels['fs:grant-write-file']['args']): Promise<AllInvokeChannels['fs:grant-write-file']['return']> {
  return ipc.invoke('fs:grant-write-file', ...args)
}
export function fsListDirWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['fs:list-dir']['args']): Promise<AllInvokeChannels['fs:list-dir']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'fs:list-dir', ...args)
}

export function fsMkdirWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['fs:mkdir']['args']): Promise<AllInvokeChannels['fs:mkdir']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'fs:mkdir', ...args)
}

export function fsRenameWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['fs:rename']['args']): Promise<AllInvokeChannels['fs:rename']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'fs:rename', ...args)
}

export function fsDeleteWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['fs:delete']['args']): Promise<AllInvokeChannels['fs:delete']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'fs:delete', ...args)
}

export function fsImportFilesWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['fs:import-files']['args']): Promise<AllInvokeChannels['fs:import-files']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'fs:import-files', ...args)
}

export function fsImportDroppedFilesWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['fs:import-dropped-files']['args']): Promise<AllInvokeChannels['fs:import-dropped-files']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'fs:import-dropped-files', ...args)
}

export function fsReadFileWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['fs:read-file']['args']): Promise<AllInvokeChannels['fs:read-file']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'fs:read-file', ...args)
}

export function fsWriteFileWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['fs:write-file']['args']): Promise<AllInvokeChannels['fs:write-file']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'fs:write-file', ...args)
}
