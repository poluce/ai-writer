/**
 * world-map 领域 IPC 客户端。
 *
 * 渲染层只依赖本目录的领域函数；channel 名、参数与返回值由 shared/ipc-channels 类型契约约束。
 * WithSession 函数接收调用方冻结的项目会话；基础函数走 ipc-client 的当前会话校验。
 */
import { ipc } from '../ipc-client'
import type { AllInvokeChannels } from '../../shared/ipc-channels'
import type { ProjectSessionContext } from '../../shared/ipc-channels'

export function worldMapLoad(...args: AllInvokeChannels['world-map:load']['args']): Promise<AllInvokeChannels['world-map:load']['return']> {
  return ipc.invoke('world-map:load', ...args)
}
export function worldMapLoadWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['world-map:load']['args']): Promise<AllInvokeChannels['world-map:load']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'world-map:load', ...args)
}

export function worldMapSave(...args: AllInvokeChannels['world-map:save']['args']): Promise<AllInvokeChannels['world-map:save']['return']> {
  return ipc.invoke('world-map:save', ...args)
}
export function worldMapSaveWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['world-map:save']['args']): Promise<AllInvokeChannels['world-map:save']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'world-map:save', ...args)
}
