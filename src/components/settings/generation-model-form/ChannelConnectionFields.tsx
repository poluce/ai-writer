/**
 * 渠道连接字段 — 渠道名称、服务商、调用协议、base_url 与 API Key。
 *
 * 负责纯展示与 API Key 显隐切换；字段更新、服务商预设填充与发现失效
 * 由表单协调器/对应 hooks 处理。
 */
import { useState } from 'react'
import { Eye, EyeOff } from 'lucide-react'
import type { ModelProfile } from '../../../shared/ipc-channels'
import type { ProviderPreset } from '../../../shared/provider-presets'
import { MODEL_PROTOCOL_OPTIONS } from '../../../shared/model-protocols'
import { Input } from '../../ui/Input'
import { Label } from '../../ui/Label'
import { NativeSelect } from '../../ui/NativeSelect'
import { useI18n } from '../../i18n/use-i18n'

export function ChannelConnectionFields({
  model,
  presets,
  channelName,
  onChannelNameChange,
  onFieldChange,
  onProviderChange,
}: {
  model: ModelProfile
  presets: readonly ProviderPreset[]
  channelName: string
  onChannelNameChange: (value: string) => void
  onFieldChange: <K extends keyof ModelProfile>(key: K, value: ModelProfile[K]) => void
  onProviderChange: (provider: ModelProfile['provider']) => void
}) {
  const { text } = useI18n()
  const [showKey, setShowKey] = useState(false)
  const protocolOption = MODEL_PROTOCOL_OPTIONS.find(option => option.value === model.protocol)
    ?? MODEL_PROTOCOL_OPTIONS[0]

  return (
    <>
      <div>
        <Label>{text('渠道名称', 'Channel name')}</Label>
        <Input
          value={channelName}
          onChange={(e) => onChannelNameChange(e.target.value)}
          placeholder={text('如：hajimi / 自定义中转', 'e.g. hajimi / Custom gateway')}
        />
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <Label>{text('服务商', 'Provider')}</Label>
          <NativeSelect
            value={model.provider}
            onChange={(e) => onProviderChange(e.target.value as ModelProfile['provider'])}
          >
            {presets.length > 0 ? (
              presets.map((preset) => (
                <option key={preset.provider} value={preset.provider}>
                  {preset.displayName || preset.provider}
                </option>
              ))
            ) : (
              <>
                <option value="openai">OpenAI</option>
                <option value="anthropic">Anthropic</option>
                <option value="deepseek">DeepSeek</option>
                <option value="gemini">Google Gemini</option>
                <option value="xai">xAI</option>
                <option value="siliconflow">SiliconFlow</option>
                <option value="ollama">Ollama</option>
                <option value="bigmodel">BigModel</option>
              </>
            )}
            {!presets.some((preset) => preset.provider === 'custom') && (
              <option value="custom">{text('自定义', 'Custom')}</option>
            )}
          </NativeSelect>
        </div>
        <div>
          <Label>{text('调用协议', 'Protocol')}</Label>
          <NativeSelect
            value={model.protocol}
            onChange={(e) => onFieldChange('protocol', e.target.value as ModelProfile['protocol'])}
          >
            {MODEL_PROTOCOL_OPTIONS.map(option => (
              <option key={option.value} value={option.value}>
                {text(option.labelZh, option.labelEn)}
              </option>
            ))}
          </NativeSelect>
        </div>
      </div>

      <div>
        <Label>{text('base_url', 'base_url')}</Label>
        <Input
          value={model.baseUrl}
          onChange={(e) => onFieldChange('baseUrl', e.target.value)}
          placeholder={protocolOption.baseUrlPlaceholder}
        />
        <p className="text-xs mt-1" style={{ color: 'var(--color-text-muted)' }}>
          {text(protocolOption.baseUrlHintZh, protocolOption.baseUrlHintEn)}
        </p>
        {model.provider !== 'custom' && (
          <p className="text-xs mt-1" style={{ color: 'var(--color-text-muted)' }}>
            {text(`已自动填入 ${model.provider} 官方地址，如使用中转地址可手动修改`, `The official ${model.provider} URL was filled automatically. Edit it when using a gateway.`)}
          </p>
        )}
      </div>

      <div>
        <Label>{text('API Key', 'API Key')}</Label>
        <div className="relative">
          <Input
            type={showKey ? 'text' : 'password'}
            value={model.apiKey}
            onChange={(e) => onFieldChange('apiKey', e.target.value)}
            placeholder={model.provider === 'ollama' ? text('本地部署可留空', 'Optional for local deployment') : 'sk-...'}
            className="pr-9"
          />
          <button
            type="button"
            onClick={() => setShowKey(!showKey)}
            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--color-text-muted)] hover:text-[var(--color-text)] transition-colors"
          >
            {showKey ? <EyeOff size={14} /> : <Eye size={14} />}
          </button>
        </div>
      </div>
    </>
  )
}
