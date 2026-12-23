import { describe, expect, it } from 'vitest'

import {
  buildCompactionSystemPrompt,
  buildCompactionUserPrompt,
  compactionSummaryText,
} from '../../../../../electron/pi/compact-prompt'

describe('项目压缩设定提示词', () => {
  it('压缩设定有正文时，把它追加到内置压缩系统提示后面', () => {
    const prompt = buildCompactionSystemPrompt('摘要里必须保留未回收的伏笔。')
    expect(prompt).toContain('You are a context summarization assistant.')
    expect(prompt).toContain('摘要里必须保留未回收的伏笔。')
  })

  it('压缩设定为空时，仍使用内置压缩系统提示', () => {
    expect(buildCompactionSystemPrompt('   ')).toContain('ONLY output the structured summary.')
    expect(buildCompactionSystemPrompt('   ')).not.toContain('摘要里必须保留')
  })

  it('serializes the conversation into the compaction user prompt', () => {
    const prompt = buildCompactionUserPrompt([
      { role: 'user', content: [{ type: 'text', text: '先写第三章' }], timestamp: 1 },
    ])
    expect(prompt).toContain('[User]: 先写第三章')
    expect(prompt).toContain('## Goal')
  })

  it('rejects an empty or failed compaction summary', () => {
    expect(compactionSummaryText({ stopReason: 'stop', content: [{ type: 'text', text: '摘要' }] })).toBe('摘要')
    expect(compactionSummaryText({ stopReason: 'error', content: [{ type: 'text', text: '摘要' }] })).toBeNull()
    expect(compactionSummaryText({ stopReason: 'stop', content: [] })).toBeNull()
  })
})
