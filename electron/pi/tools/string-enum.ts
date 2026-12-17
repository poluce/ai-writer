import { StringEnum as piStringEnum } from '@earendil-works/pi-ai'
import { Type, type TUnsafe } from 'typebox'

/**
 * Pi 1.10 的 `StringEnum` 仍输出供应商兼容的 `{ type: 'string', enum: [...] }`，
 * 但它的返回类型来自 `@earendil-works/pi-schema`，不是 TypeBox 的 schema：
 * 直接放进 `Type.Optional(...)` 时会被 TypeBox 当成必填，且 `~optional` 标记会
 * 泄漏进最终的 JSON Schema。用 `Type.Unsafe` 包一层后，运行时输出保持不变，
 * TypeBox 也能正确推断字面量联合类型与可选修饰。
 */
export function StringEnum<T extends readonly string[]>(
  values: T,
  options?: { description?: string; default?: T[number] },
): TUnsafe<T[number]> {
  return Type.Unsafe<T[number]>(piStringEnum(values, options))
}
