import type { CharacterRole } from '../character-role'
import type { CharacterStance } from '../character-stance'
import type { CharacterRosterCharacterState } from '../character-roster'

export type CharacterStateData = CharacterRosterCharacterState

export interface CharacterData {
  name: string
  role: CharacterRole
  /** Missing on pre-stance cards; readers default antagonist to opposed and everyone else to aligned. */
  stance?: CharacterStance
  gender: string
  age: string
  appearance: string
  personality: string
  background: string
  abilities: string
  motivation: string
  relationships: string
  arc: string
  notes: string
  currentState?: CharacterStateData
}

export interface CharacterRenameData {
  originalName: string
  newName: string
}
