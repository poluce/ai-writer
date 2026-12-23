import { useEditorStore } from '../../stores/editor-store'
import type { DraftEditorTabSyncPort } from '../../services/ports/renderer-services'

export const draftEditorTabSync: DraftEditorTabSyncPort = {
  readTabs() {
    return useEditorStore.getState().tabs
  },
  settleMergedRevision(tabId, snapshot, mergedContent) {
    useEditorStore.getState().settleMergedRevision(tabId, snapshot, mergedContent)
  },
}
