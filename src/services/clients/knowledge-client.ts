/**
 * knowledge 领域 IPC 客户端。
 *
 * 渲染层只依赖本目录的领域函数；channel 名、参数与返回值由 shared/ipc-channels 类型契约约束。
 * WithSession 函数接收调用方冻结的项目会话；基础函数走 ipc-client 的当前会话校验。
 */
import { ipc } from '../ipc-client'
import type { AllInvokeChannels } from '../../shared/ipc-channels'
import type { ProjectSessionContext } from '../../shared/ipc-channels'

export function kbBackfillVectors(...args: AllInvokeChannels['kb:backfill-vectors']['args']): Promise<AllInvokeChannels['kb:backfill-vectors']['return']> {
  return ipc.invoke('kb:backfill-vectors', ...args)
}
export function kbBackfillVectorsWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['kb:backfill-vectors']['args']): Promise<AllInvokeChannels['kb:backfill-vectors']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'kb:backfill-vectors', ...args)
}

export function kbClearAll(...args: AllInvokeChannels['kb:clear-all']['args']): Promise<AllInvokeChannels['kb:clear-all']['return']> {
  return ipc.invoke('kb:clear-all', ...args)
}
export function kbClearAllWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['kb:clear-all']['args']): Promise<AllInvokeChannels['kb:clear-all']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'kb:clear-all', ...args)
}

export function kbGetVectorRebuildStatus(...args: AllInvokeChannels['kb:get-vector-rebuild-status']['args']): Promise<AllInvokeChannels['kb:get-vector-rebuild-status']['return']> {
  return ipc.invoke('kb:get-vector-rebuild-status', ...args)
}
export function kbGetVectorRebuildStatusWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['kb:get-vector-rebuild-status']['args']): Promise<AllInvokeChannels['kb:get-vector-rebuild-status']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'kb:get-vector-rebuild-status', ...args)
}

export function kbGetVectorlessCount(...args: AllInvokeChannels['kb:get-vectorless-count']['args']): Promise<AllInvokeChannels['kb:get-vectorless-count']['return']> {
  return ipc.invoke('kb:get-vectorless-count', ...args)
}
export function kbGetVectorlessCountWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['kb:get-vectorless-count']['args']): Promise<AllInvokeChannels['kb:get-vectorless-count']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'kb:get-vectorless-count', ...args)
}

export function kbImportPlanningText(...args: AllInvokeChannels['kb:import-planning-text']['args']): Promise<AllInvokeChannels['kb:import-planning-text']['return']> {
  return ipc.invoke('kb:import-planning-text', ...args)
}
export function kbImportPlanningTextWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['kb:import-planning-text']['args']): Promise<AllInvokeChannels['kb:import-planning-text']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'kb:import-planning-text', ...args)
}

export function kbImportText(...args: AllInvokeChannels['kb:import-text']['args']): Promise<AllInvokeChannels['kb:import-text']['return']> {
  return ipc.invoke('kb:import-text', ...args)
}
export function kbImportTextWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['kb:import-text']['args']): Promise<AllInvokeChannels['kb:import-text']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'kb:import-text', ...args)
}

export function kbListDocuments(...args: AllInvokeChannels['kb:list-documents']['args']): Promise<AllInvokeChannels['kb:list-documents']['return']> {
  return ipc.invoke('kb:list-documents', ...args)
}
export function kbListDocumentsWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['kb:list-documents']['args']): Promise<AllInvokeChannels['kb:list-documents']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'kb:list-documents', ...args)
}

export function kbRemoveDocument(...args: AllInvokeChannels['kb:remove-document']['args']): Promise<AllInvokeChannels['kb:remove-document']['return']> {
  return ipc.invoke('kb:remove-document', ...args)
}
export function kbRemoveDocumentWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['kb:remove-document']['args']): Promise<AllInvokeChannels['kb:remove-document']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'kb:remove-document', ...args)
}

export function kbSearch(...args: AllInvokeChannels['kb:search']['args']): Promise<AllInvokeChannels['kb:search']['return']> {
  return ipc.invoke('kb:search', ...args)
}
export function kbSearchWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['kb:search']['args']): Promise<AllInvokeChannels['kb:search']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'kb:search', ...args)
}

export function kbStats(...args: AllInvokeChannels['kb:stats']['args']): Promise<AllInvokeChannels['kb:stats']['return']> {
  return ipc.invoke('kb:stats', ...args)
}
export function kbStatsWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['kb:stats']['args']): Promise<AllInvokeChannels['kb:stats']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'kb:stats', ...args)
}
