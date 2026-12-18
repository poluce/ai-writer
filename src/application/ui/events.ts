/**
 * 渲染层 UI 事件适配。
 *
 * 组件通过具名的应用层函数发布/订阅跨组件事件，不再直接依赖底层
 * `globalEventBus` 的实现。适配器内部转发到同一事件总线实例，因此
 * 服务层、store 以及既有测试通过 `globalEventBus` 触发的刷新行为保持不变。
 */

import { globalEventBus, type EventPayloadMap } from '../../shared/event-bus'

export type RefreshResourcePayload = EventPayloadMap['REFRESH_RESOURCE']
export type ArchFileUpdatedPayload = EventPayloadMap['ARCH_FILE_UPDATED']
export type FinalizeCompletePayload = EventPayloadMap['FINALIZE_COMPLETE']
export type WorkflowCompletePayload = EventPayloadMap['WORKFLOW_COMPLETE']
export type ChapterDeletionUpdatedPayload = EventPayloadMap['CHAPTER_DELETION_UPDATED']

/** 请求项目资源（文件树、草稿、蓝图、审稿等）刷新。 */
export function emitRefreshResource(payload: RefreshResourcePayload): void {
  globalEventBus.emit('REFRESH_RESOURCE', payload)
}

/** 订阅项目资源刷新事件，返回解绑函数。 */
export function onRefreshResource(handler: (payload: RefreshResourcePayload) => void): () => void {
  return globalEventBus.on('REFRESH_RESOURCE', handler)
}

/** 订阅单个架构文件的更新事件。 */
export function onArchFileUpdated(handler: (payload: ArchFileUpdatedPayload) => void): () => void {
  return globalEventBus.on('ARCH_FILE_UPDATED', handler)
}

/** 订阅章节定稿完成事件。 */
export function onFinalizeComplete(handler: (payload: FinalizeCompletePayload) => void): () => void {
  return globalEventBus.on('FINALIZE_COMPLETE', handler)
}

/** 订阅工作流（含后处理）完成事件。 */
export function onWorkflowComplete(handler: (payload: WorkflowCompletePayload) => void): () => void {
  return globalEventBus.on('WORKFLOW_COMPLETE', handler)
}

/** 发布章节删除收据变化事件（待人工确认、清理完成或失败）。 */
export function emitChapterDeletionUpdated(payload: ChapterDeletionUpdatedPayload): void {
  globalEventBus.emit('CHAPTER_DELETION_UPDATED', payload)
}

/** 订阅章节删除收据变化事件。 */
export function onChapterDeletionUpdated(
  handler: (payload: ChapterDeletionUpdatedPayload) => void,
): () => void {
  return globalEventBus.on('CHAPTER_DELETION_UPDATED', handler)
}
