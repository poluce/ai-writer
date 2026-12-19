import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { ProjectSessionContext } from '../../../../src/shared/ipc-channels'
import { ipc } from '../../../../src/services/ipc-client'
import { readCoreContent, writeCoreContent } from '../../../../src/services/vela-protocol'

vi.mock('../../../../src/services/ipc-client', () => ({
  ipc: {
    invokeWithProjectSession: vi.fn(),
  },
}))

const projectSession: ProjectSessionContext = {
  projectId: 'roster-contract-project',
  projectPath: 'C:/projects/roster-contract',
}

describe('vela 核心角色名册的数据边界', () => {
  beforeEach(() => {
    vi.mocked(ipc.invokeWithProjectSession).mockReset()
  })

  it('reads the ready deterministic roster projection instead of project-core charactersArch', async () => {
    vi.mocked(ipc.invokeWithProjectSession).mockResolvedValueOnce({
      status: 'ready',
      renderedMarkdown: '# 角色图谱\n\n## 主角：陆舟',
      legacyMarkdown: '不应读取的旧投影',
    } as never)

    await expect(readCoreContent('vela://core/characters', projectSession))
      .resolves.toBe('# 角色图谱\n\n## 主角：陆舟')
    expect(ipc.invokeWithProjectSession).toHaveBeenCalledExactlyOnceWith(
      projectSession,
      'db:character-roster-read',
      projectSession.projectPath,
    )
  })

  it('only exposes preserved legacy evidence while the roster is not ready', async () => {
    vi.mocked(ipc.invokeWithProjectSession).mockResolvedValueOnce({
      status: 'legacy_repair_required',
      renderedMarkdown: '',
      legacyMarkdown: '旧角色图谱原文，供作者复制或显式修复。',
    } as never)

    await expect(readCoreContent('vela://core/characters', projectSession))
      .resolves.toBe('旧角色图谱原文，供作者复制或显式修复。')
    expect(vi.mocked(ipc.invokeWithProjectSession).mock.calls.map(([, channel]) => channel))
      .toEqual(['db:character-roster-read'])
  })

  it('拒绝直接写入角色投影的请求，不进入项目核心数据的进程间通信处理', async () => {
    await expect(writeCoreContent('vela://core/characters', '不能直接覆盖', projectSession))
      .resolves.toBe(false)
    expect(ipc.invokeWithProjectSession).not.toHaveBeenCalled()
  })
})
