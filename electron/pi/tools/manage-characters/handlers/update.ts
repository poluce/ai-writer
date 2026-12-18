import {
  textResult,
  type ManageCharactersContext,
  type ManageCharactersResult,
} from '../context'
import { planUpdateEntry } from '../plans'
import { commitManualRosterSnapshot, emitRosterRefresh, readRosterSnapshot } from '../roster'
import type { ManageCharactersParams } from '../schema'

export async function handleUpdate(
  params: ManageCharactersParams,
  context: ManageCharactersContext,
): Promise<ManageCharactersResult> {
  const { text, rendererAction } = context
  const charName = (params.character_name || params.name || '').trim()
  if (!charName) {
    throw new Error(text('更新角色必须提供 character_name 指定目标角色', 'character_name is required for update'))
  }

  const snapshot = readRosterSnapshot()
  const plan = planUpdateEntry(snapshot.entries, params, charName)
  if (!plan.ok) {
    throw new Error(text(`未找到角色「${plan.name}」`, `Character "${plan.name}" not found`))
  }

  commitManualRosterSnapshot(snapshot, plan.entries)
  await emitRosterRefresh(rendererAction)

  return textResult(
    text(`角色「${plan.previousEntry.name}」已成功更新。`, `Character "${plan.previousEntry.name}" updated successfully.`),
    { name: plan.previousEntry.name },
  )
}
