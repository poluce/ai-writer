import { CheckCircle2, Clock3, Pencil, Trash2 } from 'lucide-react'

import type { NarrativeThreadView } from '../../../shared/narrative-thread'
import { useI18n } from '../../i18n/use-i18n'
import { Button } from '../../ui/Button'
import { NARRATIVE_THREAD_STATUS_LABELS } from './narrative-thread-labels'
import NarrativeThreadEventForm from './NarrativeThreadEventForm'
import type { NarrativeThreadFinalizedDraft } from './use-narrative-thread-data'
import type { NarrativeThreadEventFormController } from './use-narrative-thread-event-form'

interface NarrativeThreadPlanCardProps {
  thread: NarrativeThreadView
  dormantThreshold: number
  highlighted: boolean
  busy: boolean
  finalizedDrafts: NarrativeThreadFinalizedDraft[]
  eventForm: NarrativeThreadEventFormController
  onEdit: () => void
  onDelete: () => void
  onOpenAiEvent: () => void
}

/**
 * One persisted thread plan: status, dormancy/overdue cues, confirmed event
 * history and its actions. The inline beat form is hosted under the same card
 * whenever this thread is the active event-form target.
 */
export default function NarrativeThreadPlanCard({
  thread,
  dormantThreshold,
  highlighted,
  busy,
  finalizedDrafts,
  eventForm,
  onEdit,
  onDelete,
  onOpenAiEvent,
}: NarrativeThreadPlanCardProps) {
  const { text } = useI18n()
  return (
    <section
      id={`narrative-plan-${thread.id}`}
      className="rounded-lg border p-4 space-y-3"
      style={{
        borderColor: highlighted ? 'var(--color-accent)' : 'var(--color-border)',
        background: 'var(--color-panel)'}}
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="font-semibold">{thread.title}</h3>
          <p className="text-xs" style={{ color: 'var(--color-text-muted)' }}>{thread.type} · {text(`埋设/开始 ${thread.targetStartChapter} · 预计回收/结束 ${thread.targetEndChapter}`, `Setup/start ${thread.targetStartChapter} · expected payoff/end ${thread.targetEndChapter}`)}</p>
        </div>
        <span className="text-xs rounded px-2 py-1" style={{ background: 'var(--color-bg)' }}>{text(...NARRATIVE_THREAD_STATUS_LABELS[thread.status])}</span>
      </div>
      <p className="text-sm">{thread.authorIntent}</p>
      {thread.status !== 'resolved' && thread.status !== 'abandoned' && (
        <div className="flex gap-3 text-xs" style={{ color: 'var(--color-text-muted)' }}>
          <span className="flex items-center gap-1"><Clock3 size={13} />{text(`沉寂 ${thread.dormantChapters} 章`, `Dormant ${thread.dormantChapters} chapters`)}</span>
          {thread.dormantChapters >= dormantThreshold && (
            <span role="status">{text('已达到项目沉寂提醒阈值', 'Project dormant threshold reached')}</span>
          )}
          {thread.overdue && <span>{text('已逾期', 'Overdue')}</span>}
        </div>
      )}
      <div className="space-y-1">
        {thread.events.map(event => <div key={event.id} className="text-xs flex gap-2"><CheckCircle2 size={13} /><span>{text(`第${event.chapterNumber}章`, `Chapter ${event.chapterNumber}`)} · {text(...NARRATIVE_THREAD_STATUS_LABELS[event.type])} · {event.evidence}</span></div>)}
      </div>
      <div className="flex gap-2">
        <Button variant="outline" size="sm" onClick={onEdit}><Pencil size={13} />{text('编辑', 'Edit')}</Button>
        <Button variant="outline" size="sm" onClick={() => eventForm.openForPlan(thread.id)} disabled={finalizedDrafts.length === 0}>{text('确认定稿事件', 'Confirm finalized event')}</Button>
        <Button variant="ghost" size="sm" onClick={onDelete}><Trash2 size={13} />{text('删除', 'Delete')}</Button>
      </div>
      {eventForm.planId === thread.id && (
        <NarrativeThreadEventForm
          form={eventForm}
          finalizedDrafts={finalizedDrafts}
          busy={busy}
          onOpenAi={onOpenAiEvent}
        />
      )}
    </section>
  )
}
