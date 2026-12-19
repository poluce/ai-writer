import type { LLMFinishReason } from '../../shared/ipc-channels'
import { localize, type Locale } from '../../i18n/core'

/** A non-stop terminal model state that must not be saved as a completed result. */
export type IncompleteCompletionFailureCode = Exclude<LLMFinishReason, 'stop'>

export class IncompleteModelCompletionError extends Error {
  readonly failureCode: IncompleteCompletionFailureCode

  constructor(failureCode: IncompleteCompletionFailureCode, message: string) {
    super(message)
    this.name = 'IncompleteModelCompletionError'
    this.failureCode = failureCode
    Object.setPrototypeOf(this, new.target.prototype)
  }
}

export function getIncompleteCompletionFailureCode(
  error: unknown,
): IncompleteCompletionFailureCode | undefined {
  return error instanceof IncompleteModelCompletionError ? error.failureCode : undefined
}

export function createIncompleteCompletionError(
  finishReason: LLMFinishReason,
  uiLocale: Locale = 'zh-CN',
): IncompleteModelCompletionError {
  const failureCode: IncompleteCompletionFailureCode = finishReason === 'stop'
    ? 'unknown'
    : finishReason

  switch (finishReason) {
    case 'length':
      return new IncompleteModelCompletionError(
        failureCode,
        localize(
          uiLocale,
          'AI 输出达到模型最大长度，结果不完整。请提高模型最大输出 Tokens 或缩短本次任务后重试。',
          'AI output reached the model maximum length and is incomplete. Increase the maximum output tokens or shorten the task, then try again.',
        ),
      )
    case 'content_filter':
      return new IncompleteModelCompletionError(failureCode, localize(
        uiLocale,
        'AI 输出因内容限制而未完成，结果未被保存。',
        'AI output was stopped by content restrictions, so the result was not saved.',
      ))
    case 'cancelled':
      return new IncompleteModelCompletionError(failureCode, localize(
        uiLocale,
        'AI 生成已取消，结果未被保存。',
        'AI generation was cancelled, so the result was not saved.',
      ))
    default:
      return new IncompleteModelCompletionError(failureCode, localize(
        uiLocale,
        'AI 未正常完成生成，结果未被保存。',
        'AI generation did not complete normally, so the result was not saved.',
      ))
  }
}
