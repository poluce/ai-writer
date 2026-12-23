import {
  textResult,
  type ManageCharactersContext,
  type ManageCharactersResult,
} from '../context'
import { formatRole } from '../format'
import { isNonEmptyBatchList, planBatchCreate, planCreateEntry } from '../plans'
import { availableCharacterNames } from '../recovery'
import { commitManualRosterSnapshot, emitRosterRefresh, readRosterSnapshot } from '../roster'
import type { ManageCharactersParams } from '../schema'

export async function handleCreate(
  params: ManageCharactersParams,
  context: ManageCharactersContext,
): Promise<ManageCharactersResult> {
  const { text, isEn, rendererAction } = context
  const name = (params.name || params.character_name || '').trim()
  if (!name) {
    throw new Error(text(
      '创建角色必须提供角色名 name。',
      'Character name is required for create.',
    ))
  }

  const snapshot = readRosterSnapshot()
  const plan = planCreateEntry(snapshot.entries, params, name)
  if (!plan.ok) {
    if (plan.reason === 'already_exists') {
      throw new Error(text(`角色「${plan.name}」已存在，如需修改请使用 action: "update"`, `Character "${plan.name}" already exists`))
    }
    throw new Error(text(
      `关系目标角色「${plan.target}」不存在。当前可用角色：${availableCharacterNames(snapshot.entries, isEn)}。`,
      `Relationship target "${plan.target}" does not exist. Available characters: ${availableCharacterNames(snapshot.entries, isEn)}.`,
    ))
  }

  commitManualRosterSnapshot(snapshot, [...snapshot.entries, plan.entry])
  await emitRosterRefresh(rendererAction)

  return textResult(
    text(
      `已成功创建角色「${plan.entry.name}」[${formatRole(plan.entry.role, isEn)}]。\n档案与初始状态已同步写入底层数据库并投影到故事架构。`,
      `Character "${plan.entry.name}" created successfully.`,
    ),
    { name: plan.entry.name, role: plan.entry.role },
  )
}

export async function handleBatchCreate(
  params: ManageCharactersParams,
  context: ManageCharactersContext,
): Promise<ManageCharactersResult> {
  const { text, isEn, rendererAction } = context
  const batchList = params.characters
  if (!isNonEmptyBatchList(batchList)) {
    throw new Error(text(
      'batch_create 必须提供非空的 characters 角色列表。',
      'characters array is required for batch_create.',
    ))
  }

  const snapshot = readRosterSnapshot()
  const plan = planBatchCreate(snapshot.entries, batchList)
  if (!plan.ok) {
    if (plan.reason === 'empty_name') {
      throw new Error(text(
        '批量创建中存在角色名为空的条目',
        'Character name cannot be empty in batch_create',
      ))
    }
    if (plan.reason === 'duplicate_name') {
      throw new Error(text(
        `角色名「${plan.name}」重复或已存在。`,
        `Character name "${plan.name}" already exists or is duplicated in batch.`,
      ))
    }
    throw new Error(text(
      `角色「${plan.entryName}」的关系目标「${plan.target}」既不存在于已有名单，也不在本次批量列表中`,
      `Relationship target "${plan.target}" for "${plan.entryName}" was not found in the current roster or this batch.`,
    ))
  }

  commitManualRosterSnapshot(snapshot, [...snapshot.entries, ...plan.entries])
  await emitRosterRefresh(rendererAction)

  return textResult(
    text(
      `已成功批量创建 ${plan.entries.length} 个角色：\n${plan.entries.map(entry => `- **${entry.name}** [${formatRole(entry.role, isEn)}]`).join('\n')}`,
      `Successfully created ${plan.entries.length} characters in batch:\n${plan.entries.map(entry => `- **${entry.name}** [${formatRole(entry.role, isEn)}]`).join('\n')}`,
    ),
    { createdCount: plan.entries.length, names: plan.entries.map((entry) => entry.name) },
  )
}
