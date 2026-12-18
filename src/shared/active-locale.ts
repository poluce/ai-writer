import { resolveLocale } from '../i18n/core'
import type { Locale } from '../i18n/types'

/**
 * 界面语言的只读快照登记处。
 *
 * locale-store 仍是唯一状态源：它在创建与每次 locale 变化时把当前语言投影到
 * 这里。需要按当前界面语言生成文案的 store（project/workflow/agent）读取快照，
 * 而不是静态依赖 locale-store 本体；订阅 UI 刷新仍应使用 useLocaleStore / useI18n。
 *
 * 初始值复现 locale-store 首次创建时的系统语言解析，避免仅有默认语言场景的
 * 行为变化；测试或应用加载 locale-store 后立即由 store 投影覆盖。
 */
let activeLocale: Locale = resolveLocale(globalThis.navigator?.language)

export function setActiveLocale(locale: Locale): void {
  activeLocale = locale
}

export function readActiveLocale(): Locale {
  return activeLocale
}
