import type { CharacterRosterSnapshot } from '../../../../src/shared/character-roster'
import type { LanguageText } from './context'

export function availableCharacterNames(
  entries: ReadonlyArray<{ name: string }>,
  isEn: boolean,
): string {
  const names = entries.map(entry => entry.name).filter(Boolean)
  if (names.length === 0) return isEn ? 'none' : '暂无角色'
  return names.join(isEn ? ', ' : '、')
}

export function describeRosterRecovery(
  snapshot: CharacterRosterSnapshot,
  text: LanguageText,
): string | null {
  if (snapshot.status === 'ready' || snapshot.status === 'empty') return null
  if (snapshot.status === 'legacy_repair_required') {
    return text(
      `角色名单状态：需要修复旧图谱。当前没有角色卡，只有旧图谱原文。\n\n${snapshot.legacyMarkdown ?? ''}`,
      `Roster status: legacy repair required. There are no character cards, only archived graph text.\n\n${snapshot.legacyMarkdown ?? ''}`,
    )
  }
  return text(
    '角色名单状态：不一致，当前不能直接改角色。',
    'Roster status: inconsistent, so character writes are blocked.',
  )
}
