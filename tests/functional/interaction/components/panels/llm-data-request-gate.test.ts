import { describe, expect, it } from 'vitest'

import { LLMDataRequestGate } from '../../../../../src/components/panels/llm-data-request-gate'

describe('LLMDataRequestGate', () => {

  it('rejects an earlier request after a later request begins for the same session', () => {
    const gate = new LLMDataRequestGate()
    const session = {
      projectId: 'novel-A',
      projectPath: 'C:\\Novels\\A',
    }
    const earlier = gate.begin(session)
    gate.begin(session)

    expect(gate.isCurrent(earlier, session)).toBe(false)
  })
})
