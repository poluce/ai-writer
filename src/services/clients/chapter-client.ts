/**
 * chapter 领域 IPC 客户端。
 *
 * 渲染层只依赖本目录的领域函数；channel 名、参数与返回值由 shared/ipc-channels 类型契约约束。
 * WithSession 函数接收调用方冻结的项目会话；基础函数走 ipc-client 的当前会话校验。
 */
import { ipc } from '../ipc-client'
import type { AllInvokeChannels } from '../../shared/ipc-channels'
import type { ProjectSessionContext } from '../../shared/ipc-channels'

export function chapterConfirmLegacyKnowledgeAbsent(...args: AllInvokeChannels['chapter:confirm-legacy-knowledge-absent']['args']): Promise<AllInvokeChannels['chapter:confirm-legacy-knowledge-absent']['return']> {
  return ipc.invoke('chapter:confirm-legacy-knowledge-absent', ...args)
}
export function chapterConfirmLegacyKnowledgeAbsentWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['chapter:confirm-legacy-knowledge-absent']['args']): Promise<AllInvokeChannels['chapter:confirm-legacy-knowledge-absent']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'chapter:confirm-legacy-knowledge-absent', ...args)
}

export function chapterDeleteFinalized(...args: AllInvokeChannels['chapter:delete-finalized']['args']): Promise<AllInvokeChannels['chapter:delete-finalized']['return']> {
  return ipc.invoke('chapter:delete-finalized', ...args)
}
export function chapterDeleteFinalizedWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['chapter:delete-finalized']['args']): Promise<AllInvokeChannels['chapter:delete-finalized']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'chapter:delete-finalized', ...args)
}

export function chapterListIncompleteDeletions(...args: AllInvokeChannels['chapter:list-incomplete-deletions']['args']): Promise<AllInvokeChannels['chapter:list-incomplete-deletions']['return']> {
  return ipc.invoke('chapter:list-incomplete-deletions', ...args)
}
export function chapterListIncompleteDeletionsWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['chapter:list-incomplete-deletions']['args']): Promise<AllInvokeChannels['chapter:list-incomplete-deletions']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'chapter:list-incomplete-deletions', ...args)
}

export function chapterRetryDeletion(...args: AllInvokeChannels['chapter:retry-deletion']['args']): Promise<AllInvokeChannels['chapter:retry-deletion']['return']> {
  return ipc.invoke('chapter:retry-deletion', ...args)
}
export function chapterRetryDeletionWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['chapter:retry-deletion']['args']): Promise<AllInvokeChannels['chapter:retry-deletion']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'chapter:retry-deletion', ...args)
}
