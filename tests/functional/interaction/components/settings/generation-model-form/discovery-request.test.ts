import { describe, expect, it } from 'vitest'

import type { ModelProfile } from '../../../../../../src/shared/ipc-channels'
import {
  discoveryEndpointSnapshot,
  isCurrentDiscoveryResponse,
} from '../../../../../../src/components/settings/generation-model-form/discovery-request'
import { profile } from './fixtures'

const baseModel = profile({
  id: 'profile-1',
  name: 'Display name is not part of the endpoint identity',
  provider: 'openai',
  protocol: 'openai',
  modelName: 'gpt-4o',
  baseUrl: 'https://endpoint.invalid/v1',
  apiKey: 'key-1',
})

describe('model discovery response guard', () => {
  it('captures only endpoint identity and credentials', () => {
    const snapshot = discoveryEndpointSnapshot(baseModel)
    expect(snapshot).toEqual({
      id: 'profile-1',
      provider: 'openai',
      protocol: 'openai',
      baseUrl: 'https://endpoint.invalid/v1',
      apiKey: 'key-1',
    })
    expect(Object.keys(snapshot).sort()).toEqual([
      'apiKey',
      'baseUrl',
      'id',
      'protocol',
      'provider',
    ])
  })

  it('accepts only the same request revision and endpoint snapshot', () => {
    const current = discoveryEndpointSnapshot(baseModel)
    const request = discoveryEndpointSnapshot({ ...baseModel })
    expect(isCurrentDiscoveryResponse(current, request, 4, 4)).toBe(true)
    expect(isCurrentDiscoveryResponse(current, request, 5, 4)).toBe(false)
    expect(isCurrentDiscoveryResponse(current, request, 4, 5)).toBe(false)

    const changedFields: Array<Partial<ModelProfile>> = [
      { id: 'other-profile' },
      { provider: 'gemini' },
      { protocol: 'gemini' },
      { baseUrl: 'https://other.invalid/v1' },
      { apiKey: 'other-key' },
    ]
    for (const changed of changedFields) {
      const edited = discoveryEndpointSnapshot({ ...baseModel, ...changed })
      expect(isCurrentDiscoveryResponse(edited, request, 4, 4), JSON.stringify(changed)).toBe(false)
      expect(isCurrentDiscoveryResponse(current, edited, 4, 4), JSON.stringify(changed)).toBe(false)
    }
  })

  it('treats endpoint changes that keep other fields intact as stale', () => {
    const request = discoveryEndpointSnapshot(baseModel)
    const editedUrl = discoveryEndpointSnapshot({ ...baseModel, baseUrl: 'https://edited.invalid/v1' })
    expect(isCurrentDiscoveryResponse(editedUrl, request, 4, 4)).toBe(false)
    const unchanged = discoveryEndpointSnapshot({ ...baseModel, baseUrl: baseModel.baseUrl })
    expect(isCurrentDiscoveryResponse(unchanged, request, 4, 4)).toBe(true)
  })
})
