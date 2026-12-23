/**
 * knowledge 领域 IPC 客户端。
 *
 * 渲染层只依赖本目录的领域函数；channel 名、参数与返回值由 shared/ipc-channels 类型契约约束。
 * WithSession 函数接收调用方冻结的项目会话；基础函数走 ipc-client 的当前会话校验。
 */
import { ipc } from '../ipc-client'
import type { AllInvokeChannels } from '../../shared/ipc-channels'
import type { ProjectSessionContext } from '../../shared/ipc-channels'

export function kbBackfillVectorsWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['kb:backfill-vectors']['args']): Promise<AllInvokeChannels['kb:backfill-vectors']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'kb:backfill-vectors', ...args)
}

export function kbClearAllWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['kb:clear-all']['args']): Promise<AllInvokeChannels['kb:clear-all']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'kb:clear-all', ...args)
}

export function kbGetVectorRebuildStatusWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['kb:get-vector-rebuild-status']['args']): Promise<AllInvokeChannels['kb:get-vector-rebuild-status']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'kb:get-vector-rebuild-status', ...args)
}

export function kbImportTextWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['kb:import-text']['args']): Promise<AllInvokeChannels['kb:import-text']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'kb:import-text', ...args)
}

export function kbListDocumentsWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['kb:list-documents']['args']): Promise<AllInvokeChannels['kb:list-documents']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'kb:list-documents', ...args)
}

export function kbSearchWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['kb:search']['args']): Promise<AllInvokeChannels['kb:search']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'kb:search', ...args)
}

export function kbStatsWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['kb:stats']['args']): Promise<AllInvokeChannels['kb:stats']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'kb:stats', ...args)
}
