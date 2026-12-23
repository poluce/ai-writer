/**
 * 单个模型行 — 模型 ID、别名、高级设置开关、单模型测试状态与删除。
 */
import { ChevronDown, Settings2, Trash2 } from 'lucide-react'
import { Input } from '../../ui/Input'
import { cn } from '../../../lib/utils'
import { useI18n } from '../../i18n/use-i18n'
import { ModelTestStatusButton } from '../GenerationModelTestStatus'
import {
  type ChannelModelRow,
  type ModelTestStatus,
  advancedSettingsIconStyle,
  advancedSettingsToggleClass,
} from '../generation-model-settings-shared'
import { ChannelModelAdvancedFields } from './ChannelModelAdvancedFields'
import type { CapacityField } from './channel-draft'
import { HoverTip } from '../../ui/HoverTip'

export function ChannelModelRowEditor({
  row,
  index,
  expanded,
  testInfo,
  onToggleAdvanced,
  onModelNameChange,
  onAliasChange,
  onRemove,
  onTest,
  onTemperatureChange,
  onTemperatureBlur,
  onCapacityDraftChange,
  onCapacityDraftCommit,
}: {
  row: ChannelModelRow
  index: number
  expanded: boolean
  testInfo: ModelTestStatus
  onToggleAdvanced: () => void
  onModelNameChange: (value: string) => void
  onAliasChange: (value: string) => void
  onRemove: () => void
  onTest: () => void
  onTemperatureChange: (value: string) => void
  onTemperatureBlur: () => void
  onCapacityDraftChange: (field: CapacityField, value: string) => void
  onCapacityDraftCommit: (field: CapacityField) => void
}) {
  const { text } = useI18n()

  return (
    <div className="rounded-md bg-[var(--color-bg)] border border-[var(--color-border)] p-2 transition-all">
      <div className="flex flex-wrap items-center gap-2">
        <Input
          value={row.modelName}
          placeholder={text('模型 ID (如 gemini-3.8-flash-high)', 'Model ID (e.g. gemini-3.8-flash-high)')}
          className="min-w-[150px] flex-1 text-xs"
          onChange={(e) => onModelNameChange(e.target.value)}
        />
        <Input
          value={row.name}
          placeholder={text('模型别名 (可选，留空同模型 ID)', 'Model alias (optional, defaults to model ID)')}
          className="min-w-[150px] flex-1 text-xs"
          onChange={(e) => onAliasChange(e.target.value)}
        />

        <HoverTip content={text('高级参数设置（上下文窗口、温度、最大 Token）', 'Advanced settings (Context window, temperature, max tokens)')}>
        <button
          type="button"
          aria-label={text('高级设置', 'Advanced settings')}
          aria-expanded={expanded}
          onClick={onToggleAdvanced}
          className={cn(
            'flex items-center gap-1 px-2 py-1 rounded transition-colors cursor-pointer text-xs border border-[var(--color-border)]',
            advancedSettingsToggleClass(expanded),
          )}
        >
          <Settings2 size={13} style={advancedSettingsIconStyle(expanded)} />
          <span className="text-[0.72rem] hidden sm:inline">{text('高级设置', 'Advanced settings')}</span>
          <ChevronDown size={12} className={cn('transition-transform', expanded && 'rotate-180')} />
        </button>
        </HoverTip>

        <ModelTestStatusButton
          testInfo={testInfo}
          text={text}
          onTest={onTest}
        />

        <HoverTip content={text('删除模型', 'Remove model')}>
        <button
          type="button"
          aria-label={`${text('删除模型', 'Remove model')} ${index + 1}`}
          onClick={onRemove}
          className="p-1.5 rounded hover:bg-[var(--color-hover)] text-[var(--color-text-muted)] hover:text-[var(--color-error-text)] transition-colors cursor-pointer"
        >
          <Trash2 size={13} />
        </button>
        </HoverTip>
      </div>

      {expanded && (
        <ChannelModelAdvancedFields
          row={row}
          onTemperatureChange={onTemperatureChange}
          onTemperatureBlur={onTemperatureBlur}
          onCapacityDraftChange={onCapacityDraftChange}
          onCapacityDraftCommit={onCapacityDraftCommit}
        />
      )}
    </div>
  )
}
