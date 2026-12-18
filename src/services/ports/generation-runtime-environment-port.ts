import type { GenerationRuntimeEnvironment } from '../generation/generation-runtime'
import { getRendererServices } from './renderer-services'

export type { GenerationRuntimeEnvironmentProvider } from './renderer-services'

/**
 * services 层的生成运行时不读取 Zustand store；默认渲染环境由组合根安装。
 */
export function getGenerationRuntimeEnvironment(): GenerationRuntimeEnvironment {
  return getRendererServices().generationRuntimeEnvironment()
}
