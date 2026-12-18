import { Loader2, Sparkles } from 'lucide-react'

import type { ModelProfile } from '../../../shared/ipc-channels'
import type { NarrativeThreadPlanCandidate } from '../../../services/narrative-thread-candidate-generator'
import { useI18n } from '../../i18n/use-i18n'
import { Button } from '../../ui/Button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../ui/Dialog'
import { Label } from '../../ui/Label'
import { NativeSelect } from '../../ui/NativeSelect'
import type { AICandidateMode, BoundEventCandidate } from './narrative-thread-candidates'
import { NARRATIVE_THREAD_STATUS_LABELS } from './narrative-thread-labels'
import type { NarrativeThreadBlueprint } from './use-narrative-thread-data'

interface NarrativeThreadAIDialogProps {
  open: boolean
  mode: AICandidateMode
  onClose: () => void
  generationModels: ModelProfile[]
  selectedModelId: string | null
  onModelChange: (modelId: string | null) => void
  modelSelectionError: string
  blueprints: NarrativeThreadBlueprint[]
  blueprintChapter: number
  onBlueprintChapterChange: (chapter: number) => void
  planCandidates: NarrativeThreadPlanCandidate[]
  eventCandidates: BoundEventCandidate[]
  aiBusy: boolean
  aiError: string
  busy: boolean
  onGenerate: () => void
  onConfirmPlanCandidate: (candidate: NarrativeThreadPlanCandidate) => void
  onRejectPlanCandidate: (candidate: NarrativeThreadPlanCandidate) => void
  onConfirmEventCandidate: (candidate: BoundEventCandidate) => void
  onRejectEventCandidate: (candidate: BoundEventCandidate) => void
}

/**
 * Focused AI review dialog. It only renders in-memory candidates and the
 * per-analysis model/blueprint choices; confirmation, rejection and generation
 * remain owned by the editor hooks.
 */
export default function NarrativeThreadAIDialog({
  open,
  mode,
  onClose,
  generationModels,
  selectedModelId,
  onModelChange,
  modelSelectionError,
  blueprints,
  blueprintChapter,
  onBlueprintChapterChange,
  planCandidates,
  eventCandidates,
  aiBusy,
  aiError,
  busy,
  onGenerate,
  onConfirmPlanCandidate,
  onRejectPlanCandidate,
  onConfirmEventCandidate,
  onRejectEventCandidate,
}: NarrativeThreadAIDialogProps) {
  const { text } = useI18n()
  return (
    <Dialog open={open} onOpenChange={nextOpen => { if (!nextOpen) onClose() }}>
      <DialogContent className="max-w-[620px]">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><Sparkles size={15} />{mode === 'plan'
            ? text('蓝图计划候选', 'Blueprint plan candidates')
            : text('定稿事件候选', 'Finalized event candidates')}</DialogTitle>
          <DialogDescription>{mode === 'plan'
            ? text(
                'AI 只提出人工计划候选；确认前不会写入项目，也不会产生章节事件。',
                'AI proposes author-plan candidates only. Nothing is saved and no chapter event is created before confirmation.',
              )
            : text(
                'AI 只从当前绑定的定稿正文提出带原文证据的事件候选；确认前不会写入项目。',
                'AI proposes evidence-bound events only from the selected finalized chapter. Nothing is saved before confirmation.',
              )}</DialogDescription>
        </DialogHeader>
        <div className="px-6 py-4 space-y-4 max-h-[60vh] overflow-y-auto">
          <label className="block">
            <Label htmlFor="narrative-thread-ai-model">{text('本次识别模型', 'Model for this analysis')}</Label>
            <NativeSelect
              id="narrative-thread-ai-model"
              value={selectedModelId ?? ''}
              disabled={generationModels.length === 0 || aiBusy}
              onChange={event => onModelChange(event.target.value || null)}
            >
              <option value="" disabled>{text('请选择可用生成模型', 'Select a generation model')}</option>
              {generationModels.map(model => <option key={model.id} value={model.id}>{model.name || model.modelName}</option>)}
            </NativeSelect>
            <p className="mt-1 text-xs" style={{ color: 'var(--color-text-muted)' }}>{text(
              '仅用于本次识别，不会更改默认模型。',
              'Used for this analysis only; it does not change the default model.',
            )}</p>
            {modelSelectionError && <p role="alert" className="mt-1 text-xs" style={{ color: 'var(--color-error-text)' }}>{modelSelectionError}</p>}
          </label>
          {mode === 'plan' && <label className="block">
            <Label htmlFor="narrative-thread-ai-blueprint">{text('蓝图章节', 'Blueprint chapter')}</Label>
            <NativeSelect id="narrative-thread-ai-blueprint" value={blueprintChapter} disabled={aiBusy} onChange={event => onBlueprintChapterChange(Number(event.target.value))}>
              {blueprints.map(blueprint => <option key={blueprint.chapterNumber} value={blueprint.chapterNumber}>{text(`第${blueprint.chapterNumber}章 · ${blueprint.title}`, `Chapter ${blueprint.chapterNumber} · ${blueprint.title}`)}</option>)}
            </NativeSelect>
          </label>}
          {aiError && <p role="alert" className="text-xs" style={{ color: 'var(--color-error-text)' }}>{aiError}</p>}
          {planCandidates.map((candidate, index) => (
            <section key={`${candidate.title}:${index}`} className="rounded-lg border p-3 space-y-2" style={{ borderColor: 'var(--color-border)' }}>
              <div className="font-medium">{candidate.title}</div>
              <p className="text-xs" style={{ color: 'var(--color-text-muted)' }}>{candidate.type} · {text('目标', 'Target')} {candidate.targetStartChapter}–{candidate.targetEndChapter}</p>
              <p className="text-sm">{candidate.authorIntent}</p>
              <div className="flex gap-2">
                <Button size="sm" onClick={() => onConfirmPlanCandidate(candidate)} disabled={busy}>{text('确认计划', 'Confirm plan')}</Button>
                <Button size="sm" variant="ghost" onClick={() => onRejectPlanCandidate(candidate)} disabled={busy}>{text('拒绝候选', 'Reject candidate')}</Button>
              </div>
            </section>
          ))}
          {eventCandidates.map((candidate, index) => (
            <section key={`${candidate.type}:${candidate.evidence}:${index}`} className="rounded-lg border p-3 space-y-2" style={{ borderColor: 'var(--color-border)' }}>
              <div className="font-medium">{text(...NARRATIVE_THREAD_STATUS_LABELS[candidate.type])} · {text(`第${candidate.chapterNumber}章`, `Chapter ${candidate.chapterNumber}`)}</div>
              <blockquote className="text-sm border-l-2 pl-3" style={{ borderColor: 'var(--color-border)' }}>{candidate.evidence}</blockquote>
              <p className="text-sm">{candidate.reason}</p>
              <div className="flex gap-2">
                <Button size="sm" onClick={() => onConfirmEventCandidate(candidate)} disabled={busy}>{text('确认事件', 'Confirm event')}</Button>
                <Button size="sm" variant="ghost" onClick={() => onRejectEventCandidate(candidate)} disabled={busy}>{text('拒绝候选', 'Reject candidate')}</Button>
              </div>
            </section>
          ))}
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} disabled={aiBusy}>{text('关闭', 'Close')}</Button>
          <Button variant="ai" onClick={onGenerate} disabled={aiBusy || Boolean(modelSelectionError) || (mode === 'plan' && !blueprintChapter)}>
            {aiBusy ? <Loader2 size={13} className="animate-spin" /> : <Sparkles size={13} />}
            {aiBusy ? text('识别中...', 'Analyzing...') : text('生成候选', 'Generate candidates')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
