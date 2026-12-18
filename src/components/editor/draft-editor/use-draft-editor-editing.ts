import { useCallback, useState } from 'react'

import type { DraftPassageCitation } from '../../../shared/draft-excerpt'
import { useAgentStore } from '../../../stores/agent-store'
import { useEditorStore } from '../../../stores/editor-store'
import { useLayoutStore } from '../../../stores/layout-store'
import { toast } from '../../ui/Toast'
import type { I18nText } from '../../i18n/use-i18n'
import type { DraftDiffProposal } from '../draft-diff'
import { useDraftDiffProposals } from '../use-draft-diff-proposals'
import type { DraftEditorMeta } from './draft-editor-model'
import { formatCitationAddedToast } from './draft-editor-selection'
import type { DraftBodyRef } from './use-draft-editor-save'

export interface UseDraftEditorEditingInput {
  tabId: string
  viewingHistory: boolean
  meta: DraftEditorMeta | null
  currentBodyRef: DraftBodyRef
  doSave: (draftContent: string) => Promise<void>
  text: I18nText
}

export interface DraftEditorEditingState {
  charCount: number
  aiDiffProposals: DraftDiffProposal[]
  scrollToDiffRequest: number | undefined
  requestScrollToDiff: () => void
  handleChange: (nextContent: string) => void
  handleSave: (nextContent: string) => void
  handleCharCountChange: (count: number) => void
  handleAddToAssistant: (citation: DraftPassageCitation) => void
}

/**
 * 编辑面事件接线：正文变更、保存快捷键、字数同步、AI 差异定位与「添加到助手」。
 * 历史版本视图下禁止写入或保存到当前 Tab，避免只读内容污染草稿。
 */
export function useDraftEditorEditing(input: UseDraftEditorEditingInput): DraftEditorEditingState {
  const { currentBodyRef, doSave, meta, tabId, text, viewingHistory } = input
  const [charCount, setCharCount] = useState(0)
  const [scrollToDiffRequest, setScrollToDiffRequest] = useState<number | undefined>(undefined)
  // 监听当前草稿所属章节的 AI 行内修改待确认提案
  const aiDiffProposals = useDraftDiffProposals(meta?.chapterNumber, meta?.id)

  const requestScrollToDiff = useCallback(() => {
    setScrollToDiffRequest(Date.now())
  }, [])

  const handleChange = useCallback((nextContent: string) => {
    if (viewingHistory) return
    currentBodyRef.current = nextContent
    useEditorStore.getState().updateTabContent(tabId, nextContent)
  }, [currentBodyRef, tabId, viewingHistory])

  const handleSave = useCallback((nextContent: string) => {
    if (viewingHistory) return
    void doSave(nextContent)
  }, [doSave, viewingHistory])

  const handleCharCountChange = useCallback((count: number) => {
    if (!viewingHistory) setCharCount(count)
  }, [viewingHistory])

  const handleAddToAssistant = useCallback((citation: DraftPassageCitation) => {
    useAgentStore.getState().addComposerCitation(citation)
    useLayoutStore.getState().openRightPanel('agent')
    toast.success(formatCitationAddedToast(citation.quote, text))
  }, [text])

  return {
    charCount,
    aiDiffProposals,
    scrollToDiffRequest,
    requestScrollToDiff,
    handleChange,
    handleSave,
    handleCharCountChange,
    handleAddToAssistant,
  }
}
