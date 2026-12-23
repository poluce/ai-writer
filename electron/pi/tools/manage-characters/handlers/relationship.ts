import {
  textResult,
  type ManageCharactersContext,
  type ManageCharactersResult,
} from '../context'
import { planRelationshipUpdate, validateRelationshipInput } from '../plans'
import { availableCharacterNames } from '../recovery'
import { commitManualRosterSnapshot, emitRosterRefresh, readRosterSnapshot } from '../roster'
import type { ManageCharactersParams } from '../schema'

export async function handleUpdateRelationship(
  params: ManageCharactersParams,
  context: ManageCharactersContext,
): Promise<ManageCharactersResult> {
  const { text, isEn, rendererAction } = context
  const sourceName = (params.source_name || params.character_name || '').trim()
  const targetName = (params.target_name || '').trim()
  const relationText = (params.relation || '').trim()
  const operation = params.relationship_operation || 'add'

  const inputError = validateRelationshipInput(sourceName, targetName)
  if (inputError) {
    if (inputError.reason === 'missing_names') {
      throw new Error(text(
        '维护人际关系必须同时提供 source_name 与 target_name。',
        'Both source_name and target_name are required.',
      ))
    }
    throw new Error(text(
      '不能为角色建立自相关系',
      'A character cannot have a relationship with themselves',
    ))
  }

  const snapshot = readRosterSnapshot()
  const plan = planRelationshipUpdate(snapshot.entries, {
    sourceName,
    targetName,
    relation: relationText,
    operation,
  })
  if (!plan.ok) {
    if (plan.reason === 'source_not_found') {
      throw new Error(text(
        `源角色「${plan.sourceName}」不存在。当前可用角色：${availableCharacterNames(snapshot.entries, isEn)}。`,
        `Source character "${plan.sourceName}" does not exist. Available characters: ${availableCharacterNames(snapshot.entries, isEn)}.`,
      ))
    }
    if (plan.reason === 'target_not_found') {
      throw new Error(text(
        `目标角色「${plan.targetName}」不存在。当前可用角色：${availableCharacterNames(snapshot.entries, isEn)}。`,
        `Target character "${plan.targetName}" does not exist. Available characters: ${availableCharacterNames(snapshot.entries, isEn)}.`,
      ))
    }
    throw new Error(text(
      '添加或修改关系时必须提供 relation 参数描述具体关系。',
      'relation description is required for adding or updating a relationship.',
    ))
  }

  commitManualRosterSnapshot(snapshot, plan.entries)
  await emitRosterRefresh(rendererAction)

  const message = plan.operation === 'remove'
    ? text(
        `已移除角色「${plan.sourceEntry.name}」与「${plan.targetEntry.name}」之间的人际关系。`,
        `Relationship between "${plan.sourceEntry.name}" and "${plan.targetEntry.name}" removed.`,
      )
    : text(
        `已更新「${plan.sourceEntry.name}」与「${plan.targetEntry.name}」的关系：${relationText}`,
        `Relationship between "${plan.sourceEntry.name}" and "${plan.targetEntry.name}" updated: ${relationText}`,
      )

  return textResult(message, {
    source: plan.sourceEntry.name,
    target: plan.targetEntry.name,
    operation: plan.operation,
  })
}
