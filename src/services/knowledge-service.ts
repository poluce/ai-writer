/**
 * knowledge-service — 知识库数据访问服务
 *
 * 封装 KnowledgeOverview 和 KnowledgePanel 中的 IPC 调用，
 * 避免组件直接与 IPC 通信。
 */


import type {
  AppErrorCode,
  AppFailure,
  ProjectSessionContext,
} from '../shared/ipc-channels'
import { fsGrantReadFile } from './clients/file-client'
import { kbBackfillVectors, kbClearAll, kbGetVectorlessCount, kbImportPlanningTextWithSession, kbListDocuments, kbRemoveDocument, kbStats } from './clients/knowledge-client'
import { dialogSelectKnowledgeFiles } from './clients/window-client'


export interface PlanningMaterial {
  fileName: string
  text: string
}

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

/** 加载文档列表 */
export async function listDocuments(expectedProjectPath: string): Promise<KBDocument[]> {
  return unwrapKnowledgeValue(await kbListDocuments(expectedProjectPath))
}

/** 获取知识库统计 */
export async function getStats(expectedProjectPath: string): Promise<KBStatsData> {
  return unwrapKnowledgeValue(await kbStats(expectedProjectPath))
}

/** 获取缺失向量的文档块数量 */
export async function getVectorlessCount(expectedProjectPath: string): Promise<number> {
  const result = unwrapKnowledgeValue(await kbGetVectorlessCount(expectedProjectPath))
  return result.count
}

/** 执行向量回填 */
export async function backfillVectors(expectedProjectPath: string): Promise<{ success: boolean; processed: number; failed: number; error?: string }> {
  return kbBackfillVectors(expectedProjectPath) as Promise<{ success: boolean; processed: number; failed: number; error?: string }>
}

/** 清空当前项目知识库 */
export async function clearKnowledgeBase(expectedProjectPath: string): Promise<{ success: boolean; error?: string }> {
  return kbClearAll(expectedProjectPath)
}

export async function removeKnowledgeDocument(docId: string, expectedProjectPath: string) {
  return kbRemoveDocument(docId, expectedProjectPath)
}

/** 读取用户通过系统文件选择器明确授权的创作资料。 */
export async function selectPlanningMaterials(): Promise<PlanningMaterial[]> {
  const grants = await dialogSelectKnowledgeFiles()
  if (!grants) return []
  const materials: PlanningMaterial[] = []
  for (const grant of grants) {
    const result = await fsGrantReadFile(grant.grantId)
    if (!result.success) throw new Error(result.error || `Could not read ${grant.displayName}`)
    materials.push({ fileName: grant.displayName, text: result.content })
  }
  return materials
}

/** 将普通创作资料写入当前冻结项目的 project-knowledge 语料。 */
export async function importPlanningMaterial(
  projectSession: ProjectSessionContext,
  material: PlanningMaterial,
) {
  return kbImportPlanningTextWithSession(projectSession, material.text, material.fileName, projectSession.projectPath)
}
