/**
 * file 领域 IPC 客户端。
 *
 * 渲染层只依赖本目录的领域函数；channel 名、参数与返回值由 shared/ipc-channels 类型契约约束。
 * WithSession 函数接收调用方冻结的项目会话；基础函数走 ipc-client 的当前会话校验。
 */
import { ipc } from '../ipc-client'
import type { AllInvokeChannels } from '../../shared/ipc-channels'
import type { ProjectSessionContext } from '../../shared/ipc-channels'

export function fsCheckExists(...args: AllInvokeChannels['fs:check-exists']['args']): Promise<AllInvokeChannels['fs:check-exists']['return']> {
  return ipc.invoke('fs:check-exists', ...args)
}
export function fsCheckExistsWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['fs:check-exists']['args']): Promise<AllInvokeChannels['fs:check-exists']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'fs:check-exists', ...args)
}

export function fsGrantMkdir(...args: AllInvokeChannels['fs:grant-mkdir']['args']): Promise<AllInvokeChannels['fs:grant-mkdir']['return']> {
  return ipc.invoke('fs:grant-mkdir', ...args)
}
export function fsGrantMkdirWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['fs:grant-mkdir']['args']): Promise<AllInvokeChannels['fs:grant-mkdir']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'fs:grant-mkdir', ...args)
}

export function fsGrantReadFile(...args: AllInvokeChannels['fs:grant-read-file']['args']): Promise<AllInvokeChannels['fs:grant-read-file']['return']> {
  return ipc.invoke('fs:grant-read-file', ...args)
}
export function fsGrantReadFileWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['fs:grant-read-file']['args']): Promise<AllInvokeChannels['fs:grant-read-file']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'fs:grant-read-file', ...args)
}

export function fsGrantWriteFile(...args: AllInvokeChannels['fs:grant-write-file']['args']): Promise<AllInvokeChannels['fs:grant-write-file']['return']> {
  return ipc.invoke('fs:grant-write-file', ...args)
}
export function fsGrantWriteFileWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['fs:grant-write-file']['args']): Promise<AllInvokeChannels['fs:grant-write-file']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'fs:grant-write-file', ...args)
}

export function fsListDir(...args: AllInvokeChannels['fs:list-dir']['args']): Promise<AllInvokeChannels['fs:list-dir']['return']> {
  return ipc.invoke('fs:list-dir', ...args)
}
export function fsListDirWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['fs:list-dir']['args']): Promise<AllInvokeChannels['fs:list-dir']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'fs:list-dir', ...args)
}

export function fsMkdir(...args: AllInvokeChannels['fs:mkdir']['args']): Promise<AllInvokeChannels['fs:mkdir']['return']> {
  return ipc.invoke('fs:mkdir', ...args)
}
export function fsMkdirWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['fs:mkdir']['args']): Promise<AllInvokeChannels['fs:mkdir']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'fs:mkdir', ...args)
}

export function fsReadFile(...args: AllInvokeChannels['fs:read-file']['args']): Promise<AllInvokeChannels['fs:read-file']['return']> {
  return ipc.invoke('fs:read-file', ...args)
}
export function fsReadFileWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['fs:read-file']['args']): Promise<AllInvokeChannels['fs:read-file']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'fs:read-file', ...args)
}

export function fsWriteFile(...args: AllInvokeChannels['fs:write-file']['args']): Promise<AllInvokeChannels['fs:write-file']['return']> {
  return ipc.invoke('fs:write-file', ...args)
}
export function fsWriteFileWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['fs:write-file']['args']): Promise<AllInvokeChannels['fs:write-file']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'fs:write-file', ...args)
}
