/**
 * skin 领域 IPC 客户端。
 *
 * 渲染层只依赖本目录的领域函数；channel 名、参数与返回值由 shared/ipc-channels 类型契约约束。
 * WithSession 函数接收调用方冻结的项目会话；基础函数走 ipc-client 的当前会话校验。
 */
import { ipc } from '../ipc-client'
import type { AllInvokeChannels } from '../../shared/ipc-channels'
import type { ProjectSessionContext } from '../../shared/ipc-channels'

export function skinExecute(...args: AllInvokeChannels['skin:execute']['args']): Promise<AllInvokeChannels['skin:execute']['return']> {
  return ipc.invoke('skin:execute', ...args)
}
export function skinExecuteWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['skin:execute']['args']): Promise<AllInvokeChannels['skin:execute']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'skin:execute', ...args)
}

export function skinGetState(...args: AllInvokeChannels['skin:get-state']['args']): Promise<AllInvokeChannels['skin:get-state']['return']> {
  return ipc.invoke('skin:get-state', ...args)
}
export function skinGetStateWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['skin:get-state']['args']): Promise<AllInvokeChannels['skin:get-state']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'skin:get-state', ...args)
}

export function skinReadCustomAsset(...args: AllInvokeChannels['skin:read-custom-asset']['args']): Promise<AllInvokeChannels['skin:read-custom-asset']['return']> {
  return ipc.invoke('skin:read-custom-asset', ...args)
}
export function skinReadCustomAssetWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['skin:read-custom-asset']['args']): Promise<AllInvokeChannels['skin:read-custom-asset']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'skin:read-custom-asset', ...args)
}
