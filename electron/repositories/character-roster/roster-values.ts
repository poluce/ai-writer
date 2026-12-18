/**
 * Shared scalar coercion and deterministic text ordering for the character
 * roster repository. These helpers stay pure so normalization, merge and
 * projection concerns can be tested without Electron or SQLite.
 */

export function isObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

export function requiredText(value: unknown, label: string): string {
  if (typeof value !== 'string') throw new Error(`${label}必须是文本`)
  return value.trim()
}

/** Only fields whose domain explicitly permits numeric scalar expression use this normalizer. */
export function requiredTextOrFiniteNumber(value: unknown, label: string): string {
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  return requiredText(value, label)
}

export function compareRosterText(left: string, right: string): number {
  if (left < right) return -1
  if (left > right) return 1
  return 0
}

export function hasManualValue(value: unknown): boolean {
  if (typeof value === 'string') return value.trim().length > 0
  if (typeof value === 'number') return Number.isFinite(value) && value !== 0
  return Boolean(value)
}
