import { describe, expect, it, vi } from 'vitest'

import type { ModelProfile } from '../../../../../src/shared/ipc-channels'
import {
  createGenerationHarness,
  type CompletionPort,
  type DefaultModelSnapshot,
} from '../../../../../src/services/generation/generation-harness'

function model(overrides: Partial<ModelProfile> = {}): ModelProfile {
  return {
    id: 'model-a',
    name: 'Model A',
    provider: 'custom',
    protocol: 'openai',
    modelName: 'model-a-v1',
    apiKey: 'test-only-key',
    baseUrl: 'https://provider-a.example/v1',
    temperature: 0.6,
    maxTokens: 4096,
    purposes: ['generation'],
    ...overrides,
  }
}

function task() {
  return {
    purpose: 'chapter-draft',
    output: 'visible-text' as const,
    messages: [
      { role: 'system' as const, content: 'Write a complete chapter.' },
      { role: 'user' as const, content: 'Begin.' },
    ],
  }
}

describe('GenerationHarness', () => {
  it('freezes the default model id, configuration revision, and endpoint for the whole session', async () => {
    let current: DefaultModelSnapshot = {
      revision: 'revision-a',
      model: model(),
    }
    const complete = vi.fn<CompletionPort['complete']>().mockResolvedValue({
      content: 'complete chapter',
      finishReason: 'stop',
    })
    const harness = createGenerationHarness({
      modelSource: { snapshotDefaultModel: () => current },
      completionPort: { complete },
    })
    const session = harness.openSession()

    current.model.modelName = 'mutated-same-id'
    current.model.baseUrl = 'https://mutated.example/v1'
    current = {
      revision: 'revision-b',
      model: model({ id: 'model-b', modelName: 'model-b-v1' }),
    }

    const outcome = await session.complete(task())

    expect(outcome.status).toBe('completed')
    expect(outcome.receipt.model).toEqual({
      id: 'model-a',
      configurationRevision: 'revision-a',
      endpointFingerprint: 'openai|custom|https://provider-a.example/v1|model-a-v1',
    })
    expect(complete).toHaveBeenCalledOnce()
    expect(complete.mock.calls[0]?.[0]).not.toHaveProperty('model')
    expect(complete.mock.calls[0]?.[0].modelId).toBe('model-a')
  })

  it('does not independently resolve provider facts in the renderer fallback', async () => {
    let current: DefaultModelSnapshot = {
      revision: 'official',
      model: model({
        provider: 'xai',
        protocol: 'openai',
        modelName: 'grok-4.5',
        baseUrl: 'https://api.x.ai/v1',
        maxTokens: 8192,
      }),
    }
    const complete = vi.fn<CompletionPort['complete']>().mockResolvedValue({
      content: 'complete',
      finishReason: 'stop',
    })
    const harness = createGenerationHarness({
      modelSource: { snapshotDefaultModel: () => current },
      completionPort: { complete },
    })

    const official = await harness.openSession().complete(task())
    expect(official.receipt.capabilities).toMatchObject({
      contextWindowTokens: null,
      maxOutputTokens: 8192,
      source: {
        contextWindowTokens: 'unknown',
        maxOutputTokens: 'legacy-profile',
        featureFlags: 'unknown',
      },
    })

    for (const changedIdentity of [
      { baseUrl: 'https://proxy.example/v1' },
      { baseUrl: 'https://api.x.ai/v1?tenant=other' },
      { modelName: 'grok-4.5-latest' },
      { protocol: 'gemini' as const },
    ]) {
      current = {
        revision: JSON.stringify(changedIdentity),
        model: model({
          provider: 'xai',
          protocol: 'openai',
          modelName: 'grok-4.5',
          baseUrl: 'https://api.x.ai/v1',
          maxTokens: 8192,
          ...changedIdentity,
        }),
      }
      const outcome = await harness.openSession().complete(task())
      expect(outcome.receipt.capabilities).toMatchObject({
        contextWindowTokens: null,
        source: { contextWindowTokens: 'unknown' },
      })
    }
  })

  it('falls back to the legacy profile maxTokens when resolved capabilities are absent', async () => {
    const complete = vi.fn<CompletionPort['complete']>().mockResolvedValue({
      content: 'complete',
      finishReason: 'stop',
    })
    const harness = createGenerationHarness({
      modelSource: {
        snapshotDefaultModel: () => ({
          revision: 'explicit-unknown-context',
          model: model({
            maxTokens: 99_999,
            capabilities: {
              contextWindowTokens: null,
              maxOutputTokens: 2048,
              reasoning: false,
              structuredOutput: false,
              usage: true,
            },
          }),
        }),
      },
      completionPort: { complete },
    })

    const outcome = await harness.openSession().complete({
      ...task(),
      messages: [
        { role: 'system', content: 'Write.' },
        { role: 'user', content: 'x'.repeat(12_000) },
      ],
    })

    expect(outcome.status).toBe('completed')
    expect(outcome.receipt.capabilities).toMatchObject({
      contextWindowTokens: null,
      maxOutputTokens: 99_999,
      reasoning: null,
      structuredOutput: null,
      usage: null,
      source: {
        contextWindowTokens: 'unknown',
        maxOutputTokens: 'legacy-profile',
        featureFlags: 'unknown',
      },
    })
    expect(complete.mock.calls[0]?.[0].plan).toMatchObject({
      contextWindowTokens: null,
      maxOutputTokens: 99_999,
    })
  })

  it('uses explicitly resolved capability evidence supplied by the model source', async () => {
    const complete = vi.fn<CompletionPort['complete']>().mockResolvedValue({
      content: 'complete',
      finishReason: 'stop',
    })
    const harness = createGenerationHarness({
      modelSource: {
        snapshotDefaultModel: () => ({
          revision: 'forged-capability-revision',
          model: model(),
          resolvedCapabilities: {
            contextWindowTokens: 1_000_000,
            maxOutputTokens: 384_000,
            reasoning: true,
            structuredOutput: true,
            usage: true,
            source: {
              contextWindowTokens: 'verified-provider-preset',
              maxOutputTokens: 'verified-provider-preset',
              featureFlags: 'verified-provider-preset',
            },
          },
        }),
      },
      completionPort: { complete },
    })

    const outcome = await harness.openSession().complete(task())
    expect(outcome.receipt.capabilities).toMatchObject({
      contextWindowTokens: 1_000_000,
      maxOutputTokens: 384_000,
      reasoning: true,
      structuredOutput: true,
      usage: true,
      source: {
        contextWindowTokens: 'verified-provider-preset',
        maxOutputTokens: 'verified-provider-preset',
        featureFlags: 'verified-provider-preset',
      },
    })
    expect(complete.mock.calls[0]?.[0].plan.maxOutputTokens).toBe(384_000)
  })

  it('uses the model maximum output for every physical request', async () => {
    const complete = vi.fn<CompletionPort['complete']>()
      .mockResolvedValueOnce({ content: 'first batch', finishReason: 'length' })
      .mockResolvedValueOnce({ content: 'continued batch', finishReason: 'stop' })
    const harness = createGenerationHarness({
      modelSource: {
        snapshotDefaultModel: () => ({
          revision: 'large-context-model',
          model: model({
            maxTokens: 128_000,
            capabilities: {
              contextWindowTokens: 384_000,
              maxOutputTokens: 128_000,
              reasoning: false,
              structuredOutput: true,
              usage: true,
            },
          }),
        }),
      },
      completionPort: { complete },
    })
    const session = harness.openSession()
    const fiveChapterDirectoryTask = {
      ...task(),
      purpose: 'five-chapter-directory',
      messages: [{ role: 'user' as const, content: 'Generate a structured directory for chapters 1 through 5.' }],
    }

    const first = await session.complete(fiveChapterDirectoryTask)
    const second = await session.complete(fiveChapterDirectoryTask)

    expect(first).toMatchObject({
      status: 'incomplete',
      finishReason: 'length',
      receipt: {
        purpose: 'five-chapter-directory',
        requestedOutputTokens: 128_000,
      },
    })
    expect(second.receipt.requestedOutputTokens).toBe(128_000)
    expect(complete.mock.calls.map(([request]) => request.plan.maxOutputTokens)).toEqual([128_000, 128_000])
  })

  it('counts a known mixed-language sample as UTF-8 bytes and rejects it before a fake provider attempt', async () => {
    const complete = vi.fn<CompletionPort['complete']>().mockResolvedValue({
      content: 'unused',
      finishReason: 'stop',
    })
    const diagnostic = vi.spyOn(console, 'info').mockImplementation(() => {})
    const harness = createGenerationHarness({
      modelSource: {
        snapshotDefaultModel: () => ({ revision: 'revision-a', model: model() }),
      },
      completionPort: { complete },
    })
    const session = harness.openSession()
    const mixedText = 'A中🙂'

    await expect(session.complete({
      purpose: 'known-utf8-preflight',
      output: 'structured-data',
      messages: [{ role: 'user', content: mixedText }],
      promptBudget: {
        limitUtf8Bytes: 7,
        sections: [{ sectionName: 'step-guidance', messageIndex: 0, finalText: mixedText }],
      },
    })).rejects.toMatchObject({
      name: 'PromptBudgetExceededError',
      code: 'PROMPT_BUDGET_EXHAUSTED',
      report: {
        totalUtf8Bytes: 8,
        limitUtf8Bytes: 7,
        contextWindowTokens: null,
        estimatedInputTokens: 3,
        reservedOutputTokens: 4096,
        sections: [{ sectionName: 'step-guidance', utf8Bytes: 8 }],
        modelId: 'model-a',
        errorCode: 'PROMPT_BUDGET_EXHAUSTED',
      },
    })
    expect(complete).not.toHaveBeenCalled()
    expect(diagnostic).toHaveBeenCalledWith('[GenerationPromptBudget]', {
      totalUtf8Bytes: 8,
      limitUtf8Bytes: 7,
      contextWindowTokens: null,
      estimatedInputTokens: 3,
      reservedOutputTokens: 4096,
      sections: [{ sectionName: 'step-guidance', utf8Bytes: 8 }],
      modelId: 'model-a',
      errorCode: 'PROMPT_BUDGET_EXHAUSTED',
    })

    const recovered = await session.complete(task())
    expect(recovered.receipt.requestedOutputTokens).toBe(4096)
    expect(complete).toHaveBeenCalledOnce()
    diagnostic.mockRestore()
  })

  it.each([
    ['repair-contract', 'c'.repeat(32_769), 'candidate'],
    ['repair-candidate', 'contract', 'd'.repeat(32_769)],
  ] as const)('enforces the protected %s byte limit before a provider attempt', async (
    oversizedSection,
    repairContract,
    repairCandidate,
  ) => {
    const complete = vi.fn<CompletionPort['complete']>().mockResolvedValue({
      content: '{"ok":true}',
      finishReason: 'stop',
    })
    const diagnostic = vi.spyOn(console, 'info').mockImplementation(() => undefined)
    const harness = createGenerationHarness({
      modelSource: {
        snapshotDefaultModel: () => ({ revision: 'section-limit', model: model() }),
      },
      completionPort: { complete },
    })
    const userMessage = `${repairContract}\n${repairCandidate}`

    let failure: unknown
    try {
      await harness.openSession().complete({
        purpose: 'section-limit-preflight',
        output: 'structured-data',
        messages: [{ role: 'user', content: userMessage }],
        promptBudget: {
          limitUtf8Bytes: 70_000,
          sections: [
            {
              sectionName: 'repair-contract',
              messageIndex: 0,
              finalText: repairContract,
              limitUtf8Bytes: 32_768,
            },
            {
              sectionName: 'repair-candidate',
              messageIndex: 0,
              finalText: repairCandidate,
              limitUtf8Bytes: 32_768,
            },
          ],
        },
      })
    } catch (error) {
      failure = error
    } finally {
      diagnostic.mockRestore()
    }

    expect(failure).toMatchObject({
      name: 'PromptBudgetExceededError',
      code: 'PROMPT_BUDGET_EXHAUSTED',
      report: {
        errorCode: 'PROMPT_BUDGET_EXHAUSTED',
        sections: expect.arrayContaining([
          { sectionName: oversizedSection, utf8Bytes: 32_769 },
        ]),
      },
    })
    expect(complete).not.toHaveBeenCalled()
    expect(failure).not.toHaveProperty('receipt')
  })

  it('reports a protected byte overflow before any physical attempt', async () => {
    const complete = vi.fn<CompletionPort['complete']>().mockResolvedValue({
      content: 'recovered',
      finishReason: 'stop',
    })
    const diagnostic = vi.spyOn(console, 'info').mockImplementation(() => undefined)
    const harness = createGenerationHarness({
      modelSource: {
        snapshotDefaultModel: () => ({
          revision: 'small-context',
          model: model({ maxTokens: 100 }),

          endpointFingerprint: 'small-context-endpoint',
          resolvedCapabilities: {
            contextWindowTokens: 600,
            maxOutputTokens: 100,
            reasoning: false,
            structuredOutput: true,
            usage: true,
            source: {
              contextWindowTokens: 'verified-provider-preset',
              maxOutputTokens: 'verified-provider-preset',
              featureFlags: 'verified-provider-preset',
            },
          },
        }),
      },
      completionPort: { complete },
    })
    const session = harness.openSession()
    const oversized = 'x'.repeat(100)

    await expect(session.complete({
      purpose: 'double-budget-overflow',
      output: 'structured-data',
      messages: [{ role: 'user', content: oversized }],
      promptBudget: {
        limitUtf8Bytes: 99,
        sections: [{ sectionName: 'global-guidance', messageIndex: 0, finalText: oversized }],
      },
    })).rejects.toMatchObject({
      name: 'PromptBudgetExceededError',
      code: 'PROMPT_BUDGET_EXHAUSTED',
      report: {
        totalUtf8Bytes: 100,
        limitUtf8Bytes: 99,
        contextWindowTokens: 600,
        estimatedInputTokens: 35,
        reservedOutputTokens: 100,
        sections: [{ sectionName: 'global-guidance', utf8Bytes: 100 }],
      },
    })
    expect(complete).not.toHaveBeenCalled()

    const contextOnlyText = 'x'.repeat(300)
    const recovered = await session.complete({
      purpose: 'after-byte-overflow',
      output: 'structured-data',
      messages: [{ role: 'user', content: contextOnlyText }],
      promptBudget: {
        limitUtf8Bytes: 500,
        sections: [{ sectionName: 'global-guidance', messageIndex: 0, finalText: contextOnlyText }],
      },
    })
    expect(recovered.receipt.requestedOutputTokens).toBe(100)
    expect(complete).toHaveBeenCalledOnce()
    diagnostic.mockRestore()
  })

  it('sends an in-budget protected author section unchanged and records only its size in the receipt', async () => {
    const complete = vi.fn<CompletionPort['complete']>().mockResolvedValue({
      content: '{"ok":true}',
      finishReason: 'stop',
    })
    const diagnostic = vi.spyOn(console, 'info').mockImplementation(() => {})
    const harness = createGenerationHarness({
      modelSource: {
        snapshotDefaultModel: () => ({ revision: 'revision-a', model: model() }),
      },
      completionPort: { complete },
    })
    const authorGuidance = 'Keep this 完整 guidance unchanged.'

    const outcome = await harness.openSession().complete({
      purpose: 'protected-guidance',
      output: 'structured-data',
      messages: [{ role: 'user', content: authorGuidance }],
      promptBudget: {
        limitUtf8Bytes: 128,
        sections: [{ sectionName: 'global-guidance', messageIndex: 0, finalText: authorGuidance }],
      },
    })

    expect(complete.mock.calls[0]?.[0].messages[0]?.content).toBe(authorGuidance)
    expect(outcome.receipt.promptBudget).toEqual({
      totalUtf8Bytes: 36,
      limitUtf8Bytes: 128,
      contextWindowTokens: null,
      estimatedInputTokens: 14,
      reservedOutputTokens: 4096,
      sections: [{ sectionName: 'global-guidance', utf8Bytes: 36 }],
      modelId: 'model-a',
      errorCode: 'OK',
    })
    expect(JSON.stringify(outcome.receipt)).not.toContain(authorGuidance)
    expect(JSON.stringify(diagnostic.mock.calls)).not.toContain(authorGuidance)
    diagnostic.mockRestore()
  })

  it('does not classify a creative response without finishReason as completed', async () => {
    const complete = vi.fn<CompletionPort['complete']>().mockResolvedValue({
      content: 'looks complete but has no provider terminal evidence',
    })
    const harness = createGenerationHarness({
      modelSource: {
        snapshotDefaultModel: () => ({ revision: 'revision-a', model: model() }),
      },
      completionPort: { complete },
    })

    const outcome = await harness.openSession().complete(task())

    expect(outcome).toMatchObject({
      status: 'incomplete',
      finishReason: 'unknown',
      receipt: { finishReason: 'unknown' },
    })
  })

  it('does not let a caller override the physical plan after the session resolves it', async () => {
    const complete = vi.fn<CompletionPort['complete']>().mockResolvedValue({
      content: 'complete',
      finishReason: 'stop',
    })
    const harness = createGenerationHarness({
      modelSource: {
        snapshotDefaultModel: () => ({ revision: 'revision-a', model: model() }),
      },
      completionPort: { complete },
    })
    const taskWithPhysicalOverride = {
      ...task(),
      maxTokens: 1,
      plan: { maxOutputTokens: 1 },
    }

    // @ts-expect-error Generation callers may describe intent, never physical request controls.
    const outcome = await harness.openSession().complete(taskWithPhysicalOverride)

    expect(outcome.status).toBe('completed')
    expect(complete.mock.calls[0]?.[0].plan).toMatchObject({ maxOutputTokens: 4096 })
    expect(Object.isFrozen(complete.mock.calls[0]?.[0].plan)).toBe(true)
  })

  it('exposes a redacted attempt receipt for failed physical requests', async () => {
    const complete = vi.fn<CompletionPort['complete']>()
      .mockRejectedValueOnce(new Error('provider unavailable: test-only-key'))
      .mockResolvedValueOnce({ content: 'complete', finishReason: 'stop' })
    const harness = createGenerationHarness({
      modelSource: {
        snapshotDefaultModel: () => ({ revision: 'revision-a', model: model() }),
      },
      completionPort: { complete },
    })
    const session = harness.openSession()

    let failure: unknown
    try {
      await session.complete(task())
    } catch (error) {
      failure = error
    }
    expect(failure).toMatchObject({
      name: 'GenerationAttemptError',
      code: 'PROVIDER_REQUEST_FAILED',
      receipt: {
        finishReason: 'error',
        requestedOutputTokens: 4096,
      },
    })
    expect((failure as Error).cause).toBeUndefined()
    expect(String(failure)).not.toContain('test-only-key')

    const recovered = await session.complete(task())
    expect(recovered.receipt.requestedOutputTokens).toBe(4096)
    expect(complete.mock.calls[1]?.[0].plan.maxOutputTokens).toBe(4096)
    expect(JSON.stringify(recovered.receipt)).not.toContain('test-only-key')
  })

  it('cancels an in-flight physical request while preserving its charged attempt receipt', async () => {
    let providerSignal: AbortSignal | undefined
    const complete = vi.fn<CompletionPort['complete']>().mockImplementation(request => {
      providerSignal = request.signal
      return new Promise((_resolve, reject) => {
        request.signal.addEventListener('abort', () => reject(new Error('adapter aborted')), { once: true })
      })
    })
    const harness = createGenerationHarness({
      modelSource: {
        snapshotDefaultModel: () => ({ revision: 'revision-a', model: model() }),
      },
      completionPort: { complete },
    })
    const cancellation = new AbortController()

    const pending = harness.openSession().complete(task(), { signal: cancellation.signal })
    cancellation.abort()

    await expect(pending).rejects.toMatchObject({
      name: 'GenerationAttemptError',
      code: 'CANCELLED',
      receipt: {
        finishReason: 'cancelled',
        requestedOutputTokens: 4096,
      },
    })
    expect(providerSignal?.aborted).toBe(true)
  })

  it('does not charge a physical attempt when cancellation already exists before planning', async () => {
    const complete = vi.fn<CompletionPort['complete']>()
    const harness = createGenerationHarness({
      modelSource: {
        snapshotDefaultModel: () => ({ revision: 'revision-a', model: model() }),
      },
      completionPort: { complete },
    })
    const cancellation = new AbortController()
    cancellation.abort()

    await expect(harness.openSession().complete(task(), { signal: cancellation.signal }))
      .rejects.toMatchObject({ code: 'CANCELLED' })
    expect(complete).not.toHaveBeenCalled()
  })

  it('never copies endpoint credentials into the observable model fingerprint', async () => {
    const complete = vi.fn<CompletionPort['complete']>().mockResolvedValue({
      content: 'complete',
      finishReason: 'stop',
    })
    const harness = createGenerationHarness({
      modelSource: {
        snapshotDefaultModel: () => ({
          revision: 'revision-a',
          model: model({
            baseUrl: 'https://account:base-url-secret@provider-a.example/v1?api_key=query-secret',
          }),
        }),
      },
      completionPort: { complete },
    })

    const outcome = await harness.openSession().complete(task())
    const fingerprint = outcome.receipt.model.endpointFingerprint

    expect(fingerprint).not.toContain('base-url-secret')
    expect(fingerprint).not.toContain('query-secret')
    expect(fingerprint).toContain('provider-a.example/v1')
  })

  it('dynamically expands prompt budget limit to match modern model context window without early client-side fuse', async () => {
    const complete = vi.fn<CompletionPort['complete']>().mockResolvedValue({
      content: '{"success": true}',
      finishReason: 'stop',
    })
    const harness = createGenerationHarness({
      modelSource: {
        snapshotDefaultModel: () => ({
          revision: 'modern-large-context',
          model: model({ maxTokens: 4096 }),

          endpointFingerprint: 'modern-context-endpoint',
          resolvedCapabilities: {
            contextWindowTokens: 1_000_000,
            maxOutputTokens: 4096,
            reasoning: true,
            structuredOutput: true,
            usage: true,
            source: {
              contextWindowTokens: 'verified-provider-preset',
              maxOutputTokens: 'verified-provider-preset',
              featureFlags: 'verified-provider-preset',
            },
          },
        }),
      },
      completionPort: { complete },
    })
    const session = harness.openSession()
    // A 42KB prompt that would historically exceed the 32KB client-side limit
    const largePrompt = '测试数据'.repeat(3500)

    const outcome = await session.complete({
      purpose: 'modern-large-prompt',
      output: 'structured-data',
      messages: [{ role: 'user', content: largePrompt }],
      promptBudget: {
        limitUtf8Bytes: 32_768, // Legacy 32KB policy limit
        sections: [{ sectionName: 'story-premise', messageIndex: 0, finalText: largePrompt }],
      },
    })

    expect(outcome.status).toBe('completed')
    expect(complete).toHaveBeenCalledOnce()
    expect(outcome.receipt.promptBudget?.errorCode).toBe('OK')
    expect(outcome.receipt.promptBudget?.limitUtf8Bytes).toBeGreaterThan(42_000)
  })
})
