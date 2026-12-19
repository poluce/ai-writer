import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { globalEventBus } from '../../../../src/shared/event-bus'
import { useCharacterStore } from '../../../../src/stores/character-store'
import { useDraftStore } from '../../../../src/stores/draft-store'
import { useEditorDraftLedgerStore } from '../../../../src/stores/editor-draft-ledger-store'
import { useEditorStore } from '../../../../src/stores/editor-store'
import { useProjectStore } from '../../../../src/stores/project-store'
import {
  disableProjectBindingsPreservingDrafts,
  disposeProjectService,
  initProjectService,
  onProjectClosed,
  onProjectOpened,
} from '../../../../src/application/project/project-coordinator'

const mocks = vi.hoisted(() => ({
  invoke: vi.fn(),
  reloadSkills: vi.fn(async () => {}),
}))

vi.mock('../../../../src/services/ipc-client', () => ({
  ipc: { invoke: mocks.invoke },
}))
vi.mock('../../../../src/services/agent/skill-registry', () => ({
  skillRegistry: { loadAll: mocks.reloadSkills },
}))

const projectAPath = 'C:\\novels\\A'
const projectBPath = 'C:\\novels\\B'

beforeEach(() => {
  mocks.invoke.mockReset()
  mocks.reloadSkills.mockClear()
  useProjectStore.setState({
    currentProject: {
      id: 'B',
      name: 'B',
      path: projectBPath,
      novelConfig: {},
    } as never,
  })
  useEditorStore.setState({
    tabs: [],
    activeTabId: null,
  })
  useEditorDraftLedgerStore.setState({ draftLedgers: {} })
})

afterEach(() => {
  disposeProjectService()
  vi.restoreAllMocks()
  useProjectStore.setState({ currentProject: null })
})

describe('ProjectService REFRESH_RESOURCE project identity', () => {

  it('clears every editable binding when the renderer has no trustworthy project identity', async () => {
    useEditorStore.setState({
      tabs: [{
        id: 'orphan-tab',
        name: 'Orphan',
        type: 'outline',
        projectKey: projectAPath,
        dirty: true,
      }],
      activeTabId: 'orphan-tab',
    })
    const characterReset = vi.spyOn(useCharacterStore.getState(), 'reset')
    const draftReset = vi.spyOn(useDraftStore.getState(), 'reset')

    await onProjectClosed(null)

    expect(useEditorStore.getState().tabs).toEqual([])
    expect(useEditorStore.getState().activeTabId).toBeNull()
    expect(characterReset).toHaveBeenCalledOnce()
    expect(draftReset).toHaveBeenCalledOnce()
  })

  it('preserves tabs and draft ledgers when bindings are disabled after a runtime failure', () => {
    useEditorStore.setState({
      tabs: [{
        id: 'dirty-tab',
        name: '未保存章节',
        type: 'chapter',
        projectKey: projectAPath,
        content: '未保存正文',
        dirty: true,
      }],
      activeTabId: 'dirty-tab',
    })
    useEditorDraftLedgerStore.setState({
      draftLedgers: { config: '{"version":1,"projects":[]}' },
    })

    disableProjectBindingsPreservingDrafts(null)

    expect(useEditorStore.getState()).toMatchObject({
      tabs: [expect.objectContaining({ id: 'dirty-tab', dirty: true })],
      activeTabId: 'dirty-tab',
    })
    expect(useEditorDraftLedgerStore.getState().draftLedgers).toEqual({
      config: '{"version":1,"projects":[]}',
    })
  })

  it('settles only the matching immutable snapshot without rereading or replacing editor content', async () => {
    vi.spyOn(useDraftStore.getState(), 'loadChapterDrafts').mockResolvedValue()
    vi.spyOn(useCharacterStore.getState(), 'load').mockResolvedValue()
    vi.spyOn(useProjectStore.getState(), 'refreshFileTree').mockResolvedValue()
    useEditorStore.setState({
      tabs: [{
        id: 'draft-7',
        name: '第二章 v1',
        type: 'chapter',
        filePath: 'vela://draft/7',
        projectKey: projectBPath,
        content: '冻结正文',
        savedContent: '旧正文',
        draftId: 7,
        chapterNumber: 2,
        draftStatus: 'draft',
        contentRevision: 5,
      }],
      activeTabId: 'draft-7',
    })
    initProjectService()

    globalEventBus.emit('FINALIZE_COMPLETE', {
      tabId: 'draft-7',
      chapterNumber: 2,
      chapterTitle: '第二章',
      projectPath: projectBPath,
      projectSession: { projectId: 'B', projectPath: projectBPath },
      draftId: 7,
      finalizationId: 'finalization-7',
      contentHash: 'hash-7',
      contentRevision: 5,
      snapshotContent: '冻结正文',
      publicationStatus: 'published',
    })

    await vi.waitFor(() => {
      expect(useEditorStore.getState().tabs[0]).toMatchObject({
        content: '冻结正文',
        savedContent: '冻结正文',
        draftId: 7,
        chapterNumber: 2,
        draftStatus: 'finalized',
        contentRevision: 5,
        dirty: false,
        finalizationId: 'finalization-7',
        finalizationPublication: 'published',
      })
    })
// 启动阶段不再预读任何助手存档，与本次刷新无关；除此之外不应发生任何页面与主进程通信请求。
    expect(mocks.invoke.mock.calls).toHaveLength(0)
  })

  it('preserves a later editor revision and records a finalization conflict', async () => {
    vi.spyOn(useDraftStore.getState(), 'loadChapterDrafts').mockResolvedValue()
    vi.spyOn(useCharacterStore.getState(), 'load').mockResolvedValue()
    vi.spyOn(useProjectStore.getState(), 'refreshFileTree').mockResolvedValue()
    useEditorStore.setState({
      tabs: [{
        id: 'draft-7',
        name: '第二章 v1',
        type: 'chapter',
        filePath: 'vela://draft/7',
        projectKey: projectBPath,
        content: '用户后续编辑',
        savedContent: '冻结正文',
        dirty: true,
        draftId: 7,
        chapterNumber: 2,
        draftStatus: 'draft',
        contentRevision: 6,
      }],
      activeTabId: 'draft-7',
    })
    initProjectService()

    globalEventBus.emit('FINALIZE_COMPLETE', {
      tabId: 'draft-7',
      chapterNumber: 2,
      chapterTitle: '第二章',
      projectPath: projectBPath,
      projectSession: { projectId: 'B', projectPath: projectBPath },
      draftId: 7,
      finalizationId: 'finalization-7',
      contentHash: 'hash-7',
      contentRevision: 5,
      snapshotContent: '冻结正文',
      publicationStatus: 'pending',
    })

    await vi.waitFor(() => {
      expect(useEditorStore.getState().tabs[0]).toMatchObject({
        content: '用户后续编辑',
        savedContent: '冻结正文',
        dirty: true,
        draftStatus: 'draft',
        finalizationId: 'finalization-7',
        finalizationPublication: 'pending',
        finalizationConflict: {
          finalizationId: 'finalization-7',
          publicationStatus: 'pending',
        },
      })
    })
  })
})

describe('ProjectService skill catalog lifecycle', () => {
  it('rescans skills after a project opens and after it closes', async () => {
    // 注册表只在会话第一次用到时加载一次；项目技能只在项目打开后才存在，
    // 所以开/关项目都必须重扫，否则助手会一直用着旧目录。
    const session = { projectId: 'B', projectPath: projectBPath }
    await onProjectOpened(session)
    expect(mocks.reloadSkills).toHaveBeenCalled()

    mocks.reloadSkills.mockClear()
    useProjectStore.setState({ currentProject: null })
    await onProjectClosed(projectBPath)
    expect(mocks.reloadSkills).toHaveBeenCalled()
  })
})
