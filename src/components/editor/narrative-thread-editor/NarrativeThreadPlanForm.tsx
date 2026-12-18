import { Plus } from 'lucide-react'

import type { NarrativeThreadPlanInput } from '../../../shared/narrative-thread'
import { useI18n } from '../../i18n/use-i18n'
import { Button } from '../../ui/Button'
import { Input } from '../../ui/Input'
import { Label } from '../../ui/Label'
import { Textarea } from '../../ui/Textarea'
import {
  parseNarrativeThreadChapterInput,
  setNarrativeThreadPlanField,
} from './narrative-thread-plan-form'

interface NarrativeThreadPlanFormProps {
  plan: NarrativeThreadPlanInput
  editingId: number | null
  canSave: boolean
  busy: boolean
  onChange: (plan: NarrativeThreadPlanInput) => void
  onSave: () => void
}

/** Focused create/edit form for a single thread plan; all validation is computed by the caller. */
export default function NarrativeThreadPlanForm({
  plan,
  editingId,
  canSave,
  busy,
  onChange,
  onSave,
}: NarrativeThreadPlanFormProps) {
  const { text } = useI18n()
  return (
    <section className="rounded-lg border p-4 space-y-3" style={{ borderColor: 'var(--color-border)', background: 'var(--color-panel)' }}>
      <div className="flex items-center gap-2 font-medium"><Plus size={16} />{editingId === null ? text('新建计划', 'New plan') : text('编辑计划', 'Edit plan')}</div>
      <div className="grid grid-cols-2 gap-3">
        <label><Label>{text('标题', 'Title')}</Label><Input value={plan.title} onChange={event => onChange(setNarrativeThreadPlanField(plan, 'title', event.target.value))} /></label>
        <label><Label>{text('类型', 'Type')}</Label><Input value={plan.type} onChange={event => onChange(setNarrativeThreadPlanField(plan, 'type', event.target.value))} /></label>
        <label><Label>{text('计划埋设 / 开始章', 'Setup / start chapter')}</Label><Input type="number" min={1} value={plan.targetStartChapter} onChange={event => onChange(setNarrativeThreadPlanField(plan, 'targetStartChapter', parseNarrativeThreadChapterInput(event.target.value)))} /></label>
        <label><Label>{text('预计回收 / 结束章', 'Expected payoff / end chapter')}</Label><Input type="number" min={1} value={plan.targetEndChapter} onChange={event => onChange(setNarrativeThreadPlanField(plan, 'targetEndChapter', parseNarrativeThreadChapterInput(event.target.value)))} /></label>
      </div>
      <label><Label>{text('作者意图 / 理由', 'Author intent / rationale')}</Label><Textarea value={plan.authorIntent} onChange={event => onChange(setNarrativeThreadPlanField(plan, 'authorIntent', event.target.value))} /></label>
      <Button onClick={onSave} disabled={busy || !canSave}>{text('保存计划', 'Save plan')}</Button>
    </section>
  )
}
