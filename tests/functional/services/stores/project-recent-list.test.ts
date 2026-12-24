import { beforeEach, describe, expect, it, vi } from 'vitest'

import { useProjectStore } from '../../../../src/stores/project-store'

const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }))

vi.mock('../../../../src/services/ipc-client', () => ({
  ipc: {
    invoke,
    invokeWithProjectSession: (_context: unknown, channel: string, ...args: unknown[]) => (
      invoke(channel, ...args)
    ),
  },
}))

const recentProject = {
  name: '你还有这本事啊？',
  path: 'D:\\novel_document\\你还有这本事啊？',
  updatedAt: '2026-12-20T15:36:07.689Z',
}

describe('最近项目列表读取', () => {
  beforeEach(() => {
    invoke.mockReset()
    useProjectStore.setState({
      recentProjects: [recentProject],
      projectTabs: [recentProject],
      projectTabsReady: true,
    })
  })

  it('启动后能把磁盘上的最近项目读进列表', async () => {
    invoke.mockResolvedValueOnce([recentProject])

    await useProjectStore.getState().loadRecentProjects()

    expect(invoke).toHaveBeenCalledWith('project:recent-list')
    expect(useProjectStore.getState().recentProjects).toEqual([recentProject])
    expect(useProjectStore.getState().projectTabs).toEqual([recentProject])
    expect(useProjectStore.getState().projectTabsReady).toBe(true)
  })

  it('第一次读到最近项目时，标题栏标签也一起列出来', async () => {
    useProjectStore.setState({ recentProjects: [], projectTabs: [], projectTabsReady: false })
    invoke.mockResolvedValueOnce([recentProject])

    await useProjectStore.getState().loadRecentProjects()

    expect(useProjectStore.getState().recentProjects).toEqual([recentProject])
    expect(useProjectStore.getState().projectTabs).toEqual([recentProject])
  })

  it('读取失败时保留已经显示的最近项目，而不是把列表清空', async () => {
    invoke.mockRejectedValueOnce(new Error('recent list unavailable'))

    await useProjectStore.getState().loadRecentProjects()

    expect(useProjectStore.getState().recentProjects).toEqual([recentProject])
    expect(useProjectStore.getState().projectTabs).toEqual([recentProject])
  })
})
