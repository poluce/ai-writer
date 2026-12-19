/**
 * 界面显示功能测试的浏览器测量辅助。
 *
 * 只从真实渲染结果读取数据：computed style、布局盒与浏览器动画状态。
 * 不读取源码文本，也不依赖组件内部类名或 DOM 结构。
 */

export interface Rgb {
  r: number
  g: number
  b: number
}

export interface RgbaColor extends Rgb {
  a: number
}

function parseAlpha(raw: string | undefined): number {
  if (!raw) return 1
  const value = raw.endsWith('%') ? Number.parseFloat(raw) / 100 : Number.parseFloat(raw)
  if (!Number.isFinite(value)) throw new Error(`无法解析颜色透明度: ${raw}`)
  return Math.min(1, Math.max(0, value))
}

/** 解析浏览器 computed style 可能返回的 rgb()/rgba()/color(srgb ...) 形式。 */
export function parseCssColor(value: string): RgbaColor {
  const trimmed = value.trim()
  const srgb = /^color\(srgb\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)(?:\s*\/\s*([\d.]+%?))?\)$/.exec(trimmed)
  if (srgb) {
    return {
      r: Number.parseFloat(srgb[1]) * 255,
      g: Number.parseFloat(srgb[2]) * 255,
      b: Number.parseFloat(srgb[3]) * 255,
      a: parseAlpha(srgb[4]),
    }
  }
  const rgba = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/.exec(trimmed)
  if (rgba) {
    return {
      r: Number.parseFloat(rgba[1]),
      g: Number.parseFloat(rgba[2]),
      b: Number.parseFloat(rgba[3]),
      a: parseAlpha(rgba[4]),
    }
  }
  throw new Error(`无法解析浏览器颜色: ${value}`)
}

export function relativeLuminance(color: Rgb): number {
  const [red, green, blue] = [color.r, color.g, color.b].map((channel) => {
    const value = channel / 255
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue
}

/** WCAG 对比度。前景与背景都必须是不透明色；半透明层请先用 effectiveBackground 合成。 */
export function contrastRatio(foreground: string | Rgb, background: string | Rgb): number {
  const fg = typeof foreground === 'string' ? parseCssColor(foreground) : foreground
  const bg = typeof background === 'string' ? parseCssColor(background) : background
  const fgAlpha = (fg as Partial<RgbaColor>).a ?? 1
  const bgAlpha = (bg as Partial<RgbaColor>).a ?? 1
  if (fgAlpha < 1 || bgAlpha < 1) throw new Error('对比度校验要求先把颜色合成到不透明表面')
  const foregroundLuminance = relativeLuminance(fg)
  const backgroundLuminance = relativeLuminance(bg)
  const lighter = Math.max(foregroundLuminance, backgroundLuminance)
  const darker = Math.min(foregroundLuminance, backgroundLuminance)
  return (lighter + 0.05) / (darker + 0.05)
}

/** 沿祖先链把半透明背景逐层合成到不透明表面，得到元素实际呈现的底色。 */
export function effectiveBackground(element: Element): Rgb {
  const layers: RgbaColor[] = []
  for (let current: Element | null = element; current; current = current.parentElement) {
    const layer = parseCssColor(getComputedStyle(current).backgroundColor)
    if (layer.a <= 0) continue
    layers.push(layer)
    if (layer.a >= 1) break
  }

  let result: Rgb = { r: 255, g: 255, b: 255 }
  for (let index = layers.length - 1; index >= 0; index -= 1) {
    const layer = layers[index]
    result = {
      r: layer.r * layer.a + result.r * (1 - layer.a),
      g: layer.g * layer.a + result.g * (1 - layer.a),
      b: layer.b * layer.a + result.b * (1 - layer.a),
    }
  }
  return result
}

/**
 * 把有限时长的进出场动画直接推进到终态，避免布局测量读到入场中间帧。
 * 无限循环动画（加载旋转、光标闪烁）保持原样，供状态断言检查。
 */
export function finishFiniteAnimations(): void {
  if (typeof document.getAnimations !== 'function') return
  for (const animation of document.getAnimations()) {
    const endTime = animation.effect?.getComputedTiming().endTime
    if (typeof endTime !== 'number' || !Number.isFinite(endTime)) continue
    try {
      animation.finish()
    } catch {
      // 已经结束或被删除的动画不影响显示测量。
    }
  }
}
