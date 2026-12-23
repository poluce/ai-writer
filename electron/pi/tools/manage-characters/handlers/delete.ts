import {
  textResult,
  type ManageCharactersContext,
  type ManageCharactersResult,
} from '../context'
import { planDeleteEntry } from '../plans'
import { availableCharacterNames } from '../recovery'
import { commitManualRosterSnapshot, emitRosterRefresh, readRosterSnapshot } from '../roster'
import type { ManageCharactersParams } from '../schema'

export async function handleDelete(
  params: ManageCharactersParams,
  context: ManageCharactersContext,
): Promise<ManageCharactersResult> {
  const { text, isEn, rendererAction } = context
  const charName = (params.character_name || params.name || '').trim()
  if (!charName) {
    throw new Error(text(
      '删除角色必须指定 character_name。',
      'character_name is required for delete.',
    ))
  }

  const snapshot = readRosterSnapshot()
  const plan = planDeleteEntry(snapshot.entries, charName)
  if (!plan.ok) {
    throw new Error(text(
      `未找到角色「${plan.name}」，无法删除。当前可用角色：${availableCharacterNames(snapshot.entries, isEn)}。`,
      `Character "${plan.name}" not found. Available characters: ${availableCharacterNames(snapshot.entries, isEn)}.`,
    ))
  }

  commitManualRosterSnapshot(snapshot, plan.entries)
  await emitRosterRefresh(rendererAction)

  return textResult(
    text(`角色「${plan.deletedEntry.name}」已成功删除，所有关联关系已自动清理。`, `Character "${plan.deletedEntry.name}" deleted successfully.`),
    { deletedName: plan.deletedEntry.name },
  )
}
