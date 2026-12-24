import type { RendererAction, RendererActionResult, RendererActionSink } from '../renderer-action'
import { writingLanguageText, type WritingLanguage } from '../../../src/shared/writing-language'

export async function requestRendererReceipt(
  rendererAction: RendererActionSink,
  action: RendererAction,
  language: WritingLanguage,
): Promise<RendererActionResult> {
  const result = await rendererAction(action)
  if (!result) {
    return {
      ok: false,
      error: writingLanguageText(
        language,
        '渲染层没有返回操作结果。',
        'The renderer did not return a result for this action.',
      ),
    }
  }
  return result
}
