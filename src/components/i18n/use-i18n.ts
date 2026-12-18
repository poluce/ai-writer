/**
 * 组件侧界面语言适配入口。
 *
 * 适配核心位于应用层 `src/application/ui/i18n.ts`，这里仅做稳定重导出，
 * 让组件统一从 `components/i18n` 读取语言状态与本地化函数，而不直接
 * 依赖具体状态仓库；测试仍可通过语言仓库的 setState 驱动界面。
 */

export { getI18nState, useI18n } from '../../application/ui/i18n'
export type { I18nLocale, I18nText, I18nTranslate, LocaleState } from '../../application/ui/i18n'
