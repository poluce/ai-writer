/**
 * 单个模型行的高级参数面板 — 上下文窗口、温度、最大输出 Token。
 *
 * 容量使用原始文本草稿 + 解析数值双轨：非法草稿保留在输入框并给出
 * 行内错误；最大输出接近/超过上下文窗口时仅提示，不阻止保存。
 */
import { Input } from '../../ui/Input'
import { Label } from '../../ui/Label'
import { useI18n } from '../../i18n/use-i18n'
import type { ChannelModelRow } from '../generation-model-settings-shared'
import { capacityDraftInvalid, formatCapacity } from './capacity'
import { type CapacityField, rowOutputExceedsContextWindow } from './channel-draft'

export function ChannelModelAdvancedFields({
  row,
  onTemperatureChange,
  onTemperatureBlur,
  onCapacityDraftChange,
  onCapacityDraftCommit,
}: {
  row: ChannelModelRow
  onTemperatureChange: (value: string) => void
  onTemperatureBlur: () => void
  onCapacityDraftChange: (field: CapacityField, value: string) => void
  onCapacityDraftCommit: (field: CapacityField) => void
}) {
  const { text } = useI18n()

  return (
    <div className="mt-2.5 pt-2.5 border-t border-[var(--color-border)] space-y-2.5" data-model-advanced-settings>
      <div className="grid grid-cols-1 gap-2.5 lg:grid-cols-3">
        <div>
          <Label className="text-[0.72rem] mb-1">{text('上下文窗口', 'Context window')}</Label>
          <Input
            aria-label={text('上下文窗口', 'Context window')}
            type="text"
            inputMode="numeric"
            value={row.contextWindowDraft ?? formatCapacity(row.contextWindowTokens)}
            placeholder={text('如 256K 或 1M', 'e.g. 256K or 1M')}
            className="text-xs h-7"
            onChange={(e) => onCapacityDraftChange('contextWindow', e.target.value)}
            onBlur={() => onCapacityDraftCommit('contextWindow')}
          />
          {capacityDraftInvalid(row.contextWindowDraft) ? (
            <p role="alert" className="mt-1 text-[0.68rem]" style={{ color: 'var(--color-error-text)' }}>
              {text('容量需为数字，可加 K 或 M 后缀，如 256K、1M。', 'Capacity must be a number, optionally suffixed K or M, e.g. 256K or 1M.')}
            </p>
          ) : null}
        </div>
        <div>
          <Label className="text-[0.72rem] mb-1">{text('温度', 'Temperature')}</Label>
          <Input
            aria-label={text('温度', 'Temperature')}
            type="number"
            min={0}
            max={2}
            step={0.1}
            value={row.temperature ?? 0.7}
            className="text-xs h-7"
            onChange={(e) => onTemperatureChange(e.target.value)}
            onBlur={onTemperatureBlur}
          />
        </div>
        <div>
          <Label className="text-[0.72rem] mb-1">{text('最大输出 Token', 'Max output tokens')}</Label>
          <Input
            aria-label={text('最大输出 Token', 'Max output tokens')}
            type="text"
            inputMode="numeric"
            value={row.maxOutputDraft ?? formatCapacity(row.maxOutputTokens ?? 4096)}
            placeholder={text('如 64K', 'e.g. 64K')}
            className="text-xs h-7"
            onChange={(e) => onCapacityDraftChange('maxOutput', e.target.value)}
            onBlur={() => onCapacityDraftCommit('maxOutput')}
          />
          {capacityDraftInvalid(row.maxOutputDraft) ? (
            <p role="alert" className="mt-1 text-[0.68rem]" style={{ color: 'var(--color-error-text)' }}>
              {text('容量需为数字，可加 K 或 M 后缀，如 8192、64K。', 'Capacity must be a number, optionally suffixed K or M, e.g. 8192 or 64K.')}
            </p>
          ) : null}
        </div>
      </div>

      {rowOutputExceedsContextWindow(row) && (
        <p
          role="status"
          className="rounded border px-2 py-1 text-[0.7rem] leading-normal"
          style={{
            borderColor: 'var(--color-warning)',
            backgroundColor: 'color-mix(in srgb, var(--color-warning) 8%, transparent)',
            color: 'var(--color-warning-text)',
          }}
        >
          {text(
            '最大输出接近或超过上下文窗口，建议预留足够的上下文空间给提示词与历史记录。',
            'Max output approaches or exceeds the context window. Reserving ample room for prompts is recommended.',
          )}
        </p>
      )}
    </div>
  )
}
