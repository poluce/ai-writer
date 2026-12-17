import { createHash } from 'node:crypto'
import type {
  ImportRunEffectKind,
  ImportRunStage,
} from '../../src/shared/import-run'
import type { ImportRunRow } from './import-run-store'

export const SHA256 = /^[a-f0-9]{64}$/u

export const MAX_EFFECT_RECEIPT_PAYLOAD_BYTES = 16 * 1024 * 1024

export function parseJson<T>(source: string, fallback: T): T {
  try {
    return JSON.parse(source) as T
  } catch {
    return fallback
  }
}

export function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalize)
  if (!value || typeof value !== 'object') return value
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>)
      .filter(([, entry]) => entry !== undefined)
      .sort(([left], [right]) => left.localeCompare(right, 'en-US'))
      .map(([key, entry]) => [key, canonicalize(entry)]),
  )
}

export function canonicalPayload(payload: unknown): { json: string; hash: string } {
  if (!payload || typeof payload !== 'object') throw new Error('导入 effect receipt 载荷无效')
  const json = JSON.stringify(canonicalize(payload))
  if (Buffer.byteLength(json, 'utf8') > MAX_EFFECT_RECEIPT_PAYLOAD_BYTES) {
    throw new Error('导入 effect receipt 载荷超过安全上限')
  }
  return { json, hash: createHash('sha256').update(json, 'utf8').digest('hex') }
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function exactKeys(value: Record<string, unknown>, expected: readonly string[]): boolean {
  const actual = Object.keys(value).sort()
  const sortedExpected = [...expected].sort()
  return actual.length === sortedExpected.length
    && actual.every((key, index) => key === sortedExpected[index])
}

export function assertEffectPayloadSchema(kind: ImportRunEffectKind, payload: unknown): void {
  if (!isRecord(payload)) throw new Error()
  if (kind !== 'author-finalized-batch') throw new Error()
  if (
    !exactKeys(payload, ['operationId', 'runId', 'authorityFingerprint', 'manifestFingerprint'])
    || typeof payload.operationId !== 'string'
    || typeof payload.runId !== 'string'
    || !SHA256.test(String(payload.authorityFingerprint))
    || !SHA256.test(String(payload.manifestFingerprint))
  ) throw new Error()
}

export function assertEffectPayloadBinding(
  kind: ImportRunEffectKind,
  batchId: string,
): void {
  if (kind !== 'author-finalized-batch') throw new Error()
  if (batchId !== 'done') throw new Error()
}

export function assertAuthorEffectRunBinding(
  run: ImportRunRow,
  kind: ImportRunEffectKind,
  payload: unknown,
  allowCommittedLaterStage = false,
): void {
  if (kind !== 'author-finalized-batch') throw new Error('导入 effect receipt 类型不受支持')
  const stageMatches = run.stage === 'author-commit'
    || (allowCommittedLaterStage && [
      'author-publish', 'author-postprocess', 'refresh', 'completed',
    ].includes(run.stage))
  if (
    run.purpose !== 'author-manuscript'
    || !stageMatches
    || !isRecord(payload)
    || payload.runId !== run.id
    || payload.operationId !== `author-import:${run.id}`
    || payload.authorityFingerprint !== run.authority_fingerprint
    || payload.manifestFingerprint !== run.manifest_fingerprint
  ) throw new Error('作者原稿提交 receipt 未绑定冻结导入运行')
}

export function assertCommittedEffectSchema(kind: ImportRunEffectKind, payload: unknown, effectReceipt: unknown): void {
  if (!isRecord(payload) || !isRecord(effectReceipt)) throw new Error()
  if (kind !== 'author-finalized-batch') throw new Error()
  if (
    effectReceipt.operationId !== payload.operationId
    || typeof effectReceipt.payloadHash !== 'string'
    || !Array.isArray(effectReceipt.chapterNumbers)
    || !Array.isArray(effectReceipt.drafts)
    || effectReceipt.chapterNumbers.length !== effectReceipt.drafts.length
  ) throw new Error()
}

export function validateEffectStage(kind: ImportRunEffectKind, stage: ImportRunStage): void {
  if (kind !== 'author-finalized-batch' || stage !== 'author-commit') {
    throw new Error('导入 effect receipt 类型与阶段不匹配')
  }
}
