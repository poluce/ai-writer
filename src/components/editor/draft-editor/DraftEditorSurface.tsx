import type { DraftAnnotation } from '../../../shared/draft-annotation'
import type { DraftPassageCitation } from '../../../shared/draft-excerpt'
import CodeMirrorEditor from '../CodeMirrorEditor'
import { DraftAnnotationBanner } from '../DraftAnnotationBanner'
import type { DraftDiffProposal } from '../draft-diff'
import {
  EMPTY_DRAFT_ANNOTATIONS,
  type DraftEditorMeta,
} from './draft-editor-model'

export interface DraftEditorSurfaceProps {
  content: string
  viewingHistory: boolean
  annotations: DraftAnnotation[]
  annotationsOpen: boolean
  aiDiffProposals: readonly DraftDiffProposal[]
  scrollToDiffRequestId: number | undefined
  meta: DraftEditorMeta | null
  filePath: string
  editable: boolean
  draftId: number | undefined
  draftVersion: number | undefined
  onAnnotationsChange: (annotations: DraftAnnotation[]) => void
  onRemoveAnnotation: (id: string) => void
  onAddToAssistant: (citation: DraftPassageCitation) => void
  onCharCountChange: (count: number) => void
  onChange: (content: string) => void
  onSave: (content: string) => void
}

/**
 * 正文区：选区标注展开栏 + CodeMirror 正文编辑器。
 * 历史版本视图下以只读历史正文渲染，并屏蔽当前草稿的批注与 AI 差异提案。
 */
export function DraftEditorSurface({
  content,
  viewingHistory,
  annotations,
  annotationsOpen,
  aiDiffProposals,
  scrollToDiffRequestId,
  meta,
  filePath,
  editable,
  draftId,
  draftVersion,
  onAnnotationsChange,
  onRemoveAnnotation,
  onAddToAssistant,
  onCharCountChange,
  onChange,
  onSave,
}: DraftEditorSurfaceProps) {
  return (
    <>
      <DraftAnnotationBanner
        open={annotationsOpen}
        annotations={annotations}
        onRemove={onRemoveAnnotation}
      />

      {/* 正文区 */}
      <div className="flex-1 overflow-hidden relative">
        <CodeMirrorEditor
          mode="prose"
          content={content}
          filePath={filePath}
          editable={editable}
          hideStatusBar
          enableAnnotations={editable}
          annotations={viewingHistory ? EMPTY_DRAFT_ANNOTATIONS : annotations}
          onAnnotationsChange={onAnnotationsChange}
          diffProposals={viewingHistory ? [] : aiDiffProposals}
          scrollToDiffRequestId={scrollToDiffRequestId}
          showLineNumbers
          chapterNumber={meta?.chapterNumber}
          draftId={draftId}
          draftVersion={draftVersion}
          onAddToAssistant={onAddToAssistant}
          onCharCountChange={onCharCountChange}
          onChange={onChange}
          onSave={onSave}
        />
      </div>
    </>
  )
}
