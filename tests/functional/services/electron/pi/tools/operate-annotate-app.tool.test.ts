import { beforeEach, describe, expect, it, vi } from 'vitest'

import { createOperateAppTool } from '../../../../../../electron/pi/tools/operate-app.tool.ts'
import { createAnnotateAppTool } from '../../../../../../electron/pi/tools/annotate-app.tool.ts'
import type { RendererAction } from '../../../../../../electron/pi/renderer-action'

vi.mock('../../../../../../electron/pi/project-context', () => ({
  capturePiProjectContext: vi.fn(() => ({ projectId: 'p1', rootPath: '/proj' })),
}))
vi.mock('../../../../../../electron/repositories/draft-repository', () => ({
  DraftRepository: {
    getLatestByChapter: vi.fn(),
    getFull: vi.fn(),
    listAll: vi.fn(() => []),
  },
}))

import { DraftRepository } from '../../../../../../electron/repositories/draft-repository'

const getLatestByChapterMock = DraftRepository.getLatestByChapter as ReturnType<typeof vi.fn>
const getFullMock = DraftRepository.getFull as ReturnType<typeof vi.fn>
const listAllMock = DraftRepository.listAll as ReturnType<typeof vi.fn>

beforeEach(() => {
  getLatestByChapterMock.mockReset()
  getFullMock.mockReset()
  listAllMock.mockReset()
  listAllMock.mockReturnValue([])
})

describe('operate_app 与 annotate_app', () => {
  it('列出当前可操作的界面目标', async () => {
    const actions: RendererAction[] = []
    const tool = createOperateAppTool('zh-CN', async (action) => {
      actions.push(action)
      return { ok: true, summary: 'rail.settings — 左侧设置' }
    })
    const result = await tool.execute('c1', { action: 'list' })
    expect(actions).toEqual([{ type: 'operate_app', action: 'list' }])
    expect(result.content[0]).toMatchObject({ type: 'text', text: 'rail.settings — 左侧设置' })
  })

  it('未知界面目标返回当前可用目标名单', async () => {
    const tool = createOperateAppTool('zh-CN', async () => ({ ok: true, summary: 'unused' }))
    await expect(tool.execute('c1', { action: 'open', target: 'not-a-real-target' }))
      .rejects.toThrow('未知界面目标「not-a-real-target」')
  })

  it('打开界面目标时等待渲染层回执，失败时带回具体原因', async () => {
    const tool = createOperateAppTool('zh-CN', async () => ({
      ok: false,
      error: '界面目标「settings.mcp」当前不可见。',
    }))
    await expect(tool.execute('c1', { action: 'open', target: 'settings.mcp' }))
      .rejects.toThrow('界面目标「settings.mcp」当前不可见。')
  })

  it('章节没有草稿时说明找不到该章草稿', async () => {
    getLatestByChapterMock.mockReturnValue(null)
    listAllMock.mockReturnValue([{ chapterNumber: 2 }])
    const tool = createAnnotateAppTool('zh-CN', async () => ({ ok: true, summary: 'unused' }))
    await expect(tool.execute('c1', { action: 'show', chapter_number: 9, quote: '他推开门。' }))
      .rejects.toThrow('找不到第 9 章的草稿')
  })

  it('草稿段落原文不唯一时返回重复位置，且不向渲染层发送标注', async () => {
    getLatestByChapterMock.mockReturnValue({ id: 11, chapterNumber: 1 })
    getFullMock.mockReturnValue({ id: 11, chapterNumber: 1, content: '他走了。\n她留下。\n他走了。' })
    const actions: RendererAction[] = []
    const tool = createAnnotateAppTool('zh-CN', async (action) => {
      actions.push(action)
      return { ok: true, summary: 'unused' }
    })
    await expect(tool.execute('c1', { action: 'show', chapter_number: 1, quote: '他走了。' }))
      .rejects.toThrow('出现了 2 次')
    expect(actions).toEqual([])
  })

  it('标注界面目标时等待渲染层回执', async () => {
    const actions: RendererAction[] = []
    const tool = createAnnotateAppTool('zh-CN', async (action) => {
      actions.push(action)
      return { ok: true, summary: '已在 settings.mcp 旁显示标注' }
    })
    const result = await tool.execute('c1', { action: 'show', target: 'settings.mcp', note: '在这里' })
    expect(actions[0]).toMatchObject({ type: 'annotate_app', action: 'show', target: 'settings.mcp' })
    expect(result.content[0]).toMatchObject({ text: '已在 settings.mcp 旁显示标注' })
  })
})
