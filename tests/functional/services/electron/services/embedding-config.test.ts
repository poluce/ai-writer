import { describe, expect, it } from 'vitest'

import { embeddingProtocolFor } from '../../../../../electron/services/embedding-config'

describe('embedding protocol compatibility', () => {
  it('uses the OpenAI embeddings endpoint for both OpenAI chat protocols and Gemini embeddings for Gemini', () => {
    expect(embeddingProtocolFor({ protocol: 'openai' })).toBe('openai')
    expect(embeddingProtocolFor({ protocol: 'openai-responses' })).toBe('openai')
    expect(embeddingProtocolFor({ protocol: 'gemini' })).toBe('gemini')
  })

  it('rejects Anthropic Messages models because Anthropic does not provide an embeddings API', () => {
    expect(embeddingProtocolFor({ protocol: 'anthropic' })).toBeNull()
  })
})
