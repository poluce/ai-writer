/**
 * 显式保存计划的纯映射与校验。
 *
 * 保存按钮只提交用户明确点击后的计划：容量草稿非法时拒绝保存，
 * 否则把有效模型行映射为本渠道的扁平档案，并给出需要删除的旧档案 id。
 */
import type { ModelProfile } from '../../../shared/ipc-channels'
import type { ProviderPreset } from '../../../shared/provider-presets'
import {
  type ChannelModelRow,
  channelModelDisplayName,
  mergedModelCapabilities,
  savedProfileTemperature,
} from '../generation-model-settings-shared'
import { hasInvalidCapacityDraft, isValidChannelRow } from './channel-draft'
import { capabilitiesForPresetModel } from './provider-preset'

export type ChannelSavePlan =
  | { kind: 'invalid-capacity' }
  | { kind: 'save'; profiles: ModelProfile[]; deletedIds: string[] }

export function buildChannelSavePlan({
  model,
  rows,
  channelName,
  initialModelIds,
  presets,
}: {
  model: ModelProfile
  rows: readonly ChannelModelRow[]
  channelName: string
  initialModelIds: ReadonlySet<string>
  presets: readonly ProviderPreset[]
}): ChannelSavePlan {
  if (hasInvalidCapacityDraft(rows)) return { kind: 'invalid-capacity' }

  const validModels = rows.filter(isValidChannelRow)
  const isMultiModelChannel = validModels.length > 1 || Boolean(model.channelName)
  let finalChannelName: string | undefined
  if (isMultiModelChannel || model.channelName) {
    finalChannelName = channelName.trim() || undefined
  }

  const currentIds = new Set(validModels.map((row) => row.id))
  const deletedIds = Array.from(initialModelIds).filter((id) => !currentIds.has(id))

  if (validModels.length === 0) {
    const emptyChannelProfile: ModelProfile = {
      ...model,
      id: model.id,
      name: finalChannelName || model.name || '',
      channelName: finalChannelName,
      modelName: '',
    }
    const filteredDeletedIds = deletedIds.filter((id) => id !== model.id)
    return { kind: 'save', profiles: [emptyChannelProfile], deletedIds: filteredDeletedIds }
  }

  const isEmbedding = model.purposes?.includes('embedding') ?? false
  const profilesToSave: ModelProfile[] = validModels.map((row) => {
    const maxOutputTokens = row.maxOutputTokens ?? model.maxTokens ?? 4096
    const capabilities = mergedModelCapabilities(
      capabilitiesForPresetModel(presets, model.provider, row.modelName, isEmbedding),
      model,
      row,
      maxOutputTokens,
    )
    const saved: ModelProfile = {
      ...model,
      id: row.id,
      modelName: (row.modelName ?? '').trim(),
      name: channelModelDisplayName(row, model, isMultiModelChannel),
      temperature: savedProfileTemperature(row, model),
      maxTokens: maxOutputTokens,
    }
    if (finalChannelName) saved.channelName = finalChannelName
    if (capabilities) saved.capabilities = capabilities
    return saved
  })

  return { kind: 'save', profiles: profilesToSave, deletedIds }
}
