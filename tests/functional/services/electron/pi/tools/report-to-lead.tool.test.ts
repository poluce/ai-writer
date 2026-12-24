import { describe, expect, it, vi } from 'vitest'

import { createReportToLeadTool } from '../../../../../../electron/pi/tools/report-to-lead.tool.ts'

describe('report_to_lead 把消息发给主助手', () => {
  it('说明不调用这个工具时主助手一定收不到消息', () => {
    const tool = createReportToLeadTool('zh-CN', vi.fn())
    expect(tool.name).toBe('report_to_lead')
    expect(tool.description).toContain('随时都可以调用本工具给主助手发消息')
    expect(tool.description).toContain('主助手收不到')
    expect(tool.isWriteOperation?.({ message: '第 1 章已写完' })).toBe(false)
  })

  it('把消息交给主助手，并在对方正忙时说明已经排队', async () => {
    const handler = vi.fn().mockResolvedValue({ success: true, queued: true })
    const tool = createReportToLeadTool('zh-CN', handler)

    const result = await tool.execute('call-1', { message: '第 1 章正文已落盘。' })

    expect(handler).toHaveBeenCalledWith('第 1 章正文已落盘。')
    const textContent = result.content[0] as { type: 'text'; text: string }
    expect(textContent.text).toContain('已把消息发给主助手')
    expect(textContent.text).toContain('已排队')
    expect(result.details).toEqual({ delivered: true, queued: true })
  })

  it('回报内容为空时拒绝发送，并说明主助手不会收到这条消息', async () => {
    const handler = vi.fn()
    const tool = createReportToLeadTool('zh-CN', handler)

    await expect(tool.execute('call-2', { message: '   ' })).rejects.toThrow('回报内容为空。主助手不会收到这条消息。')
    expect(handler).not.toHaveBeenCalled()
  })

  it('主助手会话不存在时拒绝发送，并说明主助手不会收到这条消息', async () => {
    const handler = vi.fn().mockResolvedValue({
      success: false,
      error: '当前项目还没有可接收消息的主助手会话。主助手不会收到这条消息。',
    })
    const tool = createReportToLeadTool('zh-CN', handler)

    await expect(tool.execute('call-3', { message: '已完成' })).rejects.toThrow(
      '当前项目还没有可接收消息的主助手会话。主助手不会收到这条消息。',
    )
  })
})
