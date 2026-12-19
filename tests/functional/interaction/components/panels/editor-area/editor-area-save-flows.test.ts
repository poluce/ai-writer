import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  commitMergedRevision,
  savePhysicalChapterTab,
  saveRecoveryCandidateChapter,
} from '../../../../../../src/components/panels/editor-area/editor-area-save-flows'
import type { EditorTab } from '../../../../../../src/shared/contracts/editor-tab'
import type { ProjectData } from '../../../../../../src/shared/ipc-channels'
import { setActiveProjectSessionContext } from '../../../../../../src/shared/project-session-context'
import { useEditorStore } from '../../../../../../src/stores/editor-store'

const mocks = vi.hoisted(() => ({
  toastError: vi.fn<(message: string) => void>(),
  toastWarning: vi.fn<(message: string) => void>(),
  toastSuccess: vi.fn<(message: string) => void>(),
  applyMergedRevision: vi.fn<(
    chapterDir: string,
    chapterNumber: number | undefined,
    filePath: string,
    revPath: string,
    mergedText: string,
    expectedDraftContent: string,
    expectedProjectPath: string,
  ) => Promise<{ success: boolean; error?: string }>>(),
}))

vi.mock('../../../../../../src/components/ui/Toast', () => ({
  toast: {
    error: mocks.toastError,
    warning: mocks.toastWarning,
    success: mocks.toastSuccess,
    info: vi.fn(),
  },
}))

vi.mock('../../../../../../src/stores/draft-store', () => ({
  useDraftStore: {
    getState: () => ({ applyMergedRevision: mocks.applyMergedRevision }),
  },
}))

const projectId = 'save-flow-project'
const projectPath = 'C:\\novels\\save-flow-project'
const otherProjectPath = 'C:\\novels\\other-project'
const session = { projectId, projectPath }
const project = { id: projectId, name: '保存流程项目', path: projectPath } as unknown as ProjectData

const originalContent = '原文正文'
const mergedText = '合并后的正文'
const zh = (zhText: string) => zhText
const en = (_zhText: string, enText: string) => enText

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise
    reject = rejectPromise
  })
  return { promise, resolve, reject }
}

function stubVelaInvoke(handler: (channel: string, ...args: unknown[]) => unknown) {
  const invoke = vi.fn(async (channel: string, ...args: unknown[]) => handler(channel, ...args))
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
  return invoke
}

function openChapterTab(input: {
  id: string
  filePath?: string
  content: string
  savedContent?: string
  dirty?: boolean
  projectKey?: string
}): EditorTab {
  useEditorStore.getState().openFile({
    id: input.id,
    name: '章节文件',
    type: 'chapter',
    filePath: input.filePath,
    content: input.content,
    savedContent: input.savedContent ?? input.content,
    dirty: input.dirty ?? false,
    projectKey: input.projectKey ?? projectPath,
  })
  const tabs = useEditorStore.getState().tabs
  return tabs[tabs.length - 1]
}

function currentTab(tabId: string): EditorTab {
  const tab = useEditorStore.getState().tabs.find(candidate => candidate.id === tabId)
  if (!tab) throw new Error(`expected open tab ${tabId}`)
  return tab
}

function openRecoveryTab(candidateId: string, content = '旧内容'): EditorTab {
  return openChapterTab({
    id: `recovery:${candidateId}`,
    filePath: `vela://recovery/${candidateId}`,
    content,
  })
}

function openEditedChapter(input: {
  id?: string
  filePath?: string
  content?: string
  edited?: string
  projectKey?: string
} = {}): EditorTab {
  const opened = openChapterTab({
    id: input.id ?? 'chapter-1',
    filePath: input.filePath ?? `${projectPath}\\manuscript\\chapter_1.md`,
    content: input.content ?? '旧内容',
    projectKey: input.projectKey,
  })
  useEditorStore.getState().updateTabContent(opened.id, input.edited ?? '新内容')
  return currentTab(opened.id)
}

function openDiffTab(overrides: Partial<EditorTab> = {}): EditorTab {
  const tab: EditorTab = {
    id: 'diff:1',
    name: '修稿合并',
    type: 'diff',
    projectKey: projectPath,
    originalContent,
    content: mergedText,
    chapterDir: `${projectPath}\\drafts\\ch003`,
    filePath: 'vela://draft/12',
    revisionPath: `${projectPath}\\revisions\\rev3.md`,
    chapterNumber: 3,
    ...overrides,
  }
  useEditorStore.getState().openFile(tab)
  // openFile 会按项目路径给内置编辑器 Tab 的 id 加作用域后缀；返回 store 中的实际 Tab。
  const tabs = useEditorStore.getState().tabs
  const opened = tabs[tabs.length - 1]
  if (!opened || opened.type !== 'diff') throw new Error(`expected open diff tab ${tab.id}`)
  return opened
}

beforeEach(() => {
  useEditorStore.getState().clearTabs()
  setActiveProjectSessionContext(null)
  mocks.toastError.mockReset()
  mocks.toastWarning.mockReset()
  mocks.toastSuccess.mockReset()
  mocks.applyMergedRevision.mockReset()
})

afterEach(() => {
  vi.unstubAllGlobals()
  useEditorStore.getState().clearTabs()
  setActiveProjectSessionContext(null)
})

describe('saveRecoveryCandidateChapter', () => {
  beforeEach(() => {
    setActiveProjectSessionContext(session)
  })

  it('writes the candidate for the frozen session and settles the tab snapshot', async () => {
    const opened = openRecoveryTab('candidate-1')
    useEditorStore.getState().updateTabContent(opened.id, '新内容')
    const tab = currentTab(opened.id)
    const invoke = stubVelaInvoke((channel) => {
      expect(channel).toBe('db:recovery-candidate-update')
      return { success: true }
    })

    await expect(saveRecoveryCandidateChapter({ tab, content: '新内容', project })).resolves.toBe(true)

    expect(invoke).toHaveBeenCalledTimes(1)
    expect(invoke).toHaveBeenCalledWith(
      'db:recovery-candidate-update',
      'candidate-1',
      '新内容',
      projectPath,
      { projectId, projectPath },
    )
    expect(currentTab(opened.id)).toMatchObject({
      content: '新内容',
      savedContent: '新内容',
      dirty: false,
    })
  })

  it('rejects with the IPC business error and leaves the tab dirty', async () => {
    const opened = openRecoveryTab('candidate-1')
    useEditorStore.getState().updateTabContent(opened.id, '新内容')
    const tab = currentTab(opened.id)
    stubVelaInvoke(() => ({ success: false, error: '写入失败' }))

    await expect(saveRecoveryCandidateChapter({ tab, content: '新内容', project }))
      .rejects.toThrow('写入失败')

    expect(currentTab(opened.id)).toMatchObject({
      content: '新内容',
      savedContent: '旧内容',
      dirty: true,
    })
  })

  it('uses the action fallback message when the IPC result omits an error', async () => {
    const opened = openRecoveryTab('candidate-1')
    useEditorStore.getState().updateTabContent(opened.id, '新内容')
    const tab = currentTab(opened.id)
    stubVelaInvoke(() => ({ success: false }))

    await expect(saveRecoveryCandidateChapter({ tab, content: '新内容', project }))
      .rejects.toThrow('保存恢复候选失败')
    expect(currentTab(opened.id)).toMatchObject({ dirty: true, savedContent: '旧内容' })
  })

  it('skips the write for missing candidate ids, foreign projects, stale sessions, or removed tabs', async () => {
    const invoke = stubVelaInvoke(() => ({ success: true }))

    const emptyCandidate = openRecoveryTab('')
    await expect(saveRecoveryCandidateChapter({ tab: emptyCandidate, content: '新内容', project }))
      .resolves.toBe(false)

    const foreign = openChapterTab({
      id: 'recovery:foreign',
      filePath: 'vela://recovery/foreign',
      content: '旧内容',
      projectKey: otherProjectPath,
    })
    await expect(saveRecoveryCandidateChapter({ tab: foreign, content: '新内容', project }))
      .resolves.toBe(false)

    const live = openRecoveryTab('candidate-2')
    setActiveProjectSessionContext(null)
    await expect(saveRecoveryCandidateChapter({ tab: live, content: '新内容', project }))
      .resolves.toBe(false)

    setActiveProjectSessionContext(session)
    const removed = openRecoveryTab('candidate-3')
    useEditorStore.getState().clearTabs()
    await expect(saveRecoveryCandidateChapter({ tab: removed, content: '新内容', project }))
      .resolves.toBe(false)

    expect(invoke).not.toHaveBeenCalled()
  })

  it('does not settle the tab when the frozen session is invalidated in flight', async () => {
    const opened = openRecoveryTab('candidate-1')
    useEditorStore.getState().updateTabContent(opened.id, '新内容')
    const tab = currentTab(opened.id)
    const update = deferred<{ success: boolean }>()
    const invoke = stubVelaInvoke(() => update.promise)

    const saving = saveRecoveryCandidateChapter({ tab, content: '新内容', project })
    await vi.waitFor(() => expect(invoke).toHaveBeenCalledOnce())
    setActiveProjectSessionContext({ projectId: 'switched-project', projectPath: otherProjectPath })
    update.resolve({ success: true })

    await expect(saving).resolves.toBe(false)
    expect(currentTab(opened.id)).toMatchObject({
      content: '新内容',
      savedContent: '旧内容',
      dirty: true,
    })
  })
})

describe('savePhysicalChapterTab', () => {
  beforeEach(() => {
    setActiveProjectSessionContext(session)
  })

  it('writes the physical chapter for the frozen session and settles the snapshot', async () => {
    const chapterPath = `${projectPath}\\manuscript\\chapter_1.md`
    const opened = openEditedChapter({ id: 'chapter-1', filePath: chapterPath })
    const invoke = stubVelaInvoke((channel) => {
      expect(channel).toBe('fs:write-file')
      return { success: true, commitState: 'committed' }
    })

    await expect(savePhysicalChapterTab({ tab: opened, content: '新内容', project })).resolves.toBe(true)

    expect(invoke).toHaveBeenCalledTimes(1)
    expect(invoke).toHaveBeenCalledWith(
      'fs:write-file',
      chapterPath,
      '新内容',
      projectPath,
      { projectId, projectPath },
    )
    expect(currentTab(opened.id)).toMatchObject({
      content: '新内容',
      savedContent: '新内容',
      dirty: false,
    })
  })

  it('skips the write when there is no physical path, no frozen session, or a foreign-project tab', async () => {
    const invoke = stubVelaInvoke(() => ({ success: true, commitState: 'committed' }))

    const pathless = openChapterTab({ id: 'chapter-pathless', filePath: undefined, content: '旧内容' })
    await expect(savePhysicalChapterTab({
      tab: pathless,
      content: '新内容',
      project,
    })).resolves.toBe(false)

    const sessionBound = openEditedChapter()
    setActiveProjectSessionContext(null)
    await expect(savePhysicalChapterTab({
      tab: sessionBound,
      content: '新内容',
      project,
    })).resolves.toBe(false)

    setActiveProjectSessionContext(session)
    const foreign = openChapterTab({
      id: 'foreign-chapter',
      filePath: `${otherProjectPath}\\manuscript\\chapter_1.md`,
      content: '旧内容',
      projectKey: otherProjectPath,
    })
    await expect(savePhysicalChapterTab({
      tab: foreign,
      content: '旧内容',
      project,
    })).resolves.toBe(false)

    expect(invoke).not.toHaveBeenCalled()
  })

  it('propagates a failed file write without settling the tab', async () => {
    const opened = openEditedChapter()
    stubVelaInvoke(() => ({ success: false, commitState: 'not_committed', error: '磁盘只读' }))

    await expect(savePhysicalChapterTab({ tab: opened, content: '新内容', project }))
      .rejects.toThrow('磁盘只读')
    expect(currentTab(opened.id)).toMatchObject({
      content: '新内容',
      savedContent: '旧内容',
      dirty: true,
    })
  })

  it('does not settle the tab when the frozen session is invalidated in flight', async () => {
    const opened = openEditedChapter()
    const write = deferred<{ success: boolean; commitState: string }>()
    const invoke = stubVelaInvoke(() => write.promise)
    const saving = savePhysicalChapterTab({ tab: opened, content: '新内容', project })
    await vi.waitFor(() => expect(invoke).toHaveBeenCalledOnce())
    setActiveProjectSessionContext({ projectId: 'switched-project', projectPath: otherProjectPath })
    write.resolve({ success: true, commitState: 'committed' })

    await expect(saving).resolves.toBe(false)
    expect(currentTab(opened.id)).toMatchObject({
      content: '新内容',
      savedContent: '旧内容',
      dirty: true,
    })
  })
})

describe('commitMergedRevision', () => {
  beforeEach(() => {
    setActiveProjectSessionContext(session)
    mocks.applyMergedRevision.mockResolvedValue({ success: true })
  })

  it('applies the merge for the frozen session, reports success, and closes only the diff tab', async () => {
    const target = openChapterTab({
      id: 'chapter-12',
      filePath: 'vela://draft/12',
      content: originalContent,
      dirty: false,
    })
    const diff = openDiffTab()

    await commitMergedRevision({ tab: diff, mergedText, project, text: zh })

    expect(mocks.applyMergedRevision).toHaveBeenCalledTimes(1)
    expect(mocks.applyMergedRevision).toHaveBeenCalledWith(
      `${projectPath}\\drafts\\ch003`,
      3,
      'vela://draft/12',
      `${projectPath}\\revisions\\rev3.md`,
      mergedText,
      originalContent,
      projectPath,
      { projectId, projectPath },
    )
    expect(mocks.toastSuccess).toHaveBeenCalledWith('合并完成，草稿已更新')
    expect(mocks.toastError).not.toHaveBeenCalled()
    expect(mocks.toastWarning).not.toHaveBeenCalled()
    expect(useEditorStore.getState().tabs.some(tab => tab.id === diff.id)).toBe(false)
    expect(useEditorStore.getState().tabs.some(tab => tab.id === target.id)).toBe(true)
  })

  it('reports a business failure in the active locale and keeps the diff tab open', async () => {
    mocks.applyMergedRevision.mockResolvedValue({ success: false, error: 'content conflict' })
    const diff = openDiffTab()

    await commitMergedRevision({ tab: diff, mergedText, project, text: en })

    expect(mocks.applyMergedRevision).toHaveBeenCalledTimes(1)
    expect(mocks.toastError).toHaveBeenCalledWith('Merge failed: content conflict')
    expect(mocks.toastSuccess).not.toHaveBeenCalled()
    expect(useEditorStore.getState().tabs.some(tab => tab.id === diff.id)).toBe(true)
  })

  it('warns without applying when the open draft changed after the comparison opened or is dirty', async () => {
    const conflictCases = [
      { target: { content: '打开对比后改过的正文', dirty: false }, text: zh, warning: '打开对比后正文已变化，未提交修订；请保存后重新打开' },
      { target: { content: originalContent, dirty: true }, text: en, warning: 'The draft changed after the comparison opened. The revision was not committed; save and reopen it.' },
    ]

    for (const conflictCase of conflictCases) {
      useEditorStore.getState().clearTabs()
      openChapterTab({
        id: 'chapter-12',
        filePath: 'vela://draft/12',
        content: conflictCase.target.content,
        dirty: conflictCase.target.dirty,
      })
      const diff = openDiffTab()

      await commitMergedRevision({ tab: diff, mergedText, project, text: conflictCase.text })

      expect(mocks.applyMergedRevision).not.toHaveBeenCalled()
      expect(mocks.toastWarning).toHaveBeenCalledTimes(1)
      expect(mocks.toastWarning).toHaveBeenCalledWith(conflictCase.warning)
      expect(mocks.toastSuccess).not.toHaveBeenCalled()
      expect(mocks.toastError).not.toHaveBeenCalled()
      expect(useEditorStore.getState().tabs.some(tab => tab.id === diff.id)).toBe(true)
      mocks.toastWarning.mockClear()
    }
  })

  it('shows the session-expired error and never touches the draft store when the session is stale', async () => {
    const diff = openDiffTab()
    setActiveProjectSessionContext(null)

    await commitMergedRevision({ tab: diff, mergedText, project, text: zh })
    expect(mocks.toastError).toHaveBeenCalledWith('项目会话已失效，未合并修订内容')
    expect(mocks.applyMergedRevision).not.toHaveBeenCalled()
    expect(useEditorStore.getState().tabs.some(tab => tab.id === diff.id)).toBe(true)

    mocks.toastError.mockClear()
    setActiveProjectSessionContext(session)
    const foreignDiff = openDiffTab({ id: 'diff:2', projectKey: otherProjectPath })
    await commitMergedRevision({ tab: foreignDiff, mergedText, project, text: en })
    expect(mocks.toastError).toHaveBeenCalledWith('The project session is no longer active; the revision was not merged.')
    expect(mocks.applyMergedRevision).not.toHaveBeenCalled()
    expect(useEditorStore.getState().tabs.some(tab => tab.id === foreignDiff.id)).toBe(true)

    mocks.toastError.mockClear()
    const currentDiff = openDiffTab({ id: 'diff:3' })
    await commitMergedRevision({ tab: currentDiff, mergedText, project: null, text: zh })
    expect(mocks.toastError).toHaveBeenCalledWith('项目会话已失效，未合并修订内容')
    expect(mocks.applyMergedRevision).not.toHaveBeenCalled()
    expect(useEditorStore.getState().tabs.some(tab => tab.id === currentDiff.id)).toBe(true)
  })

  it('silently skips when merge metadata is incomplete', async () => {
    const incompleteCases: Array<Partial<EditorTab>> = [
      { chapterDir: undefined },
      { filePath: undefined },
      { revisionPath: undefined },
      { originalContent: undefined },
    ]

    for (const overrides of incompleteCases) {
      useEditorStore.getState().clearTabs()
      const diff = openDiffTab(overrides)
      await commitMergedRevision({ tab: diff, mergedText, project, text: zh })

      expect(mocks.applyMergedRevision).not.toHaveBeenCalled()
      expect(mocks.toastSuccess).not.toHaveBeenCalled()
      expect(mocks.toastError).not.toHaveBeenCalled()
      expect(mocks.toastWarning).not.toHaveBeenCalled()
      expect(useEditorStore.getState().tabs.some(tab => tab.id === diff.id)).toBe(true)
    }
  })

  it('reports a thrown draft-store error and keeps the diff tab open', async () => {
    mocks.applyMergedRevision.mockRejectedValue(new Error('boom'))
    const diff = openDiffTab()

    await commitMergedRevision({ tab: diff, mergedText, project, text: zh })

    expect(mocks.toastError).toHaveBeenCalledWith('合并出错：Error: boom')
    expect(mocks.toastSuccess).not.toHaveBeenCalled()
    expect(useEditorStore.getState().tabs.some(tab => tab.id === diff.id)).toBe(true)
  })

  it('does not report success or close the diff tab when the session is invalidated while applying', async () => {
    const apply = deferred<{ success: boolean; error?: string }>()
    mocks.applyMergedRevision.mockImplementation(() => apply.promise)
    const diff = openDiffTab()

    const committing = commitMergedRevision({ tab: diff, mergedText, project, text: zh })
    await vi.waitFor(() => expect(mocks.applyMergedRevision).toHaveBeenCalledTimes(1))
    setActiveProjectSessionContext({ projectId: 'switched-project', projectPath: otherProjectPath })
    apply.resolve({ success: true })
    await committing

    expect(mocks.toastSuccess).not.toHaveBeenCalled()
    expect(mocks.toastError).not.toHaveBeenCalled()
    expect(mocks.toastWarning).not.toHaveBeenCalled()
    expect(useEditorStore.getState().tabs.some(tab => tab.id === diff.id)).toBe(true)
  })
})
