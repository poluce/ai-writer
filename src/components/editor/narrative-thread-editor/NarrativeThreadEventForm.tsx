import { Sparkles } from 'lucide-react'

import type { NarrativeThreadEventType } from '../../../shared/narrative-thread'
import { useI18n } from '../../i18n/use-i18n'
import { Button } from '../../ui/Button'
import { Input } from '../../ui/Input'
import { NativeSelect } from '../../ui/NativeSelect'
import type { NarrativeThreadFinalizedDraft } from './use-narrative-thread-data'
import type { NarrativeThreadEventFormController } from './use-narrative-thread-event-form'

interface NarrativeThreadEventFormProps {
  form: NarrativeThreadEventFormController
  finalizedDrafts: NarrativeThreadFinalizedDraft[]
  busy: boolean
  onOpenAi: () => void
}

/** Inline beat-confirmation form bound to one thread's selected finalized draft. */
export default function NarrativeThreadEventForm({
  form,
  finalizedDrafts,
  busy,
  onOpenAi,
}: NarrativeThreadEventFormProps) {
  const { text } = useI18n()
  return (
    <div className="grid grid-cols-2 gap-2 border-t pt-3" style={{ borderColor: 'var(--color-border)' }}>
      <NativeSelect value={form.draftId} onChange={event => form.setDraftId(Number(event.target.value))}>{finalizedDrafts.map(draft => <option key={draft.id} value={draft.id}>{text(`第${draft.chapterNumber}章 · 定稿 v${draft.version}`, `Chapter ${draft.chapterNumber} · Finalized v${draft.version}`)}</option>)}</NativeSelect>
      <NativeSelect value={form.type} onChange={event => form.setType(event.target.value as NarrativeThreadEventType)}><option value="planted">{text('埋设', 'Planted')}</option><option value="progressing">{text('推进', 'Progressing')}</option><option value="resolved">{text('解决', 'Resolved')}</option><option value="abandoned">{text('放弃', 'Abandoned')}</option></NativeSelect>
      <div className="col-span-2">
        <Input placeholder={text('粘贴该定稿章节中的短原文', 'Paste a short excerpt from this finalized chapter')} value={form.evidence} onChange={event => form.setEvidence(event.target.value)} />
        <p className="mt-1 text-xs" style={{ color: 'var(--color-text-muted)' }}>{text('证据必须逐字来自所选定稿章节。', 'Evidence must be copied from the selected finalized chapter.')}</p>
      </div>
      <Input className="col-span-2" placeholder={text('确认理由', 'Confirmation rationale')} value={form.reason} onChange={event => form.setReason(event.target.value)} />
      {form.error && <p className="col-span-2 text-xs" style={{ color: 'var(--color-error-text)' }}>{form.error}</p>}
      <div className="col-span-2 flex gap-2">
        <Button onClick={form.save} disabled={busy || !form.canSave}>{text('保存事件', 'Save event')}</Button>
        <Button variant="ai" onClick={onOpenAi} disabled={busy}>
          <Sparkles size={13} />{text('AI 识别定稿事件', 'Find finalized events with AI')}
        </Button>
      </div>
    </div>
  )
}
