/**
 * 向量化高级参数 — 仅随当前向量模型保存；提供低显存推荐起点。
 */
import {
  LOW_VRAM_EMBEDDING_OPTIONS,
  normalizeEmbeddingOptions,
  type EmbeddingOptions,
} from '../../../shared/embedding-options'
import { Button } from '../../ui/Button'
import { Input } from '../../ui/Input'
import { Label } from '../../ui/Label'
import { useI18n } from '../../i18n/use-i18n'

export function EmbeddingAdvancedSettings({
  options,
  onChange,
}: {
  options: EmbeddingOptions
  onChange: (options: EmbeddingOptions) => void
}) {
  const { text } = useI18n()

  return (
    <div className="space-y-3 rounded-lg p-3" style={{ border: '1px solid var(--color-border)', backgroundColor: 'var(--color-hover)' }}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <Label className="mb-0">{text('向量化高级参数', 'Embedding advanced settings')}</Label>
          <p className="text-xs mt-1" style={{ color: 'var(--color-text-muted)' }}>
            {text('按当前向量模型保存。降低批量数可减少本地显存占用；不会影响生成模型。', 'Saved with this embedding model. Lower batches reduce local VRAM use and do not affect generation models.')}
          </p>
        </div>
        <Button type="button" size="sm" variant="outline" onClick={() => onChange(LOW_VRAM_EMBEDDING_OPTIONS)}>
          {text('应用低显存推荐', 'Use low-VRAM preset')}
        </Button>
      </div>
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
        <div>
          <Label>{text('分块字符数', 'Chunk characters')}</Label>
          <Input
            type="number"
            min={100}
            max={4000}
            value={options.chunkSize}
            onChange={(e) => onChange(normalizeEmbeddingOptions({ ...options, chunkSize: Number(e.target.value) }))}
          />
        </div>
        <div>
          <Label>{text('重叠字符数', 'Overlap characters')}</Label>
          <Input
            type="number"
            min={0}
            max={options.chunkSize - 1}
            value={options.chunkOverlap}
            onChange={(e) => onChange(normalizeEmbeddingOptions({ ...options, chunkOverlap: Number(e.target.value) }))}
          />
        </div>
        <div>
          <Label>{text('请求批量', 'Request batch')}</Label>
          <Input
            type="number"
            min={1}
            max={50}
            value={options.batchSize}
            onChange={(e) => onChange(normalizeEmbeddingOptions({ ...options, batchSize: Number(e.target.value) }))}
          />
        </div>
      </div>
    </div>
  )
}
