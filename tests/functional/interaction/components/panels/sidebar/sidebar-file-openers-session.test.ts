import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  toastError: vi.fn(),
}))

vi.mock('../../../../../../src/components/ui/Toast', () => ({
  toast: { error: mocks.toastError },
}))

import { openChapterFile } from '../../../../../../src/components/panels/sidebar/sidebar-file-openers'
import { setActiveProjectSessionContext } from '../../../../../../src/shared/project-session-context'
import { useEditorStore } from '../../../../../../src/stores/editor-store'
import { useProjectStore } from '../../../../../../src/stores/project-store'

const projectPath = 'C:\\novels\\same-project'

const projectForSession = () => ({
  id: 'same-project-id',
  name: 'Same project',
  path: projectPath,
  novelConfig: {},
}) as never

beforeEach(() => {
  mocks.toastError.mockReset()
  useEditorStore.getState().clearTabs()
  useProjectStore.setState({ currentProject: projectForSession() })
  setActiveProjectSessionContext({
    projectId: 'same-project-id',
    projectPath,
  })
})

afterEach(() => {
  vi.unstubAllGlobals()
  useEditorStore.getState().clearTabs()
  useProjectStore.setState({ currentProject: null })
  setActiveProjectSessionContext(null)
})

describe('sidebar file openers keep the original project session', () => {
  it('does not create a saved blank chapter tab when fs reports success:false', async () => {
    const invoke = vi.fn(async () => ({
      success: false,
      content: '',
      error: 'read denied',
    }))
    vi.stubGlobal('window', {
      velaAPI: {
        invoke,
        on: vi.fn(),
        once: vi.fn(),
        send: vi.fn(),
        setZoomLevel: vi.fn(),
        setZoomFactor: vi.fn(),
        getZoomLevel: vi.fn(),
      },
    })

    await openChapterFile(`${projectPath}\\manuscript\\chapter_1.md`, '第1章')

    expect(useEditorStore.getState().tabs).toEqual([])
    expect(invoke).toHaveBeenCalledOnce()
  })
})
