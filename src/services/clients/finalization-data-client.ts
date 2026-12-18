/**
 * finalization-data 领域 IPC 客户端。
 *
 * 渲染层只依赖本目录的领域函数；channel 名、参数与返回值由 shared/ipc-channels 类型契约约束。
 * WithSession 函数接收调用方冻结的项目会话；基础函数走 ipc-client 的当前会话校验。
 */
import { ipc } from '../ipc-client'
import type { AllInvokeChannels } from '../../shared/ipc-channels'
import type { ProjectSessionContext } from '../../shared/ipc-channels'

export function dbFinalizationLinkKnowledgeDocument(...args: AllInvokeChannels['db:finalization-link-knowledge-document']['args']): Promise<AllInvokeChannels['db:finalization-link-knowledge-document']['return']> {
  return ipc.invoke('db:finalization-link-knowledge-document', ...args)
}
export function dbFinalizationLinkKnowledgeDocumentWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['db:finalization-link-knowledge-document']['args']): Promise<AllInvokeChannels['db:finalization-link-knowledge-document']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'db:finalization-link-knowledge-document', ...args)
}
