import {
  textResult,
  type ManageCharactersContext,
  type ManageCharactersResult,
} from '../context'
import { planRename, validateRenameInput } from '../plans'
import { commitManualRosterSnapshot, emitRosterRefresh, readRosterSnapshot } from '../roster'
import type { ManageCharactersParams } from '../schema'

export async function handleRename(
  params: ManageCharactersParams,
  context: ManageCharactersContext,
): Promise<ManageCharactersResult> {
  const { text, rendererAction } = context
  const originalName = (params.original_name || params.character_name || '').trim()
  const newName = (params.new_name || params.name || '').trim()

  const inputError = validateRenameInput(originalName, newName)
  if (inputError) {
    if (inputError.reason === 'missing_names') {
      throw new Error(text('改名必须同时指定原角色名 original_name 与新角色名 new_name', 'Both original_name and new_name are required for rename'))
    }
    throw new Error(text('原名与新名相同，无需改名', 'The new name is identical to the original name'))
  }

  const snapshot = readRosterSnapshot()
  const plan = planRename(snapshot.entries, originalName, newName)
  if (!plan.ok) {
    if (plan.reason === 'not_found') {
      throw new Error(text(`角色「${plan.originalName}」不存在，无法改名`, `Character "${plan.originalName}" does not exist`))
    }
    throw new Error(text(`新角色名「${plan.newName}」已被占用`, `Character name "${plan.newName}" is already taken`))
  }

  commitManualRosterSnapshot(snapshot, plan.entries, [{ originalName: plan.targetEntry.name, newName }])
  await emitRosterRefresh(rendererAction)
  await rendererAction({ type: 'refresh_blueprint' })

  return textResult(
    text(
      `角色已成功更名：「${plan.targetEntry.name}」→「${newName}」。\n全书人际关系网及章节蓝图出场名单已完成级联同步。`,
      `Character renamed: "${plan.targetEntry.name}" → "${newName}". All relationships and chapter blueprints updated.`,
    ),
    { originalName: plan.targetEntry.name, newName },
  )
}
