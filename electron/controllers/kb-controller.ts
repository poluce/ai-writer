import { app, ipcMain, dialog } from 'electron'
import type { IpcMainInvokeEvent } from 'electron'
import { isProjectSessionContext } from '../../src/shared/project-session-context'
import {
  getEmbeddingConfig,
  hasUsableEmbeddingConfig,
  type EmbeddingConfig,
} from '../services/embedding-config'
import { knowledgeBaseLoader } from '../services/knowledge-base-loader'
import { mainText } from '../i18n'
import { getActiveProjectPath } from '../database-lifecycle'
import { projectAccess } from '../services/project-access'
import { assertRequiredExpectedProjectPath } from '../utils/project-context'
import { externalFileGrants } from '../services/external-file-grant-service'
import {
  LEGACY_VECTOR_MIGRATION_BLOCKED,
  LegacyVectorMigrationBlockedError,
} from '../services/knowledge-base-migration-error'
import {
  assertKnowledgeBaseStoragePathSupported,
  projectStoragePreflightFailure,
} from '../services/project-storage-preflight'

function text(zhCNText: string, enUSText: string): string {
  return mainText(app.getLocale(), zhCNText, enUSText)
}

const KNOWLEDGE_BASE_GRANT_TTL_MS = 10 * 60 * 1000

function legacyMigrationBlockedFailure(): {
  success: false
  errorCode: typeof LEGACY_VECTOR_MIGRATION_BLOCKED
  error: string
} {
  return {
    success: false,
    errorCode: LEGACY_VECTOR_MIGRATION_BLOCKED,
    error: text(
      '旧版知识库数据需要先修复后才能继续。请修正项目中的 vectors.json，然后重试。',
      'Legacy knowledge-base data must be repaired before continuing. Fix vectors.json in the project, then try again.',
    ),
  }
}

function isLegacyMigrationBlockedError(error: unknown): boolean {
  if (error instanceof LegacyVectorMigrationBlockedError) return true
  if (!error || typeof error !== 'object' || !('code' in error)) return false
  return (error as { code?: unknown }).code === LEGACY_VECTOR_MIGRATION_BLOCKED
}

function isLegacyMigrationBlockedResult(value: unknown): boolean {
  if (!value || typeof value !== 'object') return false
  if (!('success' in value) || !('errorCode' in value)) return false
  return (value as { success?: unknown }).success === false
    && (value as { errorCode?: unknown }).errorCode === LEGACY_VECTOR_MIGRATION_BLOCKED
}

function requireProjectPath(expectedProjectPath: string): string {
  assertRequiredExpectedProjectPath(getActiveProjectPath(), expectedProjectPath)
  return expectedProjectPath
}

function resolveEmbeddingCallConfig(): {
  protocol: EmbeddingConfig['protocol']
  model: EmbeddingConfig['model'] | { baseUrl: string; apiKey: string }
} {
  const embConfig = getEmbeddingConfig()
  if (!embConfig) {
    return { protocol: 'openai', model: { baseUrl: '', apiKey: '' } }
  }
  return { protocol: embConfig.protocol, model: embConfig.model }
}

function knowledgeBaseMutationResult(
  success: boolean,
  failureZh: string,
  failureEn: string,
): { success: true } | { success: false; error: string } {
  if (success) return { success: true }
  return { success: false, error: text(failureZh, failureEn) }
}

type KnowledgeBaseHandler<Args extends unknown[] = unknown[]> = (
  event: IpcMainInvokeEvent,
  ...args: Args
) => unknown

function registerKnowledgeBaseHandler<Args extends unknown[]>(
  channel: string,
  handler: KnowledgeBaseHandler<Args>,
): void {
  ipcMain.handle(channel, async (event, ...args: unknown[]) => {
    if (!channel.startsWith('kb:')) return handler(event, ...(args as Args))
    const candidate = args.at(-1)
    const context = isProjectSessionContext(candidate) ? candidate : undefined
    if (context) args.pop()
    const projectSession = projectAccess.assertCurrentProjectContext(context, getActiveProjectPath())
    try {
      assertKnowledgeBaseStoragePathSupported(projectSession.rootPath)
      const result = await handler(event, ...(args as Args))
      if (isLegacyMigrationBlockedResult(result)) return legacyMigrationBlockedFailure()
      return result
    } catch (error) {
      if (isLegacyMigrationBlockedError(error)) return legacyMigrationBlockedFailure()
      const storageFailure = projectStoragePreflightFailure(error)
      if (storageFailure) return storageFailure
      throw error
    }
  })
}

export function registerKBController(): void {
  // 所有 kb:* 操作需携带同一冻结会话；选择文件/目录仍是外部授权能力。
  registerKnowledgeBaseHandler('kb:import-text', async (_event, text: string, fileName: string, expectedProjectPath: string) => {
    const projectPath = requireProjectPath(expectedProjectPath)
    const embedding = resolveEmbeddingCallConfig()
    return knowledgeBaseLoader.run((kb) => kb.importText(
      text,
      fileName,
      projectPath,
      embedding.protocol,
      embedding.model,
    ))
  })

  registerKnowledgeBaseHandler('kb:import-planning-text', async (_event, text: string, fileName: string, expectedProjectPath: string) => {
    const projectPath = requireProjectPath(expectedProjectPath)
    const embedding = resolveEmbeddingCallConfig()
    return knowledgeBaseLoader.run((kb) => kb.importText(
      text,
      fileName,
      projectPath,
      embedding.protocol,
      embedding.model,
      { mode: 'fts-only' },
    ))
  })

  registerKnowledgeBaseHandler('kb:search', async (_event, query: string, topK: number | undefined, expectedProjectPath: string) => {
    const projectPath = requireProjectPath(expectedProjectPath)
    const embConfig = getEmbeddingConfig()

    return knowledgeBaseLoader.run((kb) => {
      if (embConfig) {
        return kb.searchKnowledge(query, projectPath, embConfig.protocol, embConfig.model, topK ?? 5)
      }
      return kb.searchKnowledgeFTS(query, projectPath, topK ?? 5)
    })
  })

  registerKnowledgeBaseHandler('kb:list-documents', async (_event, expectedProjectPath: string) => {
    const projectPath = requireProjectPath(expectedProjectPath)
    return knowledgeBaseLoader.run((kb) => kb.listDocuments(projectPath))
  })

  registerKnowledgeBaseHandler('kb:remove-document', async (_event, docId: string, expectedProjectPath: string) => {
    const projectPath = requireProjectPath(expectedProjectPath)
    return knowledgeBaseLoader.run(async (kb) => {
      try {
        const success = await kb.removeDocument(docId, projectPath)
        return knowledgeBaseMutationResult(
          success,
          '删除知识库文档失败',
          'Could not remove the knowledge-base document',
        )
      } catch (error) {
        if (isLegacyMigrationBlockedError(error)) throw error
        return knowledgeBaseMutationResult(
          false,
          '删除知识库文档失败',
          'Could not remove the knowledge-base document',
        )
      }
    })
  })

  registerKnowledgeBaseHandler('kb:clear-all', async (_event, expectedProjectPath: string) => {
    const projectPath = requireProjectPath(expectedProjectPath)
    return knowledgeBaseLoader.run(async (kb) => {
      const success = await kb.clearKnowledgeBase(projectPath)
      return knowledgeBaseMutationResult(
        success,
        '清空知识库失败',
        'Could not clear the knowledge base',
      )
    })
  })

  registerKnowledgeBaseHandler('kb:stats', async (_event, expectedProjectPath: string) => {
    const projectPath = requireProjectPath(expectedProjectPath)
    return knowledgeBaseLoader.run((kb) => kb.getKnowledgeStats(projectPath))
  })

  registerKnowledgeBaseHandler('kb:get-vectorless-count', async (_event, expectedProjectPath: string) => {
    const projectPath = requireProjectPath(expectedProjectPath)
    return knowledgeBaseLoader.run((kb) => kb.getVectorlessCount(projectPath))
  })

  registerKnowledgeBaseHandler('kb:get-vector-rebuild-status', async (_event, expectedProjectPath: string) => {
    const projectPath = requireProjectPath(expectedProjectPath)
    const embConfig = getEmbeddingConfig()
    // Do not cause a provider request, or even offer the action, until the
    // user has configured a usable embedding model.
    if (!hasUsableEmbeddingConfig(embConfig)) {
      return {
        embeddingConfigured: false,
        canRebuild: false,
        totalChunks: 0,
        vectorlessCount: 0,
        activeVectorDimension: 0,
      }
    }
    return knowledgeBaseLoader.run(async (kb) => {
      const [stats, vectorless] = await Promise.all([
        kb.getKnowledgeStats(projectPath),
        kb.getVectorlessCount(projectPath),
      ])
      return {
        embeddingConfigured: true,
        canRebuild: stats.totalChunks > 0,
        totalChunks: stats.totalChunks,
        vectorlessCount: vectorless.count,
        activeVectorDimension: stats.vectorDimension,
      }
    })
  })

  registerKnowledgeBaseHandler('kb:backfill-vectors', async (_event, expectedProjectPath: string) => {
    const projectPath = requireProjectPath(expectedProjectPath)
    const embConfig = getEmbeddingConfig()
    if (!hasUsableEmbeddingConfig(embConfig)) {
      return {
        success: false,
        processed: 0,
        failed: 0,
        errorCode: 'EMBEDDING_MODEL_NOT_CONFIGURED',
        error: text('未配置 Embedding 模型', 'No embedding model is configured'),
      }
    }
    return knowledgeBaseLoader.run((kb) => kb.backfillVectors(projectPath, embConfig.protocol, embConfig.model))
  })

  registerKnowledgeBaseHandler('dialog:select-knowledge-files', async (event) => {
    const result = await dialog.showOpenDialog({
      properties: ['openFile', 'multiSelections'],
      title: text('选择要导入的文档', 'Choose documents to import'),
      filters: [{ name: text('文本文件', 'Text files'), extensions: ['txt', 'md', 'markdown'] }],
    })
    if (result.canceled || result.filePaths.length === 0) return null
    return result.filePaths.map((filePath) => {
      const grant = externalFileGrants.issueFile({
        webContentsId: event.sender.id,
        filePath,
        operations: ['read'],
        ttlMs: KNOWLEDGE_BASE_GRANT_TTL_MS,
        maxUses: 1,
      })
      event.sender.once('destroyed', () => externalFileGrants.revoke(grant.grantId))
      return { grantId: grant.grantId, displayName: filePath.split(/[\\/]/).pop() || filePath }
    })
  })
}
