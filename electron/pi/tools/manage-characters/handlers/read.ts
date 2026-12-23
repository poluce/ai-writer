import { SummaryRepository } from '../../../../repositories/summary-repository'
import {
  textResult,
  type ManageCharactersContext,
  type ManageCharactersResult,
} from '../context'
import { formatRosterListing, formatSingleCharacter } from '../format'
import { filterRosterEntries, findReadTarget } from '../input'
import { describeRosterRecovery } from '../recovery'
import { readRosterSnapshot } from '../roster'
import type { ManageCharactersParams } from '../schema'

export function handleRead(
  params: ManageCharactersParams,
  context: ManageCharactersContext,
): ManageCharactersResult {
  const { text, isEn } = context
  const snapshot = readRosterSnapshot()
  const recovery = describeRosterRecovery(snapshot, text)
  const entries = filterRosterEntries(snapshot.entries, {
    role: params.role,
    stance: params.stance,
    keyword: params.keyword,
  })

  const targetCharName = (params.character_name || params.name || '').trim()
  if (targetCharName) {
    const match = findReadTarget(entries, targetCharName)
    if (!match) {
      throw new Error(text(
        `未找到匹配的角色「${targetCharName}」。当前可用角色：${snapshot.entries.map(e => e.name).join('、') || '暂无角色'}`,
        `Character "${targetCharName}" not found. Available characters: ${snapshot.entries.map(e => e.name).join(', ') || 'none'}`,
      ))
    }

    const histChapter = params.chapter_number
    let stateNote = ''
    if (histChapter !== undefined) {
      const histSnapshot = SummaryRepository.readCharacterStateSnapshotAt(histChapter, match.name)
      if (histSnapshot) {
        stateNote = text(
          `\n\n### 第 ${histChapter} 章历史状态快照：\n第 ${histSnapshot.chapterNumber} 章快照片段：\n${histSnapshot.characterStates}`,
          `\n\n### Historical State at Ch. ${histChapter}:\n第 ${histSnapshot.chapterNumber} 章快照片段：\n${histSnapshot.characterStates}`,
        )
      } else if (match.currentState) {
        stateNote = text(
          `\n\n（注：未找到第 ${histChapter} 章专属快照，以下为该角色在第 ${match.currentState.updatedAtChapter} 章的记录状态）`,
          `\n\n(Note: No exclusive snapshot for Ch. ${histChapter}; showing state updated at Ch. ${match.currentState.updatedAtChapter})`,
        )
      }
    }

    return textResult(
      [recovery, formatSingleCharacter(match, params.scope || 'all', isEn) + stateNote].filter(Boolean).join('\n\n'),
      { total: 1, name: match.name, role: match.role, status: snapshot.status },
    )
  }

  const limit = params.limit || 50
  const visible = entries.slice(0, limit)

  if (visible.length === 0) {
    return textResult(
      [recovery, text('当前项目中暂无符合条件的角色。', 'No characters found in current project.')].filter(Boolean).join('\n\n'),
      { total: 0, status: snapshot.status },
    )
  }

  return textResult(
    [recovery, formatRosterListing(entries, visible, text, isEn)].filter(Boolean).join('\n\n'),
    { total: entries.length, returned: visible.length, status: snapshot.status },
  )
}
