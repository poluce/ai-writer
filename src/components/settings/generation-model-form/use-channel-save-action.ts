/**
 * 显式保存动作 hook。
 *
 * 只有用户点击保存时才会执行：先挡下非法容量草稿并提示，再把保存计划
 * 交给父级提交。saving 由父级驱动，保存中保持按钮禁用和进度文案。
 */
import type { ModelProfile } from '../../../shared/ipc-channels'
import type { ProviderPreset } from '../../../shared/provider-presets'
import { useI18n } from '../../i18n/use-i18n'
import { toast } from '../../ui/Toast'
import { type ChannelModelRow, channelSaveDisabled } from '../generation-model-settings-shared'
import { buildChannelSavePlan } from './channel-save-plan'

export function useChannelSaveAction({
  model,
  rows,
  channelName,
  initialModelIds,
  presets,
  saving,
  onSave,
}: {
  model: ModelProfile
  rows: readonly ChannelModelRow[]
  channelName: string
  initialModelIds: ReadonlySet<string>
  presets: readonly ProviderPreset[]
  saving: boolean
  onSave: (modelsToSave?: ModelProfile[], deletedIds?: string[]) => void
}) {
  const { text } = useI18n()
  const saveDisabled = channelSaveDisabled(saving, model)

  const submit = () => {
    const plan = buildChannelSavePlan({ model, rows, channelName, initialModelIds, presets })
    if (plan.kind === 'invalid-capacity') {
      toast.error(text('容量需为数字，可加 K 或 M 后缀。', 'Capacity must be a number, optionally suffixed K or M.'))
      return
    }
    onSave(plan.profiles, plan.deletedIds)
  }

  return { saveDisabled, submit }
}
