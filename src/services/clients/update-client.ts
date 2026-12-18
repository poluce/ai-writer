/**
 * update 领域 IPC 客户端。
 *
 * 渲染层只依赖本目录的领域函数；channel 名、参数与返回值由 shared/ipc-channels 类型契约约束。
 * WithSession 函数接收调用方冻结的项目会话；基础函数走 ipc-client 的当前会话校验。
 */
import { ipc } from '../ipc-client'
import type { AllInvokeChannels, AllEventChannels } from '../../shared/ipc-channels'
import type { ProjectSessionContext } from '../../shared/ipc-channels'

export function updateCheck(...args: AllInvokeChannels['update:check']['args']): Promise<AllInvokeChannels['update:check']['return']> {
  return ipc.invoke('update:check', ...args)
}
export function updateCheckWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['update:check']['args']): Promise<AllInvokeChannels['update:check']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'update:check', ...args)
}

export function updateDeferReminder(...args: AllInvokeChannels['update:defer-reminder']['args']): Promise<AllInvokeChannels['update:defer-reminder']['return']> {
  return ipc.invoke('update:defer-reminder', ...args)
}
export function updateDeferReminderWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['update:defer-reminder']['args']): Promise<AllInvokeChannels['update:defer-reminder']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'update:defer-reminder', ...args)
}

export function updateDownload(...args: AllInvokeChannels['update:download']['args']): Promise<AllInvokeChannels['update:download']['return']> {
  return ipc.invoke('update:download', ...args)
}
export function updateDownloadWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['update:download']['args']): Promise<AllInvokeChannels['update:download']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'update:download', ...args)
}

export function updateGetState(...args: AllInvokeChannels['update:get-state']['args']): Promise<AllInvokeChannels['update:get-state']['return']> {
  return ipc.invoke('update:get-state', ...args)
}
export function updateGetStateWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['update:get-state']['args']): Promise<AllInvokeChannels['update:get-state']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'update:get-state', ...args)
}

export function updateOpenRelease(...args: AllInvokeChannels['update:open-release']['args']): Promise<AllInvokeChannels['update:open-release']['return']> {
  return ipc.invoke('update:open-release', ...args)
}
export function updateOpenReleaseWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['update:open-release']['args']): Promise<AllInvokeChannels['update:open-release']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'update:open-release', ...args)
}

export function updateQuitAndInstall(...args: AllInvokeChannels['update:quit-and-install']['args']): Promise<AllInvokeChannels['update:quit-and-install']['return']> {
  return ipc.invoke('update:quit-and-install', ...args)
}
export function updateQuitAndInstallWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['update:quit-and-install']['args']): Promise<AllInvokeChannels['update:quit-and-install']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'update:quit-and-install', ...args)
}

export function onUpdateState(listener: (payload: AllEventChannels['update:state']) => void): () => void {
  return ipc.on('update:state', listener)
}
