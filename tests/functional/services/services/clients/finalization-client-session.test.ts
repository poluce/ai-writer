import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { retryFinalizationPublication } from '../../../../../src/services/clients/finalization-client'
import { setActiveProjectSessionContext } from '../../../../../src/shared/project-session-context'

const invoke = vi.fn()
const frozenSession = {
  projectId: 'project-a',
  projectPath: 'C:\\NovelA',
}

beforeEach(() => {
  invoke.mockReset()
  invoke.mockResolvedValue({ success: true, committed: true })
  vi.stubGlobal('window', { velaAPI: { invoke } })
  setActiveProjectSessionContext(frozenSession)
})

afterEach(() => {
  setActiveProjectSessionContext(null)
  vi.unstubAllGlobals()
})

describe('retryFinalizationPublication', () => {
  it('sends the caller-frozen session instead of recapturing one later', async () => {
    await retryFinalizationPublication('finalization-1', frozenSession)

    expect(invoke).toHaveBeenCalledWith(
      'finalization:retry',
      'finalization-1',
      frozenSession,
    )
  })
})
