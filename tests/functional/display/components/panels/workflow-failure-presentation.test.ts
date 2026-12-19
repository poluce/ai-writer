import { describe, expect, it } from 'vitest'

import { presentWorkflowFailure } from '../../../../../src/components/panels/bottom/workflow-failure-presentation'

describe('workflow failure presentation', () => {
  it('explains a content-policy stop in Chinese without exposing the raw provider message', () => {
    expect(presentWorkflowFailure('content_filter', 'provider-safe message', 'zh-CN', true)).toEqual({
      heading: '正文生成被内容策略拦截',
      reason: '模型的内容安全策略拦截了这次输出。',
      persistence: '本次未保存草稿或正文章节。请调整章节要求，或选择符合预期内容政策的模型后重试。',
    })
  })

  it('explains a content-policy stop in English', () => {
    expect(presentWorkflowFailure('content_filter', 'provider-safe message', 'en-US', true)).toEqual({
      heading: 'Draft generation was blocked by the content policy',
      reason: 'The model safety policy filtered this output.',
      persistence: 'No draft or manuscript chapter was saved. Adjust the chapter request, or choose a model whose policy fits your intended permitted content, then try again.',
    })
  })

  it('keeps an unstructured error message when no failure code was recorded', () => {
    const presentation = presentWorkflowFailure(undefined, 'Generation stopped early.', 'zh-CN', true)

    expect(presentation.reason).toBe('Generation stopped early.')
    expect(presentation.heading).toBe('工作流未完成')
  })
})
