import type { ModelProfile } from '../../../../../../src/shared/ipc-channels'
import type { ProviderPreset } from '../../../../../../src/shared/provider-presets'

export function profile(overrides: Partial<ModelProfile> = {}): ModelProfile {
  return {
    id: 'profile-1',
    name: '',
    provider: 'custom',
    protocol: 'openai',
    modelName: 'model-a',
    apiKey: 'key-1',
    baseUrl: 'https://endpoint.invalid/v1',
    temperature: 0.7,
    maxTokens: 4096,
    purposes: ['generation'],
    ...overrides,
  }
}

export function preset(
  overrides: Partial<ProviderPreset> & Pick<ProviderPreset, 'provider'>,
): ProviderPreset {
  return {
    displayName: overrides.provider,
    baseUrl: 'https://preset.invalid/v1',
    protocol: 'openai',
    models: [],
    embeddingModels: [],
    ...overrides,
  }
}
