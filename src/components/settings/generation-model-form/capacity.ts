/**
 * 模型容量文本的解析、格式化与草稿校验。
 *
 * 表单高级设置与保存计划共用同一套 DSH 风格容量语法，避免渲染层与提交层
 * 各自解释输入。
 */

/** DSH 风格容量文本：数字 + 可选 K/M 后缀，空值表示使用默认。 */
const CAPACITY_PATTERN = /^(\d+(?:\.\d+)?)([km])?$/i
/** 与 DSH 一致使用十进制容量：1M = 1000K = 1,000,000。 */
const CAPACITY_SCALE = { k: 1_000, m: 1_000_000 } as const

export function parseCapacity(raw: string): number | undefined {
  const trimmed = raw.trim()
  if (trimmed.length === 0) return undefined
  const match = CAPACITY_PATTERN.exec(trimmed)
  if (match === null) return Number.NaN
  const suffix = match[2]?.toLowerCase() as 'k' | 'm' | undefined
  const scale = suffix ? CAPACITY_SCALE[suffix] : 1
  const scaled = Number(match[1]) * scale
  const rounded = Math.round(scaled)
  return Math.abs(scaled - rounded) < 1e-6 ? rounded : scaled
}

export function formatCapacity(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isInteger(value) || value <= 0) {
    return value === null || value === undefined ? '' : String(value)
  }
  if (value % CAPACITY_SCALE.m === 0) return `${String(value / CAPACITY_SCALE.m)}M`
  if (value % CAPACITY_SCALE.k === 0) return `${String(value / CAPACITY_SCALE.k)}K`
  return String(value)
}

export function capacityDraftInvalid(raw: string | undefined): boolean {
  if (raw === undefined || raw.trim() === '') return false
  const parsed = parseCapacity(raw)
  return parsed === undefined || Number.isNaN(parsed) || !Number.isInteger(parsed) || parsed <= 0
}
