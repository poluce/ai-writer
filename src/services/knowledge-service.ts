/**
 * knowledge-service — 知识库结果解包与共享类型。
 *
 * 界面通过 knowledge-client 的会话接口访问知识库；这里只保留错误解包和数据类型。
 */

import type {
  AppErrorCode,
  AppFailure,
} from '../shared/ipc-channels'
export class KnowledgeBaseServiceError extends Error {
  constructor(public readonly code: AppErrorCode, message?: string) {
    super(message ?? code)
    this.name = 'KnowledgeBaseServiceError'
  }
}

export function unwrapKnowledgeValue<T>(result: T | AppFailure): T {
  if (
    typeof result === 'object' &&
    result !== null &&
    'success' in result &&
    result.success === false &&
    'errorCode' in result
  ) {
    throw new KnowledgeBaseServiceError(result.errorCode, result.error)
  }
  return result as T
}

/** 已导入文档 */
export interface KBDocument {
  id: string
  fileName: string
  importedAt: string
  chunkCount: number
  filePath: string
}

/** 检索结果 */
export interface SearchResult {
  text: string
  score: number
  fileName: string
}

/** 知识库统计 */
export interface KBStatsData {
  documentCount: number
  totalChunks: number
  vectorDimension: number
}

/**
 * A provider-free capability/status read for the explicit vector rebuild
 * action.  `embeddingConfigured` must be true before the UI offers a button.
 */
export interface VectorRebuildStatus {
  embeddingConfigured: boolean
  canRebuild: boolean
  totalChunks: number
  vectorlessCount: number
  activeVectorDimension: number
}
