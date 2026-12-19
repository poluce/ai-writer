import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  invoke: vi.fn(),
  invokeWithProjectSession: vi.fn(),
  on: vi.fn(),
}))

vi.mock('../../../../../src/services/ipc-client', () => ({
  ipc: {
    invoke: mocks.invoke,
    invokeWithProjectSession: mocks.invokeWithProjectSession,
    on: mocks.on,
    get isElectron() {
      return true
    },
  },
}))

import { configGet, configSet } from '../../../../../src/services/clients/config-client'
import { dbDraftGetFull, dbDraftGetFullWithSession } from '../../../../../src/services/clients/draft-client'
import { isElectron } from '../../../../../src/services/clients/environment-client'
import { onAgentEvent } from '../../../../../src/services/clients/agent-client'
import type { ProjectSessionContext } from '../../../../../src/shared/ipc-channels'

const session: ProjectSessionContext = {
  projectId: 'project-a',
  projectPath: 'C:/novels/project-a',
}

beforeEach(() => {
  mocks.invoke.mockReset()
  mocks.invokeWithProjectSession.mockReset()
  mocks.on.mockReset()
})

describe('renderer domain IPC clients', () => {
  it('forwards non-session config reads and writes through the typed transport', async () => {
    mocks.invoke.mockResolvedValueOnce({ locale: 'zh-CN' })
    mocks.invoke.mockResolvedValueOnce({ success: true })

    await expect(configGet()).resolves.toEqual({ locale: 'zh-CN' })
    await expect(configSet({ locale: 'en-US' })).resolves.toEqual({ success: true })

    expect(mocks.invoke).toHaveBeenNthCalledWith(1, 'config:get')
    expect(mocks.invoke).toHaveBeenNthCalledWith(2, 'config:set', { locale: 'en-US' })
  })

  it('keeps the frozen project session as an explicit client argument', async () => {
    const meta = { id: 7, chapterNumber: 3, content: '正文' }
    mocks.invoke.mockResolvedValueOnce(meta)
    mocks.invokeWithProjectSession.mockResolvedValueOnce(meta)

    await expect(dbDraftGetFull(7, session.projectPath)).resolves.toEqual(meta)
    await expect(dbDraftGetFullWithSession(session, 7, session.projectPath)).resolves.toEqual(meta)

    expect(mocks.invoke).toHaveBeenCalledWith('db:draft-get-full', 7, session.projectPath)
    expect(mocks.invokeWithProjectSession).toHaveBeenCalledWith(
      session,
      'db:draft-get-full',
      7,
      session.projectPath,
    )
  })

  it('exposes event listeners as domain functions and returns the unsubscribe handle', () => {
    const unsubscribe = vi.fn()
    mocks.on.mockReturnValue(unsubscribe)
    const listener = vi.fn()

    const dispose = onAgentEvent(listener)

    expect(mocks.on).toHaveBeenCalledWith('agent:event', listener)
    expect(dispose).toBe(unsubscribe)
  })

  it('keeps Electron capability detection behind the environment client', () => {
    expect(isElectron()).toBe(true)
  })
})
