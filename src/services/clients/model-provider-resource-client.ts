/**
 * model-provider-resource 领域 IPC 客户端。
 *
 * 渲染层只依赖本目录的领域函数；channel 名、参数与返回值由 shared/ipc-channels 类型契约约束。
 * WithSession 函数接收调用方冻结的项目会话；基础函数走 ipc-client 的当前会话校验。
 */
import { ipc } from '../ipc-client'
import type { AllInvokeChannels } from '../../shared/ipc-channels'
import type { ProjectSessionContext } from '../../shared/ipc-channels'

export function modelProviderResourceOpen(...args: AllInvokeChannels['model-provider-resource:open']['args']): Promise<AllInvokeChannels['model-provider-resource:open']['return']> {
  return ipc.invoke('model-provider-resource:open', ...args)
}
export function modelProviderResourceOpenWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['model-provider-resource:open']['args']): Promise<AllInvokeChannels['model-provider-resource:open']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'model-provider-resource:open', ...args)
}
