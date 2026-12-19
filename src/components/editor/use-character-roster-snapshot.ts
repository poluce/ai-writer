import { useCallback, useEffect, useRef, useState } from 'react'

import { useProjectStore } from '../../stores/project-store'
import {
  captureProjectSession,
  isProjectSessionCurrent,
  isProjectSessionPath,
} from '../project-session-gate'
import type { CharacterRosterSnapshot } from '../../shared/character-roster'
import { dbCharacterRosterReadWithSession } from '../../services/clients/character-client'

interface RosterSnapshotState {
  snapshot: CharacterRosterSnapshot | null
  sessionKey: string
}

const EMPTY_STATE: RosterSnapshotState = { snapshot: null, sessionKey: '' }

function projectSessionKey(projectId: string | undefined, projectPath: string | undefined): string {
  return projectId && projectPath ? `${projectId}\u0000${projectPath}` : ''
}

/**
 * Reads the current project's character roster for read-only projection in
 * the story-architecture editors. The store/projection is authoritative; this
 * hook only handles request ordering and project-session changes.
 */
export function useCharacterRosterSnapshot({
  projectKey,
  enabled = true,
}: {
  projectKey: string
  enabled?: boolean
}) {
  const projectId = useProjectStore(state => state.currentProject?.id)
  const projectPath = useProjectStore(state => state.currentProject?.path)
  const sessionKey = projectSessionKey(projectId, projectPath)
  const [state, setState] = useState<RosterSnapshotState>(EMPTY_STATE)
  const requestSequence = useRef(0)

  const refresh = useCallback(async (): Promise<CharacterRosterSnapshot | null> => {
    const session = captureProjectSession(useProjectStore.getState().currentProject)
    const request = ++requestSequence.current
    if (
      !enabled
      || !session
      || projectSessionKey(session.projectId, session.projectPath) !== sessionKey
      || !isProjectSessionPath(session, projectKey)
      || !isProjectSessionCurrent(session)
    ) {
      setState(current => (current.sessionKey === sessionKey && current.snapshot === null ? current : EMPTY_STATE))
      return null
    }
    try {
      const snapshot = await dbCharacterRosterReadWithSession(session, session.projectPath)
      if (request !== requestSequence.current || !isProjectSessionCurrent(session)) return null
      setState({ snapshot, sessionKey })
      return snapshot
    } catch {
      if (request === requestSequence.current && isProjectSessionCurrent(session)) {
        setState({ snapshot: null, sessionKey })
      }
      return null
    }
  }, [enabled, projectKey, sessionKey])

  useEffect(() => {
    const timer = setTimeout(() => { void refresh() }, 0)
    return () => {
      clearTimeout(timer)
      requestSequence.current += 1
    }
  }, [refresh])

  return {
    snapshot: state.sessionKey === sessionKey ? state.snapshot : null,
    refresh,
  }
}
