/**
 * config 领域 IPC 客户端。
 *
 * 渲染层只依赖本目录的领域函数；channel 名、参数与返回值由 shared/ipc-channels 类型契约约束。
 * WithSession 函数接收调用方冻结的项目会话；基础函数走 ipc-client 的当前会话校验。
 */
import { ipc } from '../ipc-client'
import type { AllInvokeChannels } from '../../shared/ipc-channels'
import type { ProjectSessionContext } from '../../shared/ipc-channels'

export function configGet(...args: AllInvokeChannels['config:get']['args']): Promise<AllInvokeChannels['config:get']['return']> {
  return ipc.invoke('config:get', ...args)
}
export function configGetWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['config:get']['args']): Promise<AllInvokeChannels['config:get']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'config:get', ...args)
}

export function configSet(...args: AllInvokeChannels['config:set']['args']): Promise<AllInvokeChannels['config:set']['return']> {
  return ipc.invoke('config:set', ...args)
}
export function configSetWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['config:set']['args']): Promise<AllInvokeChannels['config:set']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'config:set', ...args)
}
