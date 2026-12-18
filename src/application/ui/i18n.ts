/**
 * 渲染层界面语言适配核心。
 *
 * 组件与 hooks 通过它读取当前语言、订阅语言变化并获取本地化函数，
 * 不直接依赖具体状态仓库实现。适配器仍复用 locale-store 的单一状态源，
 * 因此现有测试直接调用 `useLocaleStore.setState({ locale })` 即可驱动界面。
 */

import { useLocaleStore, type LocaleState } from '../../stores/locale-store'

export type { LocaleState }

/** 组件内联双语文案函数（与 locale-store 的 `text` 完全同型）。 */
export type I18nText = LocaleState['text']

/** 词典键翻译函数（与 locale-store 的 `t` 完全同型）。 */
export type I18nTranslate = LocaleState['t']

/** 当前界面语言标识。 */
export type I18nLocale = LocaleState['locale']

/**
 * 订阅界面语言状态。
 *
 * 返回完整的 locale 状态；`t` / `text` 的读取函数由仓库在语言变化时刷新，
 * 与服务端渲染和真实浏览器渲染下的既有行为保持一致。
 */
export function useI18n(): LocaleState {
  return useLocaleStore()
}

/**
 * 读取当前语言快照，用于非组件代码（事件回调、工具函数、异步动作）中
 * 按调用时语言生成本地化文案或错误信息。组件渲染期应使用 `useI18n()`。
 */
export function getI18nState(): LocaleState {
  return useLocaleStore.getState()
}
