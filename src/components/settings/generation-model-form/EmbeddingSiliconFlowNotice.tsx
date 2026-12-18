/**
 * 向量模型的 SiliconFlow 引导提示 — 仅通过受信任的固定资源 id 打开页面。
 */
import { useI18n } from '../../i18n/use-i18n'
import { openModelProviderResource } from '../generation-model-settings-shared'

export function EmbeddingSiliconFlowNotice() {
  const { text } = useI18n()

  return (
    <div className="rounded-lg p-3 space-y-2" style={{ border: '1px solid var(--color-border)', backgroundColor: 'var(--color-hover)' }}>
      <p className="text-xs" style={{ color: 'var(--color-text-secondary)' }}>
        {text('BAAI/bge-m3 当前在 SiliconFlow 提供免费调用。完成实名认证后可使用，仍受固定速率限制约束。', 'BAAI/bge-m3 is currently free on SiliconFlow. Verification is required; fixed rate limits still apply.')}
      </p>
      <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs">
        <button type="button" onClick={() => void openModelProviderResource('siliconflow-invite', text)} className="text-[var(--color-accent)] hover:underline cursor-pointer">
          {text('邀请注册链接', 'Invitation registration link')}
        </button>
        <button type="button" onClick={() => void openModelProviderResource('siliconflow-console', text)} className="text-[var(--color-accent)] hover:underline cursor-pointer">
          {text('官方控制台', 'Official console')}
        </button>
        <button type="button" onClick={() => void openModelProviderResource('siliconflow-docs', text)} className="text-[var(--color-accent)] hover:underline cursor-pointer">
          {text('官方文档', 'Official documentation')}
        </button>
      </div>
    </div>
  )
}
