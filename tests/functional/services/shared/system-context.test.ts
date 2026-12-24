import { describe, expect, it } from 'vitest'

import {
  buildToolResultSystemContext,
  prependSystemContextToToolOutput,
  stripLeadingSystemContext,
  wrapSystemContext,
} from '../../../../src/shared/system-context'

describe('工具结果开头的系统上下文包裹', () => {
  it('没有更新时仍返回包裹，并写明无', () => {
    expect(buildToolResultSystemContext('', 'zh-CN')).toBe('<system_context>\n无\n</system_context>')
    expect(buildToolResultSystemContext('   ', 'en-US')).toBe('<system_context>\nnone\n</system_context>')
  })

  it('有更新时把提醒原文放进同一套包裹', () => {
    expect(buildToolResultSystemContext('项目信息已更新到修订 2。', 'zh-CN')).toBe(
      '<system_context>\n项目信息已更新到修订 2。\n</system_context>',
    )
  })

  it('把包裹放到工具结果第一个文本块开头', () => {
    const output = prependSystemContextToToolOutput(
      [{ type: 'text', text: '正文还在' }],
      wrapSystemContext('无'),
    )
    expect(output).toEqual([{
      type: 'text',
      text: '<system_context>\n无\n</system_context>\n\n正文还在',
    }])
  })

  it('界面读取失败原因时去掉开头的系统上下文', () => {
    expect(stripLeadingSystemContext('<system_context>\n无\n</system_context>\n\n用户拒绝执行'))
      .toBe('用户拒绝执行')
  })
})
