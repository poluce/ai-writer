import { BlueprintRepository } from '../../../../repositories/blueprint-repository'
import {
  textResult,
  type ManageCharactersContext,
  type ManageCharactersResult,
} from '../context'
import { formatAppearanceTimeline, formatChapterCast } from '../format'
import { namesEqual } from '../input'
import { readRosterSnapshot } from '../roster'
import type { ManageCharactersParams } from '../schema'

export function handleTrackAppearances(
  params: ManageCharactersParams,
  context: ManageCharactersContext,
): ManageCharactersResult {
  const { text, isEn } = context
  const charName = (params.character_name || params.name || '').trim()
  const targetChapter = params.chapter_number
  const allBlueprints = BlueprintRepository.getAll()

  if (charName) {
    const matchingChapters = allBlueprints
      .filter((blueprint) => Array.isArray(blueprint.characters)
        && blueprint.characters.some((name) => namesEqual(name, charName)))
      .map((blueprint) => blueprint.chapterNumber)
      .sort((left, right) => left - right)

    if (matchingChapters.length === 0) {
      return textResult(
        text(
          `角色「${charName}」在当前已规划的章节蓝图中尚未有出场记录。`,
          `Character "${charName}" has no appearance records in current chapter blueprints.`,
        ),
        { characterName: charName, totalAppearances: 0, chapters: [] },
      )
    }

    const latestChap = matchingChapters[matchingChapters.length - 1]
    const maxPlanned = allBlueprints.length > 0
      ? Math.max(...allBlueprints.map((blueprint) => blueprint.chapterNumber))
      : latestChap
    const dormantGap = maxPlanned - latestChap

    return textResult(
      formatAppearanceTimeline({ characterName: charName, chapters: matchingChapters, dormantGap }, text),
      {
        characterName: charName,
        totalAppearances: matchingChapters.length,
        chapters: matchingChapters,
        latestChapter: latestChap,
      },
    )
  }

  if (targetChapter !== undefined) {
    const blueprint = BlueprintRepository.getByChapter(targetChapter)
    if (!blueprint) {
      return textResult(
        text(`第 ${targetChapter} 章蓝图尚未创建。`, `Chapter ${targetChapter} blueprint has not been created yet.`),
        { chapterNumber: targetChapter, characters: [] },
      )
    }

    const roster = readRosterSnapshot()
    const charNames = Array.isArray(blueprint.characters) ? blueprint.characters : []

    if (charNames.length === 0) {
      return textResult(
        text(`第 ${targetChapter} 章蓝图目前未安排任何特定角色出场。`, `Chapter ${targetChapter} blueprint currently has no characters assigned.`),
        { chapterNumber: targetChapter, characters: [] },
      )
    }

    return textResult(
      formatChapterCast({
        chapterNumber: targetChapter,
        characterNames: charNames,
        rosterEntries: roster.entries,
      }, text, isEn),
      { chapterNumber: targetChapter, characterNames: charNames },
    )
  }

  throw new Error(text(
    '执行出场追踪时，必须提供 character_name（查个人轨迹）或 chapter_number（查单章阵容）。',
    'Either character_name or chapter_number is required for track_appearances.',
  ))
}
