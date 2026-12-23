import {
  textResult,
  type ManageCharactersContext,
  type ManageCharactersResult,
} from '../context'
import { isNonEmptyBatchList, planBatchCreate } from '../plans'
import { describeRosterRecovery } from '../recovery'
import {
  commitLegacyRosterRepair,
  commitRosterRepair,
  emitRosterRefresh,
  readRosterSnapshot,
} from '../roster'
import type { ManageCharactersParams } from '../schema'

export async function handleRepair(
  params: ManageCharactersParams,
  context: ManageCharactersContext,
): Promise<ManageCharactersResult> {
  const { text, rendererAction } = context
  const snapshot = readRosterSnapshot()

  if (snapshot.status === 'ready' || snapshot.status === 'empty') {
    return textResult(
      text(
        `角色名单当前状态为 ${snapshot.status}，无需修复。可以继续用 create / update / rename 等动作修改角色。`,
        `The character roster is already ${snapshot.status}. No repair is needed. You can continue with create, update, rename, or the other write actions.`,
      ),
      { status: snapshot.status, repaired: false },
    )
  }

  if (snapshot.status === 'legacy_repair_required') {
    if (!isNonEmptyBatchList(params.characters)) {
      return textResult(
        describeRosterRecovery(snapshot, text) ?? '',
        { status: snapshot.status, repaired: false },
      )
    }
    const plan = planBatchCreate([], params.characters)
    if (!plan.ok) {
      throw new Error(text(
        `repair 提交的角色卡不完整：${plan.reason}${'name' in plan && plan.name ? `，角色「${plan.name}」` : ''}${'entryName' in plan && plan.entryName ? `，角色「${plan.entryName}」` : ''}${'target' in plan && plan.target ? `，关系目标「${plan.target}」` : ''}。`,
        `The repair cards are incomplete: ${plan.reason}${'name' in plan && plan.name ? `, character "${plan.name}"` : ''}${'entryName' in plan && plan.entryName ? `, character "${plan.entryName}"` : ''}${'target' in plan && plan.target ? `, relationship target "${plan.target}"` : ''}.`,
      ))
    }
    const repaired = commitLegacyRosterRepair(snapshot, plan.entries)
    await emitRosterRefresh(rendererAction)
    return textResult(
      text(
        `已按提交的角色卡完成旧图谱修复。当前状态：${repaired.status}。可以继续修改角色。`,
        `Legacy roster repair finished. Current status: ${repaired.status}. Character writes can continue.`,
      ),
      { status: repaired.status, repaired: true, revision: repaired.revision },
    )
  }

  const repaired = commitRosterRepair(snapshot)
  await emitRosterRefresh(rendererAction)
  return textResult(
    text(
      `已按当前角色卡重建图谱与校验。当前状态：${repaired.status}。请重试刚才失败的角色写入。`,
      `Rebuilt the roster graph and checks from the current character cards. Current status: ${repaired.status}. Retry the character write that failed.`,
    ),
    { status: repaired.status, repaired: true, revision: repaired.revision },
  )
}
