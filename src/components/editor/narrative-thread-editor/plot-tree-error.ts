import {
  PlotTreeGenerationError,
  PlotTreeIncompleteError,
  PlotTreeInputLimitError,
  PlotTreeResponseError,
  PlotTreeSourceError,
  PlotTreeSourceLimitError,
  type PlotTreeGenerationErrorCode,
  type PlotTreeResponseErrorCode,
} from '../../../services/plot-tree-generator'

export type LocaleText = (zhCNText: string, enUSText: string) => string

export type PlotTreeFailureCode =
  | PlotTreeGenerationErrorCode
  | PlotTreeResponseErrorCode
  | 'sources_changed'
  | 'length'
  | 'save_failed'

const SNAPSHOT_VALIDATION_ERROR_ENDINGS = [
  '无效', '不存在', '不匹配', '超出轨道章节范围', '重复', '不能有父轨道', '必须归属一条主线', '必须是现有主线', '缺少来源引用',
] as const

/** Maps generator failures to the safe error code that may be written to the workflow log. */
export function resolvePlotTreeFailureCode(error: unknown): PlotTreeFailureCode | null {
  if (error instanceof PlotTreeGenerationError) return error.code
  if (error instanceof PlotTreeResponseError) return error.code
  if (error instanceof PlotTreeIncompleteError && error.finishReason === 'length') return 'length'
  return null
}

export function plotTreeFailureLogMessage(failureCode: PlotTreeFailureCode, text: LocaleText): string {
  return text(
    `剧情总览生成失败（错误码：${failureCode}）。`,
    `Plot-tree generation failed (error code: ${failureCode}).`,
  )
}

/**
 * Localizes every known plot-tree failure while keeping raw model output and
 * project content out of the author-facing message. The fallback tuple is
 * supplied by the calling operation (read, refresh or clear).
 */
export function plotTreeErrorMessage(
  error: unknown,
  text: LocaleText,
  fallback: [zh: string, en: string],
): string {
  if (error instanceof PlotTreeGenerationError) {
    return text(
      '剧情总览模型请求失败，旧快照保持不变，请检查模型连接后重试。',
      'The plot-tree model request failed; the previous snapshot remains unchanged. Check the model connection and try again.',
    )
  }
  if (error instanceof PlotTreeResponseError) {
    return error.code === 'invalid_json'
      ? text(
          '模型未返回可解析的剧情总览 JSON，旧快照保持不变。',
          'The model did not return parseable plot-tree JSON; the previous snapshot remains unchanged.',
        )
      : text(
          '模型返回的剧情总览结构或来源引用无效，旧快照保持不变。',
          'The model returned an invalid plot-tree structure or source reference; the previous snapshot remains unchanged.',
        )
  }
  if (error instanceof PlotTreeSourceLimitError) {
    return text(
      `剧情总览完整来源上限为 ${error.maximum} 个章节；本次未调用模型，旧快照保持不变。`,
      `The complete plot-tree source limit is ${error.maximum} chapters; the model was not called and the previous snapshot remains unchanged.`,
    )
  }
  if (error instanceof PlotTreeInputLimitError) {
    return text(
      '压缩后的剧情资料仍超过安全上下文上限；本次未调用模型，旧快照保持不变。请缩短资料后重试。',
      'The compacted plot sources still exceed the safe context limit; the model was not called and the previous snapshot remains unchanged. Shorten the sources and try again.',
    )
  }
  if (error instanceof PlotTreeSourceError) {
    return text(
      '请先添加章节细纲、定稿或伏笔线索，再生成剧情总览。',
      'Add a chapter blueprint, finalized chapter, or narrative thread before generating a plot tree.',
    )
  }
  let raw = ''
  if (error instanceof Error) raw = error.message
  else if (typeof error === 'string') raw = error
  const message = raw.replace(/^Error:\s*/, '')
  if (message.startsWith('剧情树')
    && SNAPSHOT_VALIDATION_ERROR_ENDINGS.some(ending => message.endsWith(ending))) {
    return text('剧情总览快照无效。', 'The plot-tree snapshot is invalid.')
  }
  if (message === '剧情树快照保存失败') {
    return text('无法保存剧情总览。', 'Could not save the plot tree.')
  }
  if (message === '剧情树快照清除失败') {
    return text('无法清除剧情总览。', 'Could not clear the plot tree.')
  }
  if (message === '剧情资料在生成期间已更新，本次结果未保存，请重新生成。'
    || message === 'Plot sources changed during generation. This result was not saved; generate it again.') {
    return text(
      '剧情资料在生成期间已更新，本次结果未保存，请重新生成。',
      'Plot sources changed during generation. This result was not saved; generate it again.',
    )
  }
  if (message === '项目数据库未打开' || message === '项目配置不存在') {
    return text(...fallback)
  }
  if (error instanceof PlotTreeIncompleteError) {
    if (error.finishReason === 'length') {
      return text(
        '剧情总览输出达到模型最大长度，结果未保存，请提高最大输出 Tokens 或缩短项目资料。',
        'Plot-tree output reached the model maximum output length and was not saved. Increase maximum output tokens or shorten the project sources.',
      )
    }
    if (error.finishReason === 'content_filter') {
      return text(
        '剧情总览输出因内容限制未完成，结果未保存。',
        'Plot-tree output was stopped by the content policy and was not saved.',
      )
    }
    if (error.finishReason === 'cancelled') {
      return text(
        '剧情总览生成已取消，结果未保存。',
        'Plot-tree generation was cancelled and the result was not saved.',
      )
    }
    return text(
      '剧情总览生成未正常完成，结果未保存。',
      'Plot-tree generation did not complete normally and the result was not saved.',
    )
  }
  return text(...fallback)
}
