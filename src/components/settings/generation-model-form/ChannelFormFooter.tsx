/**
 * 表单底部 — 显式保存/取消动作。保存中由父级 saving 驱动禁用与文案。
 */
import { Save } from 'lucide-react'
import { Button } from '../../ui/Button'
import { useI18n } from '../../i18n/use-i18n'
import { busyActionLabel } from '../generation-model-settings-shared'

export function ChannelFormFooter({
  saving,
  saveDisabled,
  onSubmit,
  onCancel,
}: {
  saving: boolean
  saveDisabled: boolean
  onSubmit: () => void
  onCancel: () => void
}) {
  const { text } = useI18n()

  return (
    <div className="flex items-center gap-2 pt-1">
      <Button
        className="flex-1"
        onClick={onSubmit}
        disabled={saveDisabled}
      >
        <Save size={13} />
        {busyActionLabel(saving, text, '保存中...', 'Saving...', '保存配置', 'Save configuration')}
      </Button>
      <Button variant="ghost" onClick={onCancel}>{text('取消', 'Cancel')}</Button>
    </div>
  )
}
