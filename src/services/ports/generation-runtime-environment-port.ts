import type { GenerationRuntimeEnvironment } from '../generation/generation-runtime'

/**
 * services 层的生成运行时不读取 Zustand store；渲染侧具体模型/项目环境由
 * application/generation/renderer-environment.ts 在组合根注册。
 */
export type GenerationRuntimeEnvironmentProvider = () => GenerationRuntimeEnvironment

let provider: GenerationRuntimeEnvironmentProvider | null = null

export function registerGenerationRuntimeEnvironmentProvider(
  next: GenerationRuntimeEnvironmentProvider,
): () => void {
  provider = next
  return () => {
    if (provider === next) provider = null
  }
}

export function getGenerationRuntimeEnvironment(): GenerationRuntimeEnvironment {
  if (!provider) throw new Error('Generation runtime environment has not been registered.')
  return provider()
}
