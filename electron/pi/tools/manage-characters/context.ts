import type { RendererActionSink } from '../../renderer-action'
import type { ManageCharactersParams } from './schema'

export type LanguageText = (zhCN: string, enUS: string) => string

export interface ManageCharactersContext {
  readonly text: LanguageText
  readonly isEn: boolean
  readonly rendererAction: RendererActionSink
}

export interface ManageCharactersResult {
  content: Array<{ type: 'text'; text: string }>
  details: Record<string, unknown>
}

export type ManageCharactersHandler = (
  params: ManageCharactersParams,
  context: ManageCharactersContext,
) => Promise<ManageCharactersResult> | ManageCharactersResult

export function textResult(
  body: string,
  details: Record<string, unknown>,
): ManageCharactersResult {
  return {
    content: [{ type: 'text', text: body }],
    details,
  }
}
