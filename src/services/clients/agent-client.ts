/**
 * agent 领域 IPC 客户端。
 *
 * 渲染层只依赖本目录的领域函数；channel 名、参数与返回值由 shared/ipc-channels 类型契约约束。
 * WithSession 函数接收调用方冻结的项目会话；基础函数走 ipc-client 的当前会话校验。
 */
import { ipc } from '../ipc-client'
import type { AllInvokeChannels, AllEventChannels } from '../../shared/ipc-channels'

export function agentAbort(...args: AllInvokeChannels['agent:abort']['args']): Promise<AllInvokeChannels['agent:abort']['return']> {
  return ipc.invoke('agent:abort', ...args)
}
export function agentSteer(...args: AllInvokeChannels['agent:steer']['args']): Promise<AllInvokeChannels['agent:steer']['return']> {
  return ipc.invoke('agent:steer', ...args)
}
export function agentConfirm(...args: AllInvokeChannels['agent:confirm']['args']): Promise<AllInvokeChannels['agent:confirm']['return']> {
  return ipc.invoke('agent:confirm', ...args)
}
export function onAgentConversationsUpdated(listener: (payload: AllEventChannels['agent:conversations-updated']) => void): () => void {
  return ipc.on('agent:conversations-updated', listener)
}

export function agentDiscardSession(...args: AllInvokeChannels['agent:discard-session']['args']): Promise<AllInvokeChannels['agent:discard-session']['return']> {
  return ipc.invoke('agent:discard-session', ...args)
}
export function onAgentEvent(listener: (payload: AllEventChannels['agent:event']) => void): () => void {
  return ipc.on('agent:event', listener)
}

export function agentListConversations(...args: AllInvokeChannels['agent:list-conversations']['args']): Promise<AllInvokeChannels['agent:list-conversations']['return']> {
  return ipc.invoke('agent:list-conversations', ...args)
}
export function agentPrompt(...args: AllInvokeChannels['agent:prompt']['args']): Promise<AllInvokeChannels['agent:prompt']['return']> {
  return ipc.invoke('agent:prompt', ...args)
}
export function agentRenameConversation(...args: AllInvokeChannels['agent:rename-conversation']['args']): Promise<AllInvokeChannels['agent:rename-conversation']['return']> {
  return ipc.invoke('agent:rename-conversation', ...args)
}
export function onAgentRendererAction(listener: (payload: AllEventChannels['agent:renderer-action']) => void): () => void {
  return ipc.on('agent:renderer-action', listener)
}

export function agentRendererActionResult(...args: AllInvokeChannels['agent:renderer-action-result']['args']): Promise<AllInvokeChannels['agent:renderer-action-result']['return']> {
  return ipc.invoke('agent:renderer-action-result', ...args)
}
export function agentSystemPrompt(...args: AllInvokeChannels['agent:system-prompt']['args']): Promise<AllInvokeChannels['agent:system-prompt']['return']> {
  return ipc.invoke('agent:system-prompt', ...args)
}
