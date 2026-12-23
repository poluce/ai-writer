import type { EditorTab, EditorTabSaveSnapshot } from '../../shared/contracts/editor-tab'
import { getRendererServices } from './renderer-services'

export type { DraftEditorTabSyncPort } from './renderer-services'

export function readOpenEditorTabs(): readonly EditorTab[] {
  return getRendererServices().draftEditorTabSync.readTabs()
}

export function settleMergedDraftRevision(
  tabId: string,
  snapshot: EditorTabSaveSnapshot,
  mergedContent: string,
): void {
  getRendererServices().draftEditorTabSync.settleMergedRevision(tabId, snapshot, mergedContent)
}
