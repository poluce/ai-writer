/**
 * 小说设定页的字段顺序与开关元数据。
 *
 * 字段不再由应用层分段生成；顺序只用于界面展示与“补齐设定”时选择下一个
 * 待补字段，真正的生成与写入交给主助手的 novel_config 工具。
 */

export interface NovelConfigToggleConfig {
  needsGoldenFinger?: boolean
}

export const NOVEL_CONFIG_FIELDS = [
  { key: 'coreOutline', labels: ['核心大纲', 'Core outline'] },
  { key: 'worldSetting', labels: ['世界观 / 初始设定', 'World / initial setting'] },
  { key: 'goldenFinger', labels: ['金手指 / 核心卖点', 'Protagonist advantage / core hook'], toggle: 'needsGoldenFinger' },
  { key: 'protagonistProfile', labels: ['主角人设', 'Protagonist profile'] },
  { key: 'globalGuidance', labels: ['全局写作要求', 'Global writing guidance'] },
  { key: 'writingStyle', labels: ['文风配置', 'Writing style'] },
] as const satisfies readonly {
  key: string
  labels: readonly [string, string]
  toggle?: keyof NovelConfigToggleConfig
}[]

/** 可编辑的设定正文字段；参考作品仍是手填字段，不在此列。 */
export type NovelConfigFieldKey = (typeof NOVEL_CONFIG_FIELDS)[number]['key']

export const NOVEL_CONFIG_FIELD_KEYS: readonly NovelConfigFieldKey[] =
  NOVEL_CONFIG_FIELDS.map(field => field.key)

export function findNovelConfigField(field: NovelConfigFieldKey) {
  return NOVEL_CONFIG_FIELDS.find(item => item.key === field)
}

/** 是否启用金手指字段。缺失视为启用，兼容旧项目。 */
export function isGoldenFingerEnabled(
  config: NovelConfigToggleConfig & { goldenFinger?: string } = {},
): boolean {
  return config.needsGoldenFinger !== false
}

/** 供提示词使用的金手指文本：关闭时视为「无」，避免旧内容继续注入。 */
export function goldenFingerForPrompt(
  config: NovelConfigToggleConfig & { goldenFinger?: string } = {},
): string {
  if (!isGoldenFingerEnabled(config)) return ''
  return (config.goldenFinger ?? '').trim()
}
