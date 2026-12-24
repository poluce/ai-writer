import { beforeEach, describe, expect, it, vi } from 'vitest'

import { createOpenEditorTool } from '../../../../../../electron/pi/tools/open-editor.tool.ts'
import type { RendererAction } from '../../../../../../electron/pi/renderer-action'

vi.mock('../../../../../../electron/pi/project-context', () => ({
  capturePiProjectContext: vi.fn(),
}))
vi.mock('../../../../../../electron/repositories/draft-repository', () => ({
  DraftRepository: {
    getLatestByChapter: vi.fn(),
  },
}))
vi.mock('../../../../../../electron/utils/project-context', () => ({
  assertProjectFilePath: vi.fn(),
}))
vi.mock('../../../../../../electron/security/windows-safe-file-system', () => ({
  createSecureFileCapability: vi.fn(() => ({})),
  windowsSafeFileSystem: { readText: vi.fn() },
}))

import { capturePiProjectContext } from '../../../../../../electron/pi/project-context'
import { DraftRepository } from '../../../../../../electron/repositories/draft-repository'
import { assertProjectFilePath } from '../../../../../../electron/utils/project-context'
import { windowsSafeFileSystem } from '../../../../../../electron/security/windows-safe-file-system'

const projectContextMock = capturePiProjectContext as ReturnType<typeof vi.fn>
const getLatestByChapterMock = DraftRepository.getLatestByChapter as ReturnType<typeof vi.fn>
const assertPathMock = assertProjectFilePath as ReturnType<typeof vi.fn>
const readTextMock = windowsSafeFileSystem.readText as ReturnType<typeof vi.fn>

beforeEach(() => {
  projectContextMock.mockReset()
  getLatestByChapterMock.mockReset()
  assertPathMock.mockReset()
  readTextMock.mockReset()
})

describe('open_editor', () => {
  it('opens a built-in page without reading any file', async () => {
    const actions: RendererAction[] = []
    const tool = createOpenEditorTool('zh-CN', async (a) => {
      actions.push(a)
      return { ok: true, summary: '已打开「章节蓝图」页面' }
    })
    const result = await tool.execute('c1', { target: 'blueprints' })

    expect(actions).toEqual([{ type: 'open_editor', target: 'builtin', editor: 'blueprints' }])
    expect(readTextMock).not.toHaveBeenCalled()
    expect(result.content[0]).toMatchObject({ type: 'text', text: '已打开「章节蓝图」页面' })
  })

  it('reads a project file only for the file target', async () => {
    projectContextMock.mockReturnValue({ projectId: 'test-project', rootPath: '/proj' })
    assertPathMock.mockReturnValue(undefined)
    readTextMock.mockResolvedValue('文件内容')

    const actions: RendererAction[] = []
    const tool = createOpenEditorTool('zh-CN', async (a) => {
      actions.push(a)
      return { ok: true, summary: '已在编辑器中打开：notes.md' }
    })
    await tool.execute('c1', { target: 'file', file_path: 'notes.md' })

    expect(actions).toHaveLength(1)
    expect(actions[0]).toMatchObject({
      type: 'open_editor',
      target: 'file',
      content: '文件内容',
      fileName: 'notes.md',
    })
  })

  it('requires a file path for the file target', async () => {
    const tool = createOpenEditorTool('zh-CN', () => {})
    await expect(tool.execute('c1', { target: 'file' })).rejects.toThrow('file_path')
  })

  it('accepts Chinese target aliases and normalizes to builtin editor targets', async () => {
    const actions: RendererAction[] = []
    const tool = createOpenEditorTool('zh-CN', async (a) => {
      actions.push(a)
      return { ok: true, summary: '已打开「故事架构」页面' }
    })
    const result = await tool.execute('c1', { target: '故事架构' as never })

    expect(actions).toEqual([{ type: 'open_editor', target: 'builtin', editor: 'architecture' }])
    expect(result.content[0]).toMatchObject({ type: 'text', text: '已打开「故事架构」页面' })
  })

  it('opens a chapter draft tab in the main workspace when target is draft', async () => {
    getLatestByChapterMock.mockReturnValue({ id: 101, chapterNumber: 3, version: 1 })
    const actions: RendererAction[] = []
    const tool = createOpenEditorTool('zh-CN', async (a) => {
      actions.push(a)
      return { ok: true, summary: '已在主工作区打开第 3 章草稿' }
    })
    const result = await tool.execute('c1', { target: 'draft', chapter_number: 3 })

    expect(getLatestByChapterMock).toHaveBeenCalledWith(3)
    expect(actions).toEqual([{
      type: 'open_editor',
      target: 'draft',
      chapterNumber: 3,
      draftId: 101,
    }])
    expect(result.content[0]).toMatchObject({ type: 'text', text: '已在主工作区打开第 3 章草稿' })
  })

  it('requires valid chapter_number when target is draft', async () => {
    const tool = createOpenEditorTool('zh-CN', () => {})
    await expect(tool.execute('c1', { target: 'draft' })).rejects.toThrow('chapter_number')
  })
})
