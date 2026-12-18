import { Sparkles } from 'lucide-react'

import type { NarrativeThreadPlanInput, NarrativeThreadView } from '../../../shared/narrative-thread'
import { useI18n } from '../../i18n/use-i18n'
import { Button } from '../../ui/Button'
import NarrativeThreadPlanCard from './NarrativeThreadPlanCard'
import NarrativeThreadPlanForm from './NarrativeThreadPlanForm'
import type { NarrativeThreadFinalizedDraft } from './use-narrative-thread-data'
import type { NarrativeThreadEventFormController } from './use-narrative-thread-event-form'

interface NarrativeThreadPlansViewProps {
  threads: NarrativeThreadView[]
  finalizedDrafts: NarrativeThreadFinalizedDraft[]
  dormantThreshold: number
  sourcePlanId: number | null
  busy: boolean
  canSuggestPlans: boolean
  plan: NarrativeThreadPlanInput
  editingId: number | null
  canSavePlan: boolean
  onPlanChange: (plan: NarrativeThreadPlanInput) => void
  onSavePlan: () => void
  onEditThread: (thread: NarrativeThreadView) => void
  onDeleteThread: (id: number) => void
  eventForm: NarrativeThreadEventFormController
  onSuggestPlans: () => void
  onOpenAiEvent: () => void
}

/** The "伏笔与线索" tab: intro/AI entry, plan form, empty state and thread cards. */
export default function NarrativeThreadPlansView({
  threads,
  finalizedDrafts,
  dormantThreshold,
  sourcePlanId,
  busy,
  canSuggestPlans,
  plan,
  editingId,
  canSavePlan,
  onPlanChange,
  onSavePlan,
  onEditThread,
  onDeleteThread,
  eventForm,
  onSuggestPlans,
  onOpenAiEvent,
}: NarrativeThreadPlansViewProps) {
  const { text } = useI18n()
  return (
    <>
      <div className="flex items-start justify-between gap-3">
        <p className="text-xs" style={{ color: 'var(--color-text-muted)' }}>
          {text('设置埋设与预计回收章节；活跃计划会自动注入后续写作，逾期或沉寂时提醒。只有人工确认的定稿内容才记为已发生事件。', 'Set setup and expected payoff chapters. Active plans are injected into later writing and flagged when overdue or dormant; only user-confirmed finalized text becomes an event.')}
        </p>
        <Button className="shrink-0" variant="ai" size="sm" onClick={onSuggestPlans} disabled={!canSuggestPlans}>
          <Sparkles size={13} />{text('AI 建议伏笔与线索', 'Suggest foreshadowing with AI')}
        </Button>
      </div>

      <NarrativeThreadPlanForm
        plan={plan}
        editingId={editingId}
        canSave={canSavePlan}
        busy={busy}
        onChange={onPlanChange}
        onSave={onSavePlan}
      />

      {threads.length === 0 && <p className="text-sm text-center py-8" style={{ color: 'var(--color-text-muted)' }}>{text('暂无伏笔或线索', 'No foreshadowing or narrative threads yet')}</p>}
      {threads.map(thread => (
        <NarrativeThreadPlanCard
          key={thread.id}
          thread={thread}
          dormantThreshold={dormantThreshold}
          highlighted={sourcePlanId === thread.id}
          busy={busy}
          finalizedDrafts={finalizedDrafts}
          eventForm={eventForm}
          onEdit={() => onEditThread(thread)}
          onDelete={() => onDeleteThread(thread.id)}
          onOpenAiEvent={onOpenAiEvent}
        />
      ))}
    </>
  )
}
