/**
 * draft 领域 IPC 客户端。
 *
 * 渲染层只依赖本目录的领域函数；channel 名、参数与返回值由 shared/ipc-channels 类型契约约束。
 * WithSession 函数接收调用方冻结的项目会话；基础函数走 ipc-client 的当前会话校验。
 */
import { ipc } from '../ipc-client'
import type { AllInvokeChannels } from '../../shared/ipc-channels'
import type { ProjectSessionContext } from '../../shared/ipc-channels'

export function dbDraftAuthoritySequenceWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['db:draft-authority-sequence']['args']): Promise<AllInvokeChannels['db:draft-authority-sequence']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'db:draft-authority-sequence', ...args)
}

export function dbDraftCreateWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['db:draft-create']['args']): Promise<AllInvokeChannels['db:draft-create']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'db:draft-create', ...args)
}

export function dbDraftDeleteWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['db:draft-delete']['args']): Promise<AllInvokeChannels['db:draft-delete']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'db:draft-delete', ...args)
}

export function dbDraftExportAuthorityCurrentWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['db:draft-export-authority-current']['args']): Promise<AllInvokeChannels['db:draft-export-authority-current']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'db:draft-export-authority-current', ...args)
}

export function dbDraftExportSnapshotWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['db:draft-export-snapshot']['args']): Promise<AllInvokeChannels['db:draft-export-snapshot']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'db:draft-export-snapshot', ...args)
}

export function dbDraftGetFull(...args: AllInvokeChannels['db:draft-get-full']['args']): Promise<AllInvokeChannels['db:draft-get-full']['return']> {
  return ipc.invoke('db:draft-get-full', ...args)
}
export function dbDraftGetFullWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['db:draft-get-full']['args']): Promise<AllInvokeChannels['db:draft-get-full']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'db:draft-get-full', ...args)
}

export function dbDraftGetLatestWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['db:draft-get-latest']['args']): Promise<AllInvokeChannels['db:draft-get-latest']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'db:draft-get-latest', ...args)
}

export function dbDraftGetMaxFinalizedChapterWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['db:draft-get-max-finalized-chapter']['args']): Promise<AllInvokeChannels['db:draft-get-max-finalized-chapter']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'db:draft-get-max-finalized-chapter', ...args)
}

export function dbDraftGetMetaWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['db:draft-get-meta']['args']): Promise<AllInvokeChannels['db:draft-get-meta']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'db:draft-get-meta', ...args)
}

export function dbDraftList(...args: AllInvokeChannels['db:draft-list']['args']): Promise<AllInvokeChannels['db:draft-list']['return']> {
  return ipc.invoke('db:draft-list', ...args)
}
export function dbDraftListWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['db:draft-list']['args']): Promise<AllInvokeChannels['db:draft-list']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'db:draft-list', ...args)
}

export function dbDraftListAllWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['db:draft-list-all']['args']): Promise<AllInvokeChannels['db:draft-list-all']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'db:draft-list-all', ...args)
}

export function dbDraftListAnnotationsWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['db:draft-list-annotations']['args']): Promise<AllInvokeChannels['db:draft-list-annotations']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'db:draft-list-annotations', ...args)
}

export function dbDraftNextVersionWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['db:draft-next-version']['args']): Promise<AllInvokeChannels['db:draft-next-version']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'db:draft-next-version', ...args)
}

export function dbDraftReplaceAnnotationsWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['db:draft-replace-annotations']['args']): Promise<AllInvokeChannels['db:draft-replace-annotations']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'db:draft-replace-annotations', ...args)
}

export function dbDraftUpdateContentWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['db:draft-update-content']['args']): Promise<AllInvokeChannels['db:draft-update-content']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'db:draft-update-content', ...args)
}

export function dbRevisionGetFullWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['db:revision-get-full']['args']): Promise<AllInvokeChannels['db:revision-get-full']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'db:revision-get-full', ...args)
}

export function dbRevisionGetPending(...args: AllInvokeChannels['db:revision-get-pending']['args']): Promise<AllInvokeChannels['db:revision-get-pending']['return']> {
  return ipc.invoke('db:revision-get-pending', ...args)
}
export function dbRevisionListWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['db:revision-list']['args']): Promise<AllInvokeChannels['db:revision-list']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'db:revision-list', ...args)
}

export function dbRevisionMergeWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['db:revision-merge']['args']): Promise<AllInvokeChannels['db:revision-merge']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'db:revision-merge', ...args)
}

export function dbDraftGetFinalizedWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['db:draft-get-finalized']['args']): Promise<AllInvokeChannels['db:draft-get-finalized']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'db:draft-get-finalized', ...args)
}
