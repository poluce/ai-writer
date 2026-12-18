/**
 * review 领域 IPC 客户端。
 *
 * 渲染层只依赖本目录的领域函数；channel 名、参数与返回值由 shared/ipc-channels 类型契约约束。
 * WithSession 函数接收调用方冻结的项目会话；基础函数走 ipc-client 的当前会话校验。
 */
import { ipc } from '../ipc-client'
import type { AllInvokeChannels } from '../../shared/ipc-channels'
import type { ProjectSessionContext } from '../../shared/ipc-channels'

export function dbReviewCreate(...args: AllInvokeChannels['db:review-create']['args']): Promise<AllInvokeChannels['db:review-create']['return']> {
  return ipc.invoke('db:review-create', ...args)
}
export function dbReviewCreateWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['db:review-create']['args']): Promise<AllInvokeChannels['db:review-create']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'db:review-create', ...args)
}

export function dbReviewDelete(...args: AllInvokeChannels['db:review-delete']['args']): Promise<AllInvokeChannels['db:review-delete']['return']> {
  return ipc.invoke('db:review-delete', ...args)
}
export function dbReviewDeleteWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['db:review-delete']['args']): Promise<AllInvokeChannels['db:review-delete']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'db:review-delete', ...args)
}

export function dbReviewGetFull(...args: AllInvokeChannels['db:review-get-full']['args']): Promise<AllInvokeChannels['db:review-get-full']['return']> {
  return ipc.invoke('db:review-get-full', ...args)
}
export function dbReviewGetFullWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['db:review-get-full']['args']): Promise<AllInvokeChannels['db:review-get-full']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'db:review-get-full', ...args)
}

export function dbReviewGetLatest(...args: AllInvokeChannels['db:review-get-latest']['args']): Promise<AllInvokeChannels['db:review-get-latest']['return']> {
  return ipc.invoke('db:review-get-latest', ...args)
}
export function dbReviewGetLatestWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['db:review-get-latest']['args']): Promise<AllInvokeChannels['db:review-get-latest']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'db:review-get-latest', ...args)
}

export function dbReviewList(...args: AllInvokeChannels['db:review-list']['args']): Promise<AllInvokeChannels['db:review-list']['return']> {
  return ipc.invoke('db:review-list', ...args)
}
export function dbReviewListWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['db:review-list']['args']): Promise<AllInvokeChannels['db:review-list']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'db:review-list', ...args)
}

export function dbReviewNextIndex(...args: AllInvokeChannels['db:review-next-index']['args']): Promise<AllInvokeChannels['db:review-next-index']['return']> {
  return ipc.invoke('db:review-next-index', ...args)
}
export function dbReviewNextIndexWithSession(projectSession: ProjectSessionContext, ...args: AllInvokeChannels['db:review-next-index']['args']): Promise<AllInvokeChannels['db:review-next-index']['return']> {
  return ipc.invokeWithProjectSession(projectSession, 'db:review-next-index', ...args)
}
