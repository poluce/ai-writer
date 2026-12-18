/**
 * 渠道草稿状态 hook。
 *
 * 持有渠道名称、模型行与展开行；所有行内编辑都经 channel-draft 的纯 reducer
 * 更新。首次挂载时由已保存档案播种，之后不因 props 变化重置用户草稿。
 */
import { useMemo, useState } from 'react'
import type { ModelProfile } from '../../../shared/ipc-channels'
import type { ProviderPreset } from '../../../shared/provider-presets'
import { randomUUID } from '../../../utils/id'
import type { ChannelModelRow } from '../generation-model-settings-shared'
import {
  type CapacityField,
  appendDiscoveredRows,
  appendEmptyRow,
  applyDiscoveredModelSelection,
  buildChannelSeed,
  commitRowCapacityDraft,
  normalizeRowTemperature,
  removeRowAt,
  updateRowAlias,
  updateRowCapacityDraft,
  updateRowModelName,
  updateRowTemperature,
} from './channel-draft'
import { capabilitiesForPresetModel } from './provider-preset'

export function useChannelDraft({
  model,
  existingModels,
  presets,
  isEmbedding,
}: {
  model: ModelProfile
  existingModels: readonly ModelProfile[]
  presets: readonly ProviderPreset[]
  isEmbedding: boolean
}) {
  const seed = useMemo(
    () => buildChannelSeed({ model, existingModels, presets }),
    [model, existingModels, presets],
  )
  const [channelName, setChannelName] = useState(seed.initialChannelName)
  const [channelModels, setChannelModels] = useState<ChannelModelRow[]>(() => seed.initialRows)
  const [expandedModelId, setExpandedModelId] = useState<string | null>(null)

  const presetCapabilities = (modelName: string) => (
    capabilitiesForPresetModel(presets, model.provider, modelName, isEmbedding)
  )

  const toggleAdvanced = (modelId: string) => {
    setExpandedModelId((current) => current === modelId ? null : modelId)
  }

  const updateModelName = (index: number, value: string) => {
    const presetCaps = presetCapabilities(value)
    setChannelModels((prev) => updateRowModelName(prev, index, value, presetCaps))
  }

  const updateAlias = (index: number, value: string) => {
    setChannelModels((prev) => updateRowAlias(prev, index, value))
  }

  const changeTemperature = (index: number, raw: string) => {
    setChannelModels((prev) => updateRowTemperature(prev, index, raw))
  }

  const commitTemperature = (index: number) => {
    setChannelModels((prev) => normalizeRowTemperature(prev, index))
  }

  const changeCapacityDraft = (index: number, field: CapacityField, raw: string) => {
    setChannelModels((prev) => updateRowCapacityDraft(prev, index, field, raw))
  }

  const commitCapacityDraft = (index: number, field: CapacityField) => {
    setChannelModels((prev) => commitRowCapacityDraft(prev, index, field))
  }

  const removeRow = (index: number) => {
    const removedId = channelModels[index]?.id
    setChannelModels((prev) => removeRowAt(prev, index))
    setExpandedModelId((current) => current === removedId ? null : current)
  }

  const addModel = () => {
    setChannelModels((prev) => appendEmptyRow(prev, randomUUID()))
  }

  const selectDiscoveredModel = (value: string) => {
    const presetCaps = capabilitiesForPresetModel(presets, model.provider, value, isEmbedding)
    setChannelModels((prev) => applyDiscoveredModelSelection({
      rows: prev,
      model,
      value,
      presetCaps,
      createId: randomUUID,
    }))
  }

  const appendDiscoveredModels = (modelNames: readonly string[]) => {
    setChannelModels((prev) => appendDiscoveredRows(prev, modelNames, randomUUID))
  }

  return {
    channelName,
    setChannelName,
    channelModels,
    expandedModelId,
    initialModelIds: seed.initialModelIds,
    toggleAdvanced,
    updateModelName,
    updateAlias,
    changeTemperature,
    commitTemperature,
    changeCapacityDraft,
    commitCapacityDraft,
    removeRow,
    addModel,
    selectDiscoveredModel,
    appendDiscoveredModels,
  }
}
