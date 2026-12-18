/**
 * window 领域 IPC 客户端。
 *
 * 渲染层只依赖本目录的领域函数；channel 名、参数与返回值由 shared/ipc-channels 类型契约约束。
 * WithSession 函数接收调用方冻结的项目会话；基础函数走 ipc-client 的当前会话校验。
 */
import { ipc } from '../ipc-client'
import type { AllInvokeChannels, AllEventChannels } from '../../shared/ipc-channels'
import type { ProjectSessionContext } from '../../shared/ipc-channels'

export function dialogSelectExportDirectory(...args: AllInvokeChannels['dialog:select-export-directory']['args']): Promise<AllInvokeChannels['dialog:select-export-directory']['return']> {
  return ipc.invoke('dialog:select-export-directory', ...args)
}
export function dialogSelectExportDirectoryWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['dialog:select-export-directory']['args']): Promise<AllInvokeChannels['dialog:select-export-directory']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'dialog:select-export-directory', ...args)
}

export function dialogSelectFolder(...args: AllInvokeChannels['dialog:select-folder']['args']): Promise<AllInvokeChannels['dialog:select-folder']['return']> {
  return ipc.invoke('dialog:select-folder', ...args)
}
export function dialogSelectFolderWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['dialog:select-folder']['args']): Promise<AllInvokeChannels['dialog:select-folder']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'dialog:select-folder', ...args)
}

export function dialogSelectKnowledgeFiles(...args: AllInvokeChannels['dialog:select-knowledge-files']['args']): Promise<AllInvokeChannels['dialog:select-knowledge-files']['return']> {
  return ipc.invoke('dialog:select-knowledge-files', ...args)
}
export function dialogSelectKnowledgeFilesWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['dialog:select-knowledge-files']['args']): Promise<AllInvokeChannels['dialog:select-knowledge-files']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'dialog:select-knowledge-files', ...args)
}

export function windowClose(...args: AllInvokeChannels['window:close']['args']): Promise<AllInvokeChannels['window:close']['return']> {
  return ipc.invoke('window:close', ...args)
}
export function windowCloseWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['window:close']['args']): Promise<AllInvokeChannels['window:close']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'window:close', ...args)
}

export function onWindowCloseRequested(listener: (payload: AllEventChannels['window:close-requested']) => void): () => void {
  return ipc.on('window:close-requested', listener)
}

export function windowMinimize(...args: AllInvokeChannels['window:minimize']['args']): Promise<AllInvokeChannels['window:minimize']['return']> {
  return ipc.invoke('window:minimize', ...args)
}
export function windowMinimizeWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['window:minimize']['args']): Promise<AllInvokeChannels['window:minimize']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'window:minimize', ...args)
}

export function windowResolveClose(...args: AllInvokeChannels['window:resolve-close']['args']): Promise<AllInvokeChannels['window:resolve-close']['return']> {
  return ipc.invoke('window:resolve-close', ...args)
}
export function windowResolveCloseWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['window:resolve-close']['args']): Promise<AllInvokeChannels['window:resolve-close']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'window:resolve-close', ...args)
}

export function windowToggleMaximize(...args: AllInvokeChannels['window:toggle-maximize']['args']): Promise<AllInvokeChannels['window:toggle-maximize']['return']> {
  return ipc.invoke('window:toggle-maximize', ...args)
}
export function windowToggleMaximizeWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['window:toggle-maximize']['args']): Promise<AllInvokeChannels['window:toggle-maximize']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'window:toggle-maximize', ...args)
}
