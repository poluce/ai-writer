import type { DurableConversationValues } from '../durable-conversation-store'
import {
  legacyEntriesToDurablePlans,
  legacyModelHintFromConfig,
  type DurableMessagePlan,
} from '../durable-entry-mapping'
import {
  AGENT_LANE_NAME,
  PiSession,
  VELA_SESSION_CONFIG,
  laneConfig,
  type PiSessionEntry,
} from '../agent-session-store'
import {
  resolveConversationConfig,
  type ConversationConfigDependencies,
} from './conversation-config'
import type { RecordCreationMetadata } from './conversation-record'
import type { LegacyFileCandidate } from './legacy-session-sources'
import { finiteNumber, isRecord } from './value-guards'

/** 只读读取一个旧会话文件得到的原始快照（条目、名称、配置值、时间与 cwd）。 */
export interface LegacySessionData {
  readonly entries: readonly PiSessionEntry[]
  readonly name?: string
  readonly velaValue?: unknown
  readonly laneValue?: unknown
  readonly createdAt: number
  readonly modifiedAt: number
  readonly cwd: string
}

export interface LegacyMigrationInput {
  readonly plans: DurableMessagePlan[]
  readonly metadata: RecordCreationMetadata
}

/**
 * 只读打开首选旧会话文件（按旧 PiSession v4 / vela-v1 形状），取出要迁移的 lane 条目、
 * 名称、vela 会话配置、旧 lane 配置以及时间/cwd 元数据；结束总是关闭旧文件且绝不改写它。
 */
export async function readLegacySessionData(
  preferred: LegacyFileCandidate,
  fallbackCwd: string,
): Promise<LegacySessionData> {
  const legacy = await PiSession.openFile(preferred.filePath, { fallbackCwd })
  try {
    const branch = await legacy.branch(AGENT_LANE_NAME)
    const entries = (await branch?.findEntries({ order: 'oldestFirst' })) ?? []
    const legacyName = await legacy.getName()
    const velaValue = (await legacy.getValue<unknown>(VELA_SESSION_CONFIG))?.value
    const laneValue = (await legacy.getValue<unknown>(laneConfig(AGENT_LANE_NAME)))?.value
    const legacyCreatedAt = finiteNumber(legacy.metadata.createdAt) ?? preferred.header.createdAt
    const legacyModifiedAt = Math.max(
      finiteNumber(legacy.metadata.modifiedAt) ?? 0,
      preferred.header.modifiedAt ?? 0,
      legacyCreatedAt,
    )
    const legacyCwd = legacy.metadata.cwd ?? fallbackCwd
    return {
      entries,
      ...(legacyName !== undefined ? { name: legacyName } : {}),
      velaValue,
      laneValue,
      createdAt: legacyCreatedAt,
      modifiedAt: legacyModifiedAt,
      cwd: legacyCwd,
    }
  } finally {
    await legacy.close().catch(() => undefined)
  }
}

/**
 * 把旧会话快照规范化成 durable 迁移输入（纯函数，不读写磁盘）：
 * - 条目按旧 store 口径（seq 优先、其次时间戳）排序、补全 assistant 元数据，生成 durable 条目计划；
 * - 配置快照优先 vela/session-config，并回退旧 pi.lane.config 解析/映射 modelId，最终把归一化
 *   结果写回 vela/session-config（同时保留原 vela 字段）；
 * - 元数据带上旧名称（非空时）与所有旧来源文件路径，供删除时清理与幂等判断。
 */
export function buildLegacyMigrationInput(
  session: LegacySessionData,
  legacySources: readonly string[],
  configDeps?: ConversationConfigDependencies,
): LegacyMigrationInput {
  const modelHint = legacyModelHintFromConfig(session.velaValue, session.laneValue)
  const plans = legacyEntriesToDurablePlans(session.entries, {
    fallbackTimestamp: session.createdAt,
    modelHint,
  })

  const rawValues: DurableConversationValues = {}
  if (isRecord(session.velaValue)) rawValues.vela = { 'session-config': session.velaValue }
  if (isRecord(session.laneValue)) rawValues['pi.lane.config'] = { [AGENT_LANE_NAME]: session.laneValue }
  const resolved = resolveConversationConfig(rawValues, configDeps)
  const sessionConfig: Record<string, unknown> = isRecord(session.velaValue) ? { ...session.velaValue } : {}
  if (resolved.modelId) sessionConfig.modelId = resolved.modelId
  if (resolved.thinkingLevel) sessionConfig.thinkingLevel = resolved.thinkingLevel
  if (resolved.assistantType) sessionConfig.assistantType = resolved.assistantType
  const values: DurableConversationValues | undefined = Object.keys(sessionConfig).length > 0
    ? { vela: { 'session-config': sessionConfig } }
    : undefined

  const metadata: RecordCreationMetadata = {
    createdAt: session.createdAt,
    modifiedAt: session.modifiedAt,
    cwd: session.cwd,
    ...(typeof session.name === 'string' && session.name.length > 0 ? { name: session.name } : {}),
    ...(values !== undefined ? { values } : {}),
    legacySources: [...legacySources],
  }
  return { plans, metadata }
}
