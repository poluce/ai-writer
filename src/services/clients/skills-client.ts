/**
 * skills 领域 IPC 客户端。
 *
 * 渲染层只依赖本目录的领域函数；channel 名、参数与返回值由 shared/ipc-channels 类型契约约束。
 * WithSession 函数接收调用方冻结的项目会话；基础函数走 ipc-client 的当前会话校验。
 */
import { ipc } from '../ipc-client'
import type { AllInvokeChannels } from '../../shared/ipc-channels'
import type { ProjectSessionContext } from '../../shared/ipc-channels'

export function skillsLoadCatalog(...args: AllInvokeChannels['skills:load-catalog']['args']): Promise<AllInvokeChannels['skills:load-catalog']['return']> {
  return ipc.invoke('skills:load-catalog', ...args)
}
export function skillsLoadCatalogWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['skills:load-catalog']['args']): Promise<AllInvokeChannels['skills:load-catalog']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'skills:load-catalog', ...args)
}

export function skillsLoadUserCatalog(...args: AllInvokeChannels['skills:load-user-catalog']['args']): Promise<AllInvokeChannels['skills:load-user-catalog']['return']> {
  return ipc.invoke('skills:load-user-catalog', ...args)
}
export function skillsLoadUserCatalogWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['skills:load-user-catalog']['args']): Promise<AllInvokeChannels['skills:load-user-catalog']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'skills:load-user-catalog', ...args)
}

export function skillsUninstallUser(...args: AllInvokeChannels['skills:uninstall-user']['args']): Promise<AllInvokeChannels['skills:uninstall-user']['return']> {
  return ipc.invoke('skills:uninstall-user', ...args)
}
export function skillsUninstallUserWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['skills:uninstall-user']['args']): Promise<AllInvokeChannels['skills:uninstall-user']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'skills:uninstall-user', ...args)
}
