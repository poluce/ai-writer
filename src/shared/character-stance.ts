import type { CharacterRole } from './character-role'

export const CHARACTER_STANCES = [
  'aligned',
  'opposed',
] as const

export type CharacterStance = typeof CHARACTER_STANCES[number]

export interface CharacterStanceLabels {
  zhCN: string
  enUS: string
}

export const CHARACTER_STANCE_LABELS: Readonly<Record<CharacterStance, CharacterStanceLabels>> = {
  aligned: { zhCN: '同侧', enUS: 'Same side' },
  opposed: { zhCN: '对立', enUS: 'Opposed' },
}

const CHARACTER_STANCE_ALIASES: Readonly<Record<string, CharacterStance>> = {
  aligned: 'aligned',
  ally: 'aligned',
  同侧: 'aligned',
  同一侧: 'aligned',
  opposed: 'opposed',
  opposing: 'opposed',
  对立: 'opposed',
  对立面: 'opposed',
}

/** Default stance keeps old cards readable: only the former antagonist role starts opposed. */
export function defaultCharacterStance(role: CharacterRole): CharacterStance {
  return role === 'antagonist' ? 'opposed' : 'aligned'
}

/**
 * Normalize persisted or external stance values.
 * Protagonists stay on their own side; the opposed role stays opposed.
 */
export function normalizeCharacterStance(value: unknown, role: CharacterRole): CharacterStance {
  if (role === 'protagonist') return 'aligned'
  if (role === 'antagonist') return 'opposed'
  return parseCharacterStance(value) ?? defaultCharacterStance(role)
}

export function isCharacterStance(value: unknown): value is CharacterStance {
  return value === 'aligned' || value === 'opposed'
}

export function parseCharacterStance(value: unknown): CharacterStance | null {
  if (typeof value !== 'string') return null
  const candidate = value.trim()
  if (!candidate) return null
  return CHARACTER_STANCE_ALIASES[candidate]
    ?? CHARACTER_STANCE_ALIASES[candidate.toLowerCase()]
    ?? null
}

export function getCharacterStanceLabels(value: unknown, role: CharacterRole): CharacterStanceLabels {
  return CHARACTER_STANCE_LABELS[normalizeCharacterStance(value, role)]
}

export function isOpposedToProtagonist(role: CharacterRole, stance: unknown): boolean {
  return normalizeCharacterStance(stance, role) === 'opposed'
}
