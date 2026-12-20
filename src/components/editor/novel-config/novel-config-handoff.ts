import type { NovelConfig } from '../../../shared/ipc-channels'
import {
  isGoldenFingerEnabled,
  NOVEL_CONFIG_FIELDS,
  type NovelConfigFieldKey,
} from '../../../shared/novel-config-fields'
import type { I18nText } from '../../i18n/use-i18n'

export type FillGapsAction =
  | { kind: 'handoff'; field: NovelConfigFieldKey }
  | { kind: 'manual-reference' }
  | { kind: 'complete' }

/** 避免用户误以为需要手动拼接上下文：只展示按钮会交给主助手的读取范围。 */
export function buildNovelConfigContextHint(
  field: NovelConfigFieldKey,
  config: NovelConfig,
  text: I18nText,
): string {
  const basics = [
    text('类型', 'Genre'),
    text('目标受众', 'Audience'),
    text('故事结构', 'Story structure'),
    text('叙事视角', 'Point of view'),
    text('篇幅', 'Length'),
  ]
  const previous = NOVEL_CONFIG_FIELDS
    .slice(0, Math.max(0, NOVEL_CONFIG_FIELDS.findIndex(item => item.key === field)))
    .filter(item => item.key !== 'goldenFinger' || isGoldenFingerEnabled(config))
    .map(item => text(item.labels[0], item.labels[1]))
  return [...basics, ...previous].join(' · ')
}

/** 「补齐设定」：找到第一个启用且为空的字段；点击后交给主助手补全。 */
export function resolveFillGapsAction(config: NovelConfig): FillGapsAction {
  const next = NOVEL_CONFIG_FIELDS.find(item => (
    (item.key !== 'goldenFinger' || isGoldenFingerEnabled(config))
    && !String(config[item.key] ?? '').trim()
  ))
  if (next) return { kind: 'handoff', field: next.key }
  if (!String(config.referenceWorks ?? '').trim()) return { kind: 'manual-reference' }
  return { kind: 'complete' }
}
