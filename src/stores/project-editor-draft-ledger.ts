/**
 * 兼容入口：纯账本模型与操作位于 `src/shared/project-editor-draft-ledger.ts`。
 *
 * store 层的写入器组合由 `src/stores/editor-store.ts` 的
 * `composeEditorDraftTabWriter` 统一提供。保留本文件是为了让既有测试继续从
 * 原路径导入；新代码应直接依赖上述两个归属明确的模块。
 */
export * from '../shared/project-editor-draft-ledger'
