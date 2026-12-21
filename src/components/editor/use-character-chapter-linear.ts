import { useEffect, useState } from 'react'

import { dbBlueprintGetAllWithSession } from '../../services/clients/blueprint-client'
import { dbDraftGetFullWithSession, dbDraftListAllWithSession } from '../../services/clients/draft-client'
import { useProjectStore } from '../../stores/project-store'
import {
  captureProjectSession,
  isProjectSessionCurrent,
  isProjectSessionPath,
} from '../project-session-gate'
import type { CharacterCard } from '../../stores/character-store'
import { normalizeCharacterStance } from '../../shared/character-stance'
import {
  buildCharacterChapterLinearModel,
  type CharacterChapterLinearModel,
  type LinearChapterSource,
} from './character-chapter-linear'

function linearPeople(characters: readonly CharacterCard[]) {
  return characters.map(card => ({
    name: card.name,
    role: card.role,
    stance: normalizeCharacterStance(card.stance, card.role),
  }))
}

const EMPTY_MODEL: CharacterChapterLinearModel = {
  lastWrittenChapter: 0,
  nodes: [],
  segments: [],
  unappeared: [],
}

export function useCharacterChapterLinear({
  projectKey,
  characters,
  enabled,
}: {
  projectKey: string
  characters: readonly CharacterCard[]
  enabled: boolean
}): CharacterChapterLinearModel {
  const currentProject = useProjectStore(state => state.currentProject)
  const [model, setModel] = useState<CharacterChapterLinearModel>(EMPTY_MODEL)
  const people = linearPeople(characters)
  const fallbackModel = buildCharacterChapterLinearModel(people, [])

  useEffect(() => {
    if (!enabled) return
    const session = captureProjectSession(currentProject)
    if (!session || !isProjectSessionPath(session, projectKey)) return

    let cancelled = false
    const rosterPeople = linearPeople(characters)
    void (async () => {
      try {
        const [blueprints, drafts] = await Promise.all([
          dbBlueprintGetAllWithSession(session, session.projectPath),
          dbDraftListAllWithSession(session, session.projectPath),
        ])
        if (cancelled || !isProjectSessionCurrent(session)) return

        const finalizedIds = new Map<number, number>()
        for (const draft of drafts) {
          if (draft.status === 'finalized') finalizedIds.set(draft.chapterNumber, draft.id)
        }

        const chapterNumbers = new Set<number>([
          ...blueprints.map(blueprint => blueprint.chapterNumber),
          ...finalizedIds.keys(),
        ])
        const sources: LinearChapterSource[] = []
        for (const chapterNumber of [...chapterNumbers].sort((left, right) => left - right)) {
          const blueprint = blueprints.find(item => item.chapterNumber === chapterNumber)
          const finalizedId = finalizedIds.get(chapterNumber)
          let finalizedContent: string | undefined
          if (finalizedId !== undefined) {
            const full = await dbDraftGetFullWithSession(session, finalizedId, session.projectPath)
            if (cancelled || !isProjectSessionCurrent(session)) return
            finalizedContent = full?.content
          }
          sources.push({
            chapterNumber,
            finalized: finalizedId !== undefined,
            blueprintCharacters: blueprint?.characters ?? [],
            finalizedContent,
          })
        }

        if (cancelled || !isProjectSessionCurrent(session)) return
        setModel(buildCharacterChapterLinearModel(rosterPeople, sources))
      } catch {
        if (!cancelled && isProjectSessionCurrent(session)) {
          setModel(buildCharacterChapterLinearModel(rosterPeople, []))
        }
      }
    })()

    return () => {
      cancelled = true
    }
  }, [characters, currentProject, enabled, projectKey])

  if (!enabled) return fallbackModel
  return model.nodes.length > 0 || model.unappeared.length > 0 ? model : fallbackModel
}
