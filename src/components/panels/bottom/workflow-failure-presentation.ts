import type { Locale } from '../../../i18n/types'
import type { WorkflowFailureCode } from '../../../stores/workflow-store'

export interface WorkflowFailurePresentation {
  heading: string
  reason: string
}

/**
 * 只展示定稿工作流自己的失败原因；不推断正文是否已提交，也不沿用旧草稿生成
 * 工作流的“未保存草稿/正文”承诺。定稿与后处理的实际状态由后处理面板显示。
 */
export function presentWorkflowFailure(
  failureCode: WorkflowFailureCode | undefined,
  error: string | undefined,
  locale: Locale,
): WorkflowFailurePresentation {
  if (failureCode === 'content_filter') {
    return locale === 'zh-CN'
      ? {
          heading: '定稿未完成',
          reason: '模型的内容安全策略拦截了这次生成。',
        }
      : {
          heading: 'Finalization did not finish',
          reason: 'The model safety policy filtered this generation.',
        }
  }

  return locale === 'zh-CN'
    ? {
        heading: '定稿未完成',
        reason: error?.trim() || '定稿在完成前停止。',
      }
    : {
        heading: 'Finalization did not finish',
        reason: error?.trim() || 'Finalization stopped before it completed.',
      }
}
