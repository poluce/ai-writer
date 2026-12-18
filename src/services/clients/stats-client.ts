/**
 * stats 领域 IPC 客户端。
 *
 * 渲染层只依赖本目录的领域函数；channel 名、参数与返回值由 shared/ipc-channels 类型契约约束。
 * WithSession 函数接收调用方冻结的项目会话；基础函数走 ipc-client 的当前会话校验。
 */
import { ipc } from '../ipc-client'
import type { AllInvokeChannels } from '../../shared/ipc-channels'
import type { ProjectSessionContext } from '../../shared/ipc-channels'

export function dbGetLlmHistory(...args: AllInvokeChannels['db:get-llm-history']['args']): Promise<AllInvokeChannels['db:get-llm-history']['return']> {
  return ipc.invoke('db:get-llm-history', ...args)
}
export function dbGetLlmHistoryWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['db:get-llm-history']['args']): Promise<AllInvokeChannels['db:get-llm-history']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'db:get-llm-history', ...args)
}

export function dbGetLlmStats(...args: AllInvokeChannels['db:get-llm-stats']['args']): Promise<AllInvokeChannels['db:get-llm-stats']['return']> {
  return ipc.invoke('db:get-llm-stats', ...args)
}
export function dbGetLlmStatsWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['db:get-llm-stats']['args']): Promise<AllInvokeChannels['db:get-llm-stats']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'db:get-llm-stats', ...args)
}

export function dbLlmCallsClear(...args: AllInvokeChannels['db:llm-calls-clear']['args']): Promise<AllInvokeChannels['db:llm-calls-clear']['return']> {
  return ipc.invoke('db:llm-calls-clear', ...args)
}
export function dbLlmCallsClearWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['db:llm-calls-clear']['args']): Promise<AllInvokeChannels['db:llm-calls-clear']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'db:llm-calls-clear', ...args)
}
