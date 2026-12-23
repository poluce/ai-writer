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

export function commitRosterRepair(snapshot: CharacterRosterSnapshot): CharacterRosterSnapshot {
  return CharacterRosterRepository.commit({
    operationId: randomUUID(),
    expectedRevision: snapshot.revision,
    schemaVersion: CHARACTER_ROSTER_SCHEMA_VERSION,
    intent: snapshot.migrationState === 'legacy_cards_preserved' ? 'legacy_cards_adoption' : 'roster_repair',
    entries: snapshot.entries,
    ...(snapshot.migrationState === 'legacy_cards_preserved'
      ? { expectedLegacyMarkdown: snapshot.legacyMarkdown ?? '' }
      : {}),
  }).snapshot
}

export function commitLegacyRosterRepair(
  snapshot: CharacterRosterSnapshot,
  entries: CharacterRosterEntry[],
): CharacterRosterSnapshot {
  return CharacterRosterRepository.commit({
    operationId: randomUUID(),
    expectedRevision: snapshot.revision,
    schemaVersion: CHARACTER_ROSTER_SCHEMA_VERSION,
    intent: 'legacy_repair',
    entries,
    expectedLegacyMarkdown: snapshot.legacyMarkdown ?? '',
  }).snapshot
}

/** Notify the renderer that roster-derived views must refresh. */
export async function emitRosterRefresh(rendererAction: RendererActionSink): Promise<void> {
  await rendererAction({ type: 'refresh_character_roster' })
}
