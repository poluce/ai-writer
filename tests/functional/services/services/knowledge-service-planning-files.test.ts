import { beforeEach, describe, expect, it, vi } from 'vitest'

const { invoke } = vi.hoisted(() => ({
  invoke: vi.fn(),
}))

vi.mock('../../../../src/services/ipc-client', () => ({
  ipc: { invoke },
}))

import { selectPlanningMaterials } from '../../../../src/services/knowledge-service'

describe('planning material file selection', () => {
  beforeEach(() => {
    invoke.mockReset()
  })

  it('reads only files explicitly granted by the file picker', async () => {
    invoke
      .mockResolvedValueOnce([{ grantId: 'grant-1', displayName: '设定.md' }])
      .mockResolvedValueOnce({ success: true, content: '# 角色\n林晓：主角' })

    await expect(selectPlanningMaterials()).resolves.toEqual([
      { fileName: '设定.md', text: '# 角色\n林晓：主角' },
    ])
    expect(invoke).toHaveBeenNthCalledWith(1, 'dialog:select-knowledge-files')
    expect(invoke).toHaveBeenNthCalledWith(2, 'fs:grant-read-file', 'grant-1')
  })

})
