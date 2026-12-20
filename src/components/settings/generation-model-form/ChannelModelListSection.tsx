/**
 * 渠道内模型列表 — 测试连接/获取模型列表工具栏、端点模型快捷填入、
 * 发现弹层与提示、空状态、逐行编辑与添加模型按钮。
 */
import { Plus, RefreshCw, Zap } from 'lucide-react'
import type { DiscoveredModel } from '../../../shared/ipc-channels'
import { Button } from '../../ui/Button'
import { Label } from '../../ui/Label'
import { NativeSelect } from '../../ui/NativeSelect'
import { useI18n } from '../../i18n/use-i18n'
import { FetchModelsModal } from '../GenerationModelFetchModal'
import {
  type ChannelModelRow,
  type ModelTestStatus,
  busyActionLabel,
  discoveredModelOptionLabel,
} from '../generation-model-settings-shared'
import { ChannelModelRowEditor } from './ChannelModelRowEditor'
import type { CapacityField } from './channel-draft'

export function ChannelModelListSection({
  rows,
  expandedModelId,
  testing,
  discovering,
  discoveredModels,
  discoveryNoticeText,
  showDiscoveryModal,
  modelTestStatuses,
  onTestAllModels,
  onDiscoverModels,
  onSelectDiscoveredModel,
  onCloseDiscoveryModal,
  onAddDiscoveredModels,
  onAddModel,
  onToggleAdvanced,
  onRemoveModel,
  onTestModel,
  onModelNameChange,
  onAliasChange,
  onTemperatureChange,
  onTemperatureBlur,
  onCapacityDraftChange,
  onCapacityDraftCommit,
}: {
  rows: ChannelModelRow[]
  expandedModelId: string | null
  testing: boolean
  discovering: boolean
  discoveredModels: DiscoveredModel[]
  discoveryNoticeText: string | null
  showDiscoveryModal: boolean
  modelTestStatuses: Record<string, ModelTestStatus>
  onTestAllModels: () => Promise<void>
  onDiscoverModels: () => Promise<void>
  onSelectDiscoveredModel: (value: string) => void
  onCloseDiscoveryModal: () => void
  onAddDiscoveredModels: (modelNames: string[]) => void
  onAddModel: () => void
  onToggleAdvanced: (modelId: string) => void
  onRemoveModel: (index: number) => void
  onTestModel: (modelId: string) => Promise<boolean>
  onModelNameChange: (index: number, value: string) => void
  onAliasChange: (index: number, value: string) => void
  onTemperatureChange: (index: number, value: string) => void
  onTemperatureBlur: (index: number) => void
  onCapacityDraftChange: (index: number, field: CapacityField, value: string) => void
  onCapacityDraftCommit: (index: number, field: CapacityField) => void
}) {
  const { text } = useI18n()

  return (
    <div className="space-y-3 rounded-lg p-3" style={{ border: '1px solid var(--color-border)', backgroundColor: 'var(--color-hover)' }}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Label className="mb-0">
          {text('模型列表', 'Models')}
        </Label>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => void onTestAllModels()}
            disabled={testing || rows.length === 0}
          >
            <Zap size={13} className={testing ? 'animate-pulse text-[var(--color-accent)]' : undefined} />
            {busyActionLabel(testing, text, '测试中...', 'Testing...', '测试连接', 'Test connection')}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => void onDiscoverModels()}
            disabled={discovering}
          >
            <RefreshCw size={13} className={discovering ? 'animate-spin' : undefined} />
            {busyActionLabel(discovering, text, '获取中...', 'Refreshing...', '获取模型列表', 'Refresh model list')}
          </Button>
        </div>
      </div>

      {discoveredModels.length > 0 && (
        <NativeSelect
          aria-label={text('端点模型列表', 'Endpoint model list')}
          value=""
          onChange={(event) => {
            const value = event.target.value
            if (!value) return
            onSelectDiscoveredModel(value)
          }}
        >
          <option value="">{text('选择端点返回的模型（快捷填入）', 'Choose a model returned by the endpoint')}</option>
          {discoveredModels.map((candidate) => (
            <option key={`${candidate.id}:${candidate.value}`} value={candidate.value}>
              {discoveredModelOptionLabel(candidate)}
            </option>
          ))}
        </NativeSelect>
      )}

      <FetchModelsModal
        open={showDiscoveryModal}
        onClose={onCloseDiscoveryModal}
        discoveredModels={discoveredModels}
        alreadyAddedModelNames={rows.map((row) => row.modelName).filter(Boolean)}
        onAddModels={onAddDiscoveredModels}
      />

      {discoveryNoticeText && (
        <p role="status" className="text-xs" style={{ color: 'var(--color-error-text)' }}>
          {discoveryNoticeText}
        </p>
      )}

      {rows.length === 0 ? (
        <div className="text-xs py-4 px-3 text-center rounded-md border border-dashed border-[var(--color-border)] text-[var(--color-text-muted)] bg-[var(--color-bg)]">
          {text('该渠道下暂无模型。点击下方「+ 添加模型」或右侧「获取模型列表」添加。', 'No models in this channel. Click "+ Add model" or fetch from endpoint.')}
        </div>
      ) : (
        <div className="space-y-2 pt-1">
          {rows.map((item, index) => (
            <ChannelModelRowEditor
              key={item.id}
              row={item}
              index={index}
              expanded={expandedModelId === item.id}
              testInfo={modelTestStatuses[item.id] || { status: 'idle' }}
              onToggleAdvanced={() => onToggleAdvanced(item.id)}
              onModelNameChange={(value) => onModelNameChange(index, value)}
              onAliasChange={(value) => onAliasChange(index, value)}
              onRemove={() => onRemoveModel(index)}
              onTest={() => void onTestModel(item.id)}
              onTemperatureChange={(value) => onTemperatureChange(index, value)}
              onTemperatureBlur={() => onTemperatureBlur(index)}
              onCapacityDraftChange={(field, value) => onCapacityDraftChange(index, field, value)}
              onCapacityDraftCommit={(field) => onCapacityDraftCommit(index, field)}
            />
          ))}
        </div>
      )}

      <Button
        type="button"
        variant="outline"
        size="sm"
        className="w-full mt-2"
        onClick={onAddModel}
      >
        <Plus size={13} />
        {text('添加模型', 'Add model')}
      </Button>
    </div>
  )
}
