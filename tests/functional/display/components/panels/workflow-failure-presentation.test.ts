import { describe, expect, it } from 'vitest'

import { presentWorkflowFailure } from '../../../../../src/components/panels/bottom/workflow-failure-presentation'

describe('workflow failure presentation', () => {
  it('explains a content-policy stop in Chinese without exposing the raw provider message', () => {
    expect(presentWorkflowFailure('content_filter', 'provider-safe message', 'zh-CN')).toEqual({
      heading: '定稿未完成',
      reason: '模型的内容安全策略拦截了这次生成。',
    })
  })

  it('explains a content-policy stop in English', () => {
    expect(presentWorkflowFailure('content_filter', 'provider-safe message', 'en-US')).toEqual({
      heading: 'Finalization did not finish',
      reason: 'The model safety policy filtered this generation.',
    })
  })

  it('keeps the recorded error message without claiming whether the manuscript was saved', () => {
    const presentation = presentWorkflowFailure(undefined, 'Finalization stopped early.', 'zh-CN')

    expect(presentation).toEqual({
      heading: '定稿未完成',
      reason: 'Finalization stopped early.',
    })
    expect(presentation).not.toHaveProperty('persistence')
  })
})
