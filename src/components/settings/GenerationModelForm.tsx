/**
 * 模型编辑表单协调器 — 渠道字段、渠道内多模型行、连通性测试与模型发现。
 *
 * 持有表单状态与副作用的 hooks、纯映射/校验 helpers 与分区子组件位于
 * generation-model-form/；保存/删除仍由 LLMSection 注入，表单保持显式保存语义。
 */
import { useEffect } from 'react'
import type { ModelProfile } from '../../shared/ipc-channels'
import type { ProviderPreset } from '../../shared/provider-presets'
import { normalizeEmbeddingOptions } from '../../shared/embedding-options'
import { generationModelLacksToolCalling, toolCallingRequiredMessage } from '../../shared/tool-calling-gate'
import { useI18n } from '../i18n/use-i18n'
import { ConnectionTestResultBanner } from './GenerationModelTestStatus'
import { ChannelConnectionFields } from './generation-model-form/ChannelConnectionFields'
import { ChannelFormFooter } from './generation-model-form/ChannelFormFooter'
import { ChannelFormHeader } from './generation-model-form/ChannelFormHeader'
import { ChannelModelListSection } from './generation-model-form/ChannelModelListSection'
import { EmbeddingAdvancedSettings } from './generation-model-form/EmbeddingAdvancedSettings'
import { EmbeddingSiliconFlowNotice } from './generation-model-form/EmbeddingSiliconFlowNotice'
import { applyProviderSelection } from './generation-model-form/provider-preset'
import { useChannelDraft } from './generation-model-form/use-channel-draft'
import { useChannelSaveAction } from './generation-model-form/use-channel-save-action'
import { useModelDiscovery } from './generation-model-form/use-model-discovery'
import { useModelTesting } from './generation-model-form/use-model-testing'
import { discoveryNoticeMessage } from './generation-model-settings-shared'

/** 模型编辑表单 */
export function ModelForm({
  model, onChange, onSave, onCancel, saving, presets, existingModels, onAddModels,
}: {
  model: ModelProfile
  onChange: (m: ModelProfile) => void
  onSave: (modelsToSave?: ModelProfile[], deletedIds?: string[]) => void
  onCancel: () => void
  saving: boolean
  purposeOptions: ModelProfile['purposes']
  /** 服务商预设（来自 BUILTIN_PRESETS 常量） */
  presets: ProviderPreset[]
  /** 已保存的全部档案：用来判断该渠道下哪些模型已经加过。 */
  existingModels: readonly ModelProfile[]
  /** 把发现到的模型批量加成同一渠道下的新档案。 */
  onAddModels: (template: ModelProfile, modelNames: readonly string[]) => Promise<void>
}) {
  const { text, locale } = useI18n()
  const isEmbedding = model.purposes?.includes('embedding') ?? false
  const embeddingOptions = normalizeEmbeddingOptions(model.embeddingOptions)

  const draft = useChannelDraft({ model, existingModels, presets, isEmbedding })
  const testing = useModelTesting({ model, rows: draft.channelModels })
  const discovery = useModelDiscovery(model)
  const { saveDisabled, submit } = useChannelSaveAction({
    model,
    rows: draft.channelModels,
    channelName: draft.channelName,
    initialModelIds: draft.initialModelIds,
    presets,
    saving,
    onSave,
  })

  /** 更新单个字段；端点配置变化会让进行中的模型发现失效。 */
  const up = <K extends keyof ModelProfile>(key: K, val: ModelProfile[K]) => {
    if (key === 'provider' || key === 'protocol' || key === 'baseUrl' || key === 'apiKey') {
      discovery.invalidateDiscovery()
    }
    onChange({ ...model, [key]: val })
  }

  /**
   * 切换服务商：从持久化预设中自动填充 baseUrl / protocol
   * 并将模型名重置为该服务商的第一个预设模型
   */
  const handleProviderChange = (provider: ModelProfile['provider']) => {
    discovery.invalidateDiscovery()
    onChange(applyProviderSelection(model, provider, presets, isEmbedding))
  }

  const handleChannelNameChange = (value: string) => {
    draft.setChannelName(value)
    up('channelName', value)
  }

  const handleModelNameChange = (index: number, value: string) => {
    const rowId = draft.channelModels[index]?.id
    draft.updateModelName(index, value)
    if (rowId) testing.resetModelTestStatus(rowId)
  }

  const handleRemoveModel = (index: number) => {
    const rowId = draft.channelModels[index]?.id
    draft.removeRow(index)
    if (rowId) testing.removeModelTestStatus(rowId)
  }

  const handleAdoptDiscoveredModels = (modelNames: string[]) => {
    draft.appendDiscoveredModels(modelNames)
    void onAddModels(model, modelNames)
  }

  const discoveryNoticeText = discoveryNoticeMessage(discovery.discoveryNotice, text)

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !discovery.showDiscoveryModal) {
        e.stopPropagation()
        onCancel()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [onCancel, discovery.showDiscoveryModal])

  return (
    <div
      className="rounded-xl p-5 space-y-4"
      style={{ border: '1.5px solid var(--color-accent)', backgroundColor: 'var(--color-panel)' }}
    >
      <ChannelFormHeader channelName={draft.channelName} onCancel={onCancel} />

      {generationModelLacksToolCalling(model) && (
        <div className="text-xs rounded-lg px-3 py-2 bg-[var(--color-error)]/10 text-[var(--color-error-text)]">
          {toolCallingRequiredMessage(locale)}
        </div>
      )}

      <ChannelConnectionFields
        model={model}
        presets={presets}
        channelName={draft.channelName}
        onChannelNameChange={handleChannelNameChange}
        onFieldChange={up}
        onProviderChange={handleProviderChange}
      />

      {isEmbedding && model.provider === 'siliconflow' && <EmbeddingSiliconFlowNotice />}

      <ChannelModelListSection
        rows={draft.channelModels}
        expandedModelId={draft.expandedModelId}
        testing={testing.testing}
        discovering={discovery.discovering}
        discoveredModels={discovery.discoveredModels}
        discoveryNoticeText={discoveryNoticeText}
        showDiscoveryModal={discovery.showDiscoveryModal}
        modelTestStatuses={testing.modelTestStatuses}
        onTestAllModels={testing.handleTestAllModels}
        onDiscoverModels={discovery.handleDiscoverModels}
        onSelectDiscoveredModel={draft.selectDiscoveredModel}
        onCloseDiscoveryModal={discovery.closeDiscoveryModal}
        onAddDiscoveredModels={handleAdoptDiscoveredModels}
        onAddModel={draft.addModel}
        onToggleAdvanced={draft.toggleAdvanced}
        onRemoveModel={handleRemoveModel}
        onTestModel={testing.handleTestSingleModel}
        onModelNameChange={handleModelNameChange}
        onAliasChange={draft.updateAlias}
        onTemperatureChange={draft.changeTemperature}
        onTemperatureBlur={draft.commitTemperature}
        onCapacityDraftChange={draft.changeCapacityDraft}
        onCapacityDraftCommit={draft.commitCapacityDraft}
      />

      {isEmbedding && (
        <EmbeddingAdvancedSettings
          options={embeddingOptions}
          onChange={(options) => up('embeddingOptions', options)}
        />
      )}

      <ChannelFormFooter
        saving={saving}
        saveDisabled={saveDisabled}
        onSubmit={submit}
        onCancel={onCancel}
      />

      {testing.testResult && <ConnectionTestResultBanner result={testing.testResult} text={text} />}
    </div>
  )
}
