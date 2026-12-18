/**
 * misc 领域 IPC 客户端。
 *
 * 渲染层只依赖本目录的领域函数；channel 名、参数与返回值由 shared/ipc-channels 类型契约约束。
 * WithSession 函数接收调用方冻结的项目会话；基础函数走 ipc-client 的当前会话校验。
 */
import { ipc } from '../ipc-client'
import type { AllInvokeChannels } from '../../shared/ipc-channels'
import type { ProjectSessionContext } from '../../shared/ipc-channels'

export function promptDeleteGlobal(...args: AllInvokeChannels['prompt:delete-global']['args']): Promise<AllInvokeChannels['prompt:delete-global']['return']> {
  return ipc.invoke('prompt:delete-global', ...args)
}
export function promptDeleteGlobalWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['prompt:delete-global']['args']): Promise<AllInvokeChannels['prompt:delete-global']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'prompt:delete-global', ...args)
}

export function promptLoadGlobal(...args: AllInvokeChannels['prompt:load-global']['args']): Promise<AllInvokeChannels['prompt:load-global']['return']> {
  return ipc.invoke('prompt:load-global', ...args)
}
export function promptLoadGlobalWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['prompt:load-global']['args']): Promise<AllInvokeChannels['prompt:load-global']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'prompt:load-global', ...args)
}

export function promptSaveGlobal(...args: AllInvokeChannels['prompt:save-global']['args']): Promise<AllInvokeChannels['prompt:save-global']['return']> {
  return ipc.invoke('prompt:save-global', ...args)
}
export function promptSaveGlobalWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['prompt:save-global']['args']): Promise<AllInvokeChannels['prompt:save-global']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'prompt:save-global', ...args)
}
