import type { DraftTabWriter } from '../../shared/project-editor-draft-ledger'
import { getRendererServices } from './renderer-services'

export type { EditorDraftLedgerPort } from './renderer-services'

export function readEditorDraftLedger(tabId: string): string | undefined {
  return getRendererServices().editorDraftLedger.readLedger(tabId)
}

export function readEditorDraftLedgers(): Record<string, string> {
  return getRendererServices().editorDraftLedger.readLedgers()
}

export function replaceEditorDraftLedgers(draftLedgers: Record<string, string>): void {
  getRendererServices().editorDraftLedger.replaceLedgers(draftLedgers)
}

export function clearProjectEditorDraftLedgers(projectKey: string): void {
  getRendererServices().editorDraftLedger.clearProjectLedgers(projectKey)
}

export function composeEditorDraftTabWriter(): DraftTabWriter {
  return getRendererServices().editorDraftLedger.composeWriter()
}
