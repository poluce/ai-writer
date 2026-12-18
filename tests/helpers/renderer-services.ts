import {
  installRendererServices,
  isRendererServicesInstalled,
} from '../../src/services/ports/renderer-services'

let disposeInstalledServices: (() => void) | null = null

/**
 * 测试 bootstrap 使用生产组合根构建真实 RendererServices；动态 import 确保
 * 测试文件的 vi.mock 先完成注册，不会在这里抢先加载真实传输层。
 */
export async function installDefaultTestRendererServices(): Promise<void> {
  // 上一个 setup hook 若在动态 import 完成前超时，安装仍可能稍后落地；
  // 此时复用已安装的真实组合，避免后续测试级联报“重复安装”。
  if (isRendererServicesInstalled()) return
  const { createRendererServices } = await import('../../src/application/create-renderer-services')
  disposeInstalledServices = installRendererServices(createRendererServices())
}

export function disposeDefaultTestRendererServices(): void {
  disposeInstalledServices?.()
  disposeInstalledServices = null
}

/**
 * 少数测试需要局部 fake 端口（例如模拟生命周期钩子）。替换成
 * “真实组合根 + 局部覆盖”，仍经过同一套完整校验与自动清理。
 */
export async function replaceTestRendererServices(
  overrides: Partial<import('../../src/services/ports/renderer-services').RendererServices>,
): Promise<void> {
  disposeDefaultTestRendererServices()
  const { createRendererServices } = await import('../../src/application/create-renderer-services')
  disposeInstalledServices = installRendererServices({ ...createRendererServices(), ...overrides })
}
