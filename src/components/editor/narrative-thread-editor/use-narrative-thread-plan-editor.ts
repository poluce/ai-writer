import { useCallback, useMemo, useState } from 'react'

import type { NarrativeThreadPlanInput, NarrativeThreadView } from '../../../shared/narrative-thread'
import {
  createEmptyNarrativeThreadPlan,
  narrativeThreadPlanFromView,
  validateNarrativeThreadPlanForm,
} from './narrative-thread-plan-form'

export interface UseNarrativeThreadPlanEditorOptions {
  savePlan: (editingId: number | null, plan: NarrativeThreadPlanInput, onSaved: () => void) => Promise<void>
  deletePlan: (id: number) => Promise<void>
}

/**
 * Local create/edit state for a thread plan. Persistence and busy ownership
 * stay in `useNarrativeThreadPersistence`; this hook only translates between
 * the persisted view and the editable draft and routes submit/delete actions.
 */
export function useNarrativeThreadPlanEditor({ savePlan, deletePlan }: UseNarrativeThreadPlanEditorOptions) {
  const [plan, setPlan] = useState<NarrativeThreadPlanInput>(createEmptyNarrativeThreadPlan)
  const [editingId, setEditingId] = useState<number | null>(null)
  const validation = useMemo(() => validateNarrativeThreadPlanForm(plan), [plan])

  const changePlan = useCallback((next: NarrativeThreadPlanInput) => {
    setPlan(next)
  }, [])

  const resetForm = useCallback(() => {
    setPlan(createEmptyNarrativeThreadPlan())
    setEditingId(null)
  }, [])

  const editThread = useCallback((thread: NarrativeThreadView) => {
    setEditingId(thread.id)
    setPlan(narrativeThreadPlanFromView(thread))
  }, [])

  const submit = useCallback(() => {
    void savePlan(editingId, plan, resetForm)
  }, [editingId, plan, resetForm, savePlan])

  const remove = useCallback((id: number) => {
    void deletePlan(id)
  }, [deletePlan])

  return {
    plan,
    editingId,
    canSave: validation.valid,
    changePlan,
    submit,
    editThread,
    remove,
  }
}
