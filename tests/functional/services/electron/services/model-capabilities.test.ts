import { describe, expect, it } from 'vitest'

import { resolvePiAiModelCapabilities } from '../../../../../electron/services/model-capabilities'

describe('Pi-AI model capabilities', () => {
  it('reads exact built-in model facts from the Pi-AI registry', () => {
    expect(resolvePiAiModelCapabilities('gemini-2.5-flash-lite', 'gemini')).toEqual({
      contextWindowTokens: 1_048_576,
      maxOutputTokens: 65_536,
      reasoning: true,
      structuredOutput: true,
      usage: true,
      toolCalling: true,
    })
  })

  it('finds a known model through the registry even when the profile provider is custom', () => {
    expect(resolvePiAiModelCapabilities('qwen3.7-plus', 'custom')).toEqual({
      contextWindowTokens: 1_000_000,
      maxOutputTokens: 65_536,
      reasoning: true,
      structuredOutput: true,
      usage: true,
      toolCalling: true,
    })
  })

  it('returns undefined for empty or unknown model names', () => {
    expect(resolvePiAiModelCapabilities('', 'deepseek')).toBeUndefined()
    expect(resolvePiAiModelCapabilities('definitely-unknown-model-xyz', 'custom')).toBeUndefined()
  })
})
