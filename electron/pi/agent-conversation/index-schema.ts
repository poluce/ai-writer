import {
  DURABLE_INDEX_VERSION,
  resolveDurableStorageDir,
  type DurableConversationRecord,
  type DurableConversationValues,
} from '../durable-conversation-store'
import { finiteNumber, isRecord } from './value-guards'

/** 侧车索引文件（`<durableRoot>/index.json`）的磁盘形状。 */
export interface DurableConversationIndexFile {
  version: typeof DURABLE_INDEX_VERSION
  conversations: Record<string, DurableConversationRecord>
}

export interface FormattedConversationIndex {
  /** 将要写入 `index.json` 的完整文件对象。 */
  file: DurableConversationIndexFile
  /** 原子写入用的稳定文本（2 空格缩进 + 末尾换行）。 */
  text: string
  /** 写盘成功后应保留在内存里的规范化记录快照（按 id 升序）。 */
  saved: Map<string, DurableConversationRecord>
}

function parseIndexValues(value: unknown): DurableConversationValues | undefined {
  if (!isRecord(value)) return undefined
  const namespaces: Array<[string, Record<string, unknown>]> = []
  for (const [namespace, rawBucket] of Object.entries(value)) {
    if (!isRecord(rawBucket)) continue
    const bucket: Record<string, unknown> = {}
    for (const [key, bucketValue] of Object.entries(rawBucket)) {
      Object.defineProperty(bucket, key, {
        value: bucketValue,
        enumerable: true,
        configurable: true,
        writable: true,
      })
    }
    namespaces.push([namespace, bucket])
  }
  return namespaces.length > 0 ? (Object.fromEntries(namespaces) as DurableConversationValues) : undefined
}

/**
 * 校验并规范化单条索引记录；缺 id/storageDir/createdAt，或 storageDir 逃逸 durable 根时返回 undefined。
 * 未知/损坏的附加字段不进入记录，missing modifiedAt 回退 createdAt。
 */
export function parseConversationIndexRecord(value: unknown, durableRoot: string): DurableConversationRecord | undefined {
  if (!isRecord(value)) return undefined
  const id = typeof value.id === 'string' && value.id ? value.id : undefined
  const storageDir = typeof value.storageDir === 'string' && value.storageDir ? value.storageDir : undefined
  if (!id || !storageDir) return undefined
  if (!resolveDurableStorageDir(durableRoot, storageDir)) return undefined
  const createdAt = finiteNumber(value.createdAt)
  if (createdAt === undefined) return undefined
  const modifiedAt = Math.max(createdAt, finiteNumber(value.modifiedAt) ?? createdAt)
  const record: DurableConversationRecord = { id, storageDir, createdAt, modifiedAt }
  if (typeof value.cwd === 'string' && value.cwd) record.cwd = value.cwd
  if (typeof value.name === 'string') record.name = value.name
  const values = parseIndexValues(value.values)
  if (values) record.values = values
  if (Array.isArray(value.legacySources)) {
    const sources = value.legacySources.filter((source): source is string => typeof source === 'string' && source.length > 0)
    if (sources.length > 0) record.legacySources = sources
  }
  return record
}

/**
 * 解析侧车索引文本为记录 Map。版本不受支持或 conversations 形状非法时抛出固定错误；
 * 单条损坏记录被跳过，不影响同一索引里的其它会话。
 */
export function parseConversationIndex(raw: unknown, durableRoot: string): Map<string, DurableConversationRecord> {
  if (!isRecord(raw) || raw.version !== DURABLE_INDEX_VERSION) {
    throw new Error('Unsupported durable conversation index version')
  }
  const conversations = raw.conversations
  const list: unknown[] = Array.isArray(conversations)
    ? conversations
    : isRecord(conversations)
      ? Object.values(conversations)
      : []
  if (!Array.isArray(conversations) && !isRecord(conversations)) {
    throw new Error('Invalid durable conversation index')
  }
  const records = new Map<string, DurableConversationRecord>()
  for (const item of list) {
    const record = parseConversationIndexRecord(item, durableRoot)
    if (record) records.set(record.id, record)
  }
  return records
}

/** 只输出索引规范里的字段，并保持字段顺序稳定。 */
export function serializeConversationIndexRecord(record: DurableConversationRecord): DurableConversationRecord {
  return {
    id: record.id,
    storageDir: record.storageDir,
    createdAt: record.createdAt,
    modifiedAt: record.modifiedAt,
    ...(record.cwd !== undefined ? { cwd: record.cwd } : {}),
    ...(record.name !== undefined ? { name: record.name } : {}),
    ...(record.values !== undefined && Object.keys(record.values).length > 0 ? { values: record.values } : {}),
    ...(record.legacySources !== undefined && record.legacySources.length > 0 ? { legacySources: record.legacySources } : {}),
  }
}

/**
 * 为原子写盘构造稳定顺序与文本：记录按 id 升序、仅保留规范字段、`conversations` 用 id 键对象；
 * `saved` 是序列化后的快照，供写盘成功后替换内存缓存。
 */
export function formatConversationIndexFile(records: Iterable<DurableConversationRecord>): FormattedConversationIndex {
  const ordered = [...records]
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .map(serializeConversationIndexRecord)
  const file: DurableConversationIndexFile = {
    version: DURABLE_INDEX_VERSION,
    conversations: Object.fromEntries(ordered.map(record => [record.id, record])),
  }
  const text = `${JSON.stringify(file, null, 2)}\n`
  const saved = new Map<string, DurableConversationRecord>()
  for (const record of ordered) saved.set(record.id, record)
  return { file, text, saved }
}
