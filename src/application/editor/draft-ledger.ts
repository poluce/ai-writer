import { useEditorDraftLedgerStore } from '../../stores/editor-draft-ledger-store'
import { useEditorStore } from '../../stores/editor-store'
import type { EditorDraftLedgerPort } from '../../services/ports/renderer-services'

export const editorDraftLedger: EditorDraftLedgerPort = {
  readLedger(tabId: string) {
    return useEditorDraftLedgerStore.getState().draftLedgers[tabId]
  },
  readLedgers() {
    return useEditorDraftLedgerStore.getState().draftLedgers
  },
  replaceLedgers(draftLedgers) {
    useEditorDraftLedgerStore.getState().replaceDraftLedgers(draftLedgers)
  },
  clearProjectLedgers(projectKey: string) {
    useEditorDraftLedgerStore.getState().clearProjectLedgers(projectKey)
  },
  composeWriter() {
    const editor = useEditorStore.getState()
    const ledgers = useEditorDraftLedgerStore.getState()
    return {
      tabs: editor.tabs,
      draftLedgers: ledgers.draftLedgers,
      setDraftLedger: ledgers.setDraftLedger,
      setProjectEditorDirty: editor.setProjectEditorDirty,
    }
  },
}
