import type { DurableConversationRecord, DurableConversationValues } from '../durable-conversation-store'

/** 新建 durable 会话记录（含旧会话迁移）所需的元数据；存储目录名由调用方另行分配。 */
export interface RecordCreationMetadata {
  createdAt: number
  modifiedAt: number
  cwd?: string
  name?: string
  values?: DurableConversationValues
  legacySources?: string[]
}

/**
 * 构造写入侧车索引的记录：只带上调用方给出的可选字段，modifiedAt 不早于 createdAt，
 * 字段顺序与索引序列化保持一致。纯函数，不触发任何 I/O。
 */
export function createDurableConversationRecord(
  conversationId: string,
  storageDir: string,
  metadata: RecordCreationMetadata,
): DurableConversationRecord {
  return {
    id: conversationId,
    storageDir,
    createdAt: metadata.createdAt,
    modifiedAt: Math.max(metadata.createdAt, metadata.modifiedAt),
    ...(metadata.cwd !== undefined ? { cwd: metadata.cwd } : {}),
    ...(metadata.name !== undefined ? { name: metadata.name } : {}),
    ...(metadata.values !== undefined ? { values: metadata.values } : {}),
    ...(metadata.legacySources !== undefined ? { legacySources: metadata.legacySources } : {}),
  }
}
