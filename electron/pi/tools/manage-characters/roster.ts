import { randomUUID } from 'node:crypto'

import { CharacterRosterRepository } from '../../../repositories/character-roster-repository'
import {
  CHARACTER_ROSTER_SCHEMA_VERSION,
  type CharacterRosterEntry,
  type CharacterRosterRename,
  type CharacterRosterSnapshot,
} from '../../../../src/shared/character-roster'
import type { RendererActionSink } from '../../renderer-action'

/**
 * Thin adapter around the roster repository seam.
 *
 * The repository still owns validation, idempotency, transactions, projection
 * and read-back verification. The tool only supplies the manual-edit candidate
 * with the snapshot revision it was planned against.
 */
export function readRosterSnapshot(): CharacterRosterSnapshot {
  return CharacterRosterRepository.read()
}

export function commitManualRosterSnapshot(
  snapshot: CharacterRosterSnapshot,
  entries: CharacterRosterEntry[],
  renames?: CharacterRosterRename[],
): void {
  CharacterRosterRepository.commit({
    operationId: randomUUID(),
    expectedRevision: snapshot.revision,
    schemaVersion: CHARACTER_ROSTER_SCHEMA_VERSION,
    intent: 'manual_edit',
    entries,
    ...(renames ? { renames } : {}),
  })
}

/** Notify the renderer that roster-derived views must refresh. */
export async function emitRosterRefresh(rendererAction: RendererActionSink): Promise<void> {
  await rendererAction({ type: 'refresh_character_roster' })
}
